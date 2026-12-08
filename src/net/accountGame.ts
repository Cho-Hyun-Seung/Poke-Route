import type { StarterSelection } from '../core/starters';
import { parseSave } from '../core/save';
import type { Command, CommandResult, GameEvent, OfflineReport, SaveData } from '../core/types';
import { api, ApiError } from './api';
import type { LoadResult, PutResult, StoredSave } from './saveStore';

export interface AccountState extends StoredSave {
  gameId: string;
  report?: OfflineReport;
  result?: CommandResult;
  events?: GameEvent[];
}

type Start = { pack: SaveData['pack']; starter: StarterSelection } | { importSave: SaveData };
export type GameOperation =
  | { path: '/game/start'; body: Start & { requestId: string; generation?: string } }
  | {
      path: '/game/actions';
      body: { requestId: string; gameId: string; baseRevision: number; command: Command };
    }
  | { path: '/saves/main'; body: { requestId: string; gameId: string; baseRevision: number } };

interface WireState {
  gameId: string;
  save: unknown;
  revision: number;
  savedAt: string;
  result?: CommandResult;
  events?: GameEvent[];
  report?: OfflineReport;
}

function readState(wire: WireState | null | undefined): AccountState | null {
  const save = parseSave(wire?.save);
  if (
    !save ||
    !wire ||
    typeof wire.gameId !== 'string' ||
    !wire.gameId ||
    !Number.isSafeInteger(wire.revision) ||
    wire.revision < 1 ||
    !Number.isFinite(Date.parse(wire.savedAt))
  )
    return null;
  return {
    save,
    revision: wire.revision,
    gameId: wire.gameId,
    savedAt: Date.parse(wire.savedAt),
    report: wire.report,
    events: wire.events,
    result: wire.result,
  };
}

export async function loadAccountGame(): Promise<LoadResult> {
  try {
    const state = readState(await api<WireState>('/saves/main'));
    return { stored: state, corrupt: !state };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'not_found') {
      if (error.data === null) return { stored: null, corrupt: false };
      const generation = (error.data as { generation?: unknown } | null)?.generation;
      if (typeof generation === 'string' && generation) return { stored: null, corrupt: false, generation };
    }
    throw error;
  }
}

export type GameFailure = Exclude<PutResult, { ok: true }>;
export type GameReply = { ok: true; state: AccountState } | GameFailure;

export function startOperation(start: Start, generation?: string): GameOperation {
  return {
    path: '/game/start',
    body: { ...start, ...(generation && { generation }), requestId: crypto.randomUUID() },
  };
}

/** 명령과 주기 저장에는 서버가 발급한 슬롯 식별자·revision만 보내고, 서버 응답으로 상태를 교체한다. */
export async function sendGameOperation(operation: GameOperation): Promise<GameReply> {
  try {
    const wire = await api<WireState>(operation.path, {
      method: operation.path === '/saves/main' ? 'PUT' : 'POST',
      json: operation.body,
    });
    const state = readState(wire);
    if (!state || (operation.path === '/game/actions' && typeof state.result?.ok !== 'boolean')) {
      return { ok: false, reason: 'server' };
    }
    return { ok: true, state };
  } catch (error) {
    return gameFailure(error);
  }
}

export function gameFailure(error: unknown): GameFailure {
  if (!(error instanceof ApiError)) return { ok: false, reason: 'server' };
  if (error.status === 0) return { ok: false, reason: 'network' };
  if (error.status === 401) return { ok: false, reason: 'auth' };
  if (error.status === 409 && error.code === 'import_unavailable')
    return { ok: false, reason: 'import_unavailable' };
  if (error.status === 409 && error.code === 'world_mismatch') {
    return { ok: false, reason: 'account_save_changed', cause: 'world_mismatch' };
  }
  if (error.status === 409 && error.code === 'conflict') {
    if (error.data === null) return { ok: false, reason: 'account_save_changed', cause: 'slot_deleted' };
    const current = readState((error.data as { current?: WireState } | null)?.current);
    if (current) return { ok: false, reason: 'conflict', current };
  }
  if (error.status === 404 && error.code === 'not_found')
    return { ok: false, reason: 'account_save_changed', cause: 'slot_deleted' };
  if (error.status === 422 || error.status === 400 || error.status === 413)
    return { ok: false, reason: 'invalid' };
  if (error.status === 429)
    return { ok: false, reason: 'rate_limited', retryAfterMs: error.retryAfterMs ?? 60_000 };
  return { ok: false, reason: 'server' };
}
