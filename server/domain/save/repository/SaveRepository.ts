import { randomUUID } from 'node:crypto';
import type { Collection, ObjectId } from 'mongodb';
import type { SaveData } from '../../../../src/core/types';
import { sessionFilter, type Account, type GameReceipt, type Slot } from '../../../common/database/mongo';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';

export type { GameReceipt } from '../../../common/database/mongo';

export interface StoredMain {
  save: SaveData;
  revision: number;
  savedAt: string;
  gameId: string;
}

export interface SaveSnapshot {
  userId: ObjectId;
  slot: Slot | null;
  gameId: string | null;
  generation: string | null;
  importUsed: boolean;
  receipts: GameReceipt[];
}

export function toStored(slot: Slot, gameId: string): StoredMain {
  return {
    save: JSON.parse(slot.data),
    revision: slot.revision,
    savedAt: slot.savedAt.toISOString(),
    gameId,
  };
}

export function makeSlot(save: SaveData, revision: number, savedAt: Date): Slot {
  return {
    writeId: randomUUID(),
    revision,
    savedAt,
    data: JSON.stringify(save),
    worldStartedAt: save.worldStartedAt,
    lastSeen: save.lastSeen,
    dataVersion: save.version,
    stage: save.stage,
    dexCount: save.dex.length,
    playMs: save.stats.playMs,
  };
}

function unchanged(token: string, observed: SaveSnapshot) {
  const previous = observed.slot;
  return {
    _id: observed.userId,
    ...sessionFilter(token),
    gameId: observed.gameId,
    gameGeneration: observed.generation,
    ...(previous
      ? {
          'slot.revision': previous.revision,
          'slot.writeId': previous.writeId ?? { $exists: false },
        }
      : { slot: null }),
  };
}

export function recentReceipts(previous: GameReceipt[], latest: GameReceipt): GameReceipt[] {
  // 같은 게임의 최근 32개 요청은 중복 실행을 막는다. 큰 화면 이벤트와 복귀 보고는 최신 응답에만 남긴다.
  const metadata = previous.slice(-31).map(({ requestId, requestHash, gameId, revision, result }) => ({
    requestId,
    requestHash,
    gameId,
    revision,
    ...(result && { result }),
  }));
  // BSON은 undefined를 null로 바꿀 수 있어, 첫 응답과 재시도 응답의 선택 필드를 같게 보관한다.
  const { result, report, events, ...identity } = latest;
  return [
    ...metadata,
    { ...identity, ...(result && { result }), ...(report && { report }), ...(events && { events }) },
  ];
}

export class SaveRepository {
  constructor(
    private readonly accounts: Collection<Account>,
    private readonly normalizeLegacy: (raw: unknown, now: number) => SaveData,
  ) {}

  async getSave(token: string): Promise<StoredMain> {
    const { slot, gameId, generation } = await this.readForWrite(token);
    if (!slot || !gameId)
      throw new BusinessException(ErrorCode.NOT_FOUND, {
        message: '저장 없음',
        data: generation ? { generation } : null,
      });
    return toStored(slot, gameId);
  }

  async readForWrite(token: string): Promise<SaveSnapshot> {
    for (;;) {
      const account = await this.accounts.findOne(sessionFilter(token), {
        projection: { slot: 1, gameId: 1, gameGeneration: 1, importUsed: 1, gameReceipts: 1 },
      });
      if (!account) throw new BusinessException(ErrorCode.UNAUTHENTICATED);
      const observed: SaveSnapshot = {
        userId: account._id,
        slot: account.slot ?? null,
        gameId: account.gameId ?? null,
        generation: account.gameGeneration ?? null,
        importUsed: account.importUsed === true,
        receipts: account.gameReceipts ?? [],
      };
      if (!observed.slot || observed.gameId) return observed;

      // 기존 계정의 실제 저장만 한 번 이관한다. GET은 revision과 저장 시간을 그대로 반환한다.
      const previous = observed.slot;
      const gameId = randomUUID();
      let raw: unknown;
      try {
        raw = JSON.parse(previous.data);
      } catch (cause) {
        if (!(cause instanceof SyntaxError)) throw cause;
        throw new BusinessException(ErrorCode.INVALID_SAVE, {
          message: '기존 계정 저장의 JSON을 읽을 수 없습니다',
        });
      }
      const save = this.normalizeLegacy(raw, Date.now());
      const slot = makeSlot(save, previous.revision, previous.savedAt);
      // DB 안에서 원래 BSON 슬롯을 복사해 구형 메타데이터와 JSON의 바이트까지 보존한다.
      const migrated = await this.accounts.updateOne(unchanged(token, observed), [
        {
          $set: {
            legacySlot: { $ifNull: ['$legacySlot', '$slot'] },
            slot: { $literal: slot },
            gameId,
            importUsed: true,
            gameReceipts: [],
          },
        },
      ]);
      if (migrated.matchedCount) return { ...observed, slot, gameId, importUsed: true, receipts: [] };
    }
  }

  async commitIfUnchanged(
    token: string,
    observed: SaveSnapshot,
    save: SaveData,
    savedAt: Date,
    gameId: string,
    receipt?: GameReceipt,
  ): Promise<boolean> {
    const previous = observed.slot;
    const slot = makeSlot(save, (previous?.revision ?? 0) + 1, savedAt);
    const result = await this.accounts.updateOne(
      unchanged(token, observed),
      {
        $set: {
          slot,
          gameId,
          importUsed: true,
          ...(receipt && { gameReceipts: recentReceipts(observed.receipts, receipt) }),
        },
        ...(previous && { $push: { history: { $each: [previous], $slice: -20 } } }),
      },
      { ignoreUndefined: true },
    );
    return result.matchedCount === 1;
  }

  async clearSave(token: string, observed: SaveSnapshot): Promise<boolean> {
    const result = await this.accounts.updateOne(unchanged(token, observed), {
      $unset: { slot: '', legacySlot: '', gameId: '', gameReceipts: '' },
      $set: { history: [], importUsed: true, gameGeneration: randomUUID() },
    });
    return result.matchedCount === 1;
  }
}
