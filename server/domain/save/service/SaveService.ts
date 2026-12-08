import { z } from 'zod';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';
import { toStored, type SaveRepository } from '../repository/SaveRepository';

export type MainSaveRepository = Pick<
  SaveRepository,
  'getSave' | 'readForWrite' | 'commitIfUnchanged' | 'clearSave'
>;

interface GameCheckpoints {
  checkpoint(token: string, body: unknown): Promise<unknown>;
}

const clearRequest = z.strictObject({ gameId: z.uuid(), baseRevision: z.number().int().positive() });

export class SaveService {
  constructor(
    private readonly saves: MainSaveRepository,
    private readonly game: GameCheckpoints,
  ) {}

  async readMain(token: string) {
    const slot = await this.saves.getSave(token);
    return { ...slot, serverTime: Date.now() };
  }

  writeMain(token: string, body: unknown) {
    return this.game.checkpoint(token, body);
  }

  async clearMain(token: string, body: unknown) {
    const expected = body == null ? null : clearRequest.safeParse(body);
    if (expected && !expected.success) throw new BusinessException(ErrorCode.BAD_REQUEST);
    for (;;) {
      const observed = await this.saves.readForWrite(token);
      if (observed.slot && observed.gameId) {
        if (!expected) throw new BusinessException(ErrorCode.BAD_REQUEST);
        if (expected.data.gameId !== observed.gameId) throw new BusinessException(ErrorCode.WORLD_MISMATCH);
        if (expected.data.baseRevision !== observed.slot.revision) {
          throw new BusinessException(ErrorCode.CONFLICT, {
            data: { current: toStored(observed.slot, observed.gameId) },
          });
        }
      } else if (observed.generation) {
        return;
      }
      if (await this.saves.clearSave(token, observed)) return;
      // 중간에 다른 저장 또는 로그아웃이 끼면 최신 상태에서 삭제 조건을 다시 확인한다.
    }
  }
}
