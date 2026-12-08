import { createHash, randomInt, randomUUID } from 'node:crypto';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';
import {
  toStored,
  type GameReceipt,
  type SaveRepository,
  type SaveSnapshot,
  type StoredMain,
} from '../../save/repository/SaveRepository';
import { normalizeImportedSave } from '../../save/service/saveValidation';
import { actionRequest, checkpointRequest, parseRequest, startRequest } from './gameRequests';
import type { SimulationInput, SimulationResult } from './simulate';
import { runSimulation } from './simulationPool';

type Repository = Pick<SaveRepository, 'readForWrite' | 'commitIfUnchanged'>;
type Effects = Omit<SimulationResult, 'save'>;
type GameResponse = StoredMain & Effects;

function current(observed: SaveSnapshot): StoredMain | null {
  return observed.slot && observed.gameId ? toStored(observed.slot, observed.gameId) : null;
}

function conflict(observed: SaveSnapshot): never {
  const stored = current(observed);
  throw new BusinessException(ErrorCode.CONFLICT, { data: stored ? { current: stored } : null });
}

function requestHash(operation: string, input: unknown) {
  return createHash('sha256').update(operation).update(JSON.stringify(input)).digest('hex');
}

function priorResult(observed: SaveSnapshot, requestId: string, hash: string): GameResponse | null {
  const prior = observed.receipts.find((receipt) => receipt.requestId === requestId);
  if (!prior) return null;
  if (prior.requestHash !== hash) throw new BusinessException(ErrorCode.REQUEST_ID_REUSED);
  const stored = current(observed);
  if (!stored || stored.gameId !== prior.gameId) return conflict(observed);
  return { ...stored, result: prior.result, events: prior.events, report: prior.report };
}

export class GameService {
  private readonly inFlight = new Map<string, Promise<GameResponse>>();

  constructor(private readonly saves: Repository) {}

  async start(token: string, body: unknown): Promise<GameResponse> {
    const input = parseRequest(startRequest, body);
    const hash = requestHash('start', input);
    const observed = await this.saves.readForWrite(token);
    const prior = priorResult(observed, input.requestId, hash);
    if (prior) return prior;
    if (observed.slot) return conflict(observed);
    if ('importSave' in input && observed.importUsed)
      throw new BusinessException(ErrorCode.IMPORT_UNAVAILABLE);
    if ((input.generation ?? null) !== observed.generation) return conflict(observed);
    const now = Date.now();
    let simulation: SimulationInput;
    if ('importSave' in input) {
      const save = normalizeImportedSave(input.importSave, now);
      // 기기에서 가져온 진행은 승계 순간이 서버 시간의 시작점이다.
      save.lastSeen = now;
      save.worldStartedAt = Math.min(save.worldStartedAt, now);
      delete save.field;
      simulation = { pack: save.pack, initial: save, now, seed: randomInt(0x1_0000_0000), imported: true };
    } else {
      simulation = { pack: input.pack, initial: input.starter, now, seed: randomInt(0x1_0000_0000) };
    }
    return this.commit(token, observed, randomUUID(), input.requestId, hash, simulation);
  }

  action(token: string, body: unknown) {
    return this.advance(token, parseRequest(actionRequest, body));
  }

  checkpoint(token: string, body: unknown) {
    return this.advance(token, parseRequest(checkpointRequest, body));
  }

  private async advance(
    token: string,
    input: { requestId: string; gameId: string; baseRevision: number; command?: SimulationInput['command'] },
  ): Promise<GameResponse> {
    const hash = requestHash(input.command ? 'action' : 'checkpoint', input);
    const observed = await this.saves.readForWrite(token);
    const prior = priorResult(observed, input.requestId, hash);
    if (prior) return prior;
    const stored = current(observed);
    if (!stored) return conflict(observed);
    if (stored.gameId !== input.gameId) throw new BusinessException(ErrorCode.WORLD_MISMATCH);
    if (stored.revision !== input.baseRevision) return conflict(observed);
    return this.commit(token, observed, stored.gameId, input.requestId, hash, {
      initial: stored.save,
      pack: stored.save.pack,
      seed: 0,
      now: Date.now(),
      command: input.command,
    });
  }

  private async commit(
    token: string,
    observed: SaveSnapshot,
    gameId: string,
    requestId: string,
    hash: string,
    simulation: SimulationInput,
  ): Promise<GameResponse> {
    const accountId = observed.userId.toHexString();
    const pending = this.inFlight.get(accountId);
    if (pending) {
      // 같은 계정의 긴 복귀를 여러 워커에서 재생하지 않는다. 요청마다 자기 세션을 다시 확인한다.
      await pending.catch(() => undefined);
      return this.afterRace(token, observed, requestId, hash);
    }
    const work = this.simulateAndCommit(token, observed, gameId, requestId, hash, simulation);
    this.inFlight.set(accountId, work);
    try {
      return await work;
    } finally {
      this.inFlight.delete(accountId);
    }
  }

  private async simulateAndCommit(
    token: string,
    observed: SaveSnapshot,
    gameId: string,
    requestId: string,
    hash: string,
    simulation: SimulationInput,
  ): Promise<GameResponse> {
    const { save, ...effects } = await runSimulation(simulation);
    const revision = (observed.slot?.revision ?? 0) + 1;
    const receipt: GameReceipt = { requestId, requestHash: hash, revision, gameId, ...effects };
    const savedAt = new Date(simulation.now);
    if (await this.saves.commitIfUnchanged(token, observed, save, savedAt, gameId, receipt)) {
      return { save, revision, savedAt: savedAt.toISOString(), gameId, ...effects };
    }
    return this.afterRace(token, observed, requestId, hash);
  }

  private async afterRace(
    token: string,
    observed: SaveSnapshot,
    requestId: string,
    hash: string,
  ): Promise<GameResponse> {
    // 다른 인스턴스가 먼저 썼거나 세션이 사라졌으면 이전 상태에서 계산한 결과를 폐기한다.
    const latest = await this.saves.readForWrite(token);
    const prior = priorResult(latest, requestId, hash);
    if (prior) return prior;
    if (observed.gameId && latest.gameId && latest.gameId !== observed.gameId) {
      throw new BusinessException(ErrorCode.WORLD_MISMATCH);
    }
    if (latest.slot?.writeId === observed.slot?.writeId && latest.generation === observed.generation) {
      throw new BusinessException(ErrorCode.UNAVAILABLE, { retryAfter: 1 });
    }
    return conflict(latest);
  }
}
