// 저장소: 게스트는 이 기기(localStorage), 로그인하면 계정(서버). 저장은 사용자가 버튼을 눌렀을 때만.
import { parseSave, parseSaveJson } from '../core/save';
import type { SaveData } from '../core/types';
import { api, ApiError } from './api';

export interface StoredSave {
  save: SaveData;
  revision: number;
  savedAt: number;
}
export type LoadResult = { stored: StoredSave | null; corrupt: boolean };
export type PutResult =
  | { ok: true; revision: number; savedAt: number; lastSeen?: number }
  | { ok: false; reason: 'conflict'; current: StoredSave }
  | { ok: false; reason: 'network' | 'auth' | 'invalid' | 'server' | 'quota' };

export interface SaveStore {
  kind: 'local' | 'cloud';
  load(): Promise<LoadResult>;
  put(save: SaveData, baseRevision: number | null): Promise<PutResult>;
  clear(): Promise<void>;
}

export const LOCAL_KEY = 'wildroute_save_v1';
export const LOCAL_BAK = 'wildroute_save_v1_bak';
const LOCAL_REV = 'wildroute_save_rev';

function ls(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readLocal(s: Storage): LoadResult {
  const mainRaw = s.getItem(LOCAL_KEY);
  const bakRaw = s.getItem(LOCAL_BAK);
  const revision = Number(s.getItem(LOCAL_REV) ?? '0') || 0;
  const main = parseSaveJson(mainRaw);
  if (main) return { stored: { save: main, revision, savedAt: main.lastSeen }, corrupt: false };
  const bak = parseSaveJson(bakRaw);
  if (bak) return { stored: { save: bak, revision, savedAt: bak.lastSeen }, corrupt: mainRaw !== null };
  return { stored: null, corrupt: mainRaw !== null || bakRaw !== null };
}

function withLocalLock<T>(work: () => T): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(LOCAL_KEY, work);
  return Promise.resolve(work());
}

export const localStore: SaveStore = {
  kind: 'local',
  async load() {
    const s = ls();
    return s ? readLocal(s) : { stored: null, corrupt: false };
  },
  async put(save, baseRevision) {
    const s = ls();
    if (!s) return { ok: false, reason: 'quota' };
    try {
      return await withLocalLock<PutResult>(() => {
        const { stored } = readLocal(s);
        if (stored && stored.revision !== baseRevision) return { ok: false, reason: 'conflict', current: stored };
        if (!stored && baseRevision !== null) return { ok: false, reason: 'invalid' };
        const previous = s.getItem(LOCAL_KEY);
        if (previous && parseSaveJson(previous)) s.setItem(LOCAL_BAK, previous);
        const revision = (stored?.revision ?? 0) + 1;
        s.setItem(LOCAL_KEY, JSON.stringify(save));
        s.setItem(LOCAL_REV, String(revision));
        return { ok: true, revision, savedAt: save.lastSeen };
      });
    } catch {
      return { ok: false, reason: 'quota' };
    }
  },
  async clear() {
    await withLocalLock(() => {
      const s = ls();
      s?.removeItem(LOCAL_KEY);
      s?.removeItem(LOCAL_BAK);
      s?.removeItem(LOCAL_REV);
    });
  },
};

interface ServerSave {
  save: unknown;
  revision: number;
  savedAt: string;
}
function fromServer(r: ServerSave): StoredSave | null {
  const save = parseSave(r.save);
  return save ? { save, revision: r.revision, savedAt: Date.parse(r.savedAt) } : null;
}

export const cloudStore: SaveStore = {
  kind: 'cloud',
  async load() {
    try {
      const r = await api<ServerSave>('/saves/main');
      const stored = fromServer(r);
      return { stored, corrupt: stored === null };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { stored: null, corrupt: false };
      throw e;
    }
  },
  async put(save, baseRevision) {
    try {
      const r = await api<{ revision: number; savedAt: string; lastSeen?: number }>('/saves/main', {
        method: 'PUT',
        json: { save, baseRevision },
      });
      return { ok: true, revision: r.revision, savedAt: Date.parse(r.savedAt), lastSeen: r.lastSeen };
    } catch (e) {
      if (!(e instanceof ApiError)) return { ok: false, reason: 'server' };
      if (e.status === 0) return { ok: false, reason: 'network' };
      if (e.status === 401) return { ok: false, reason: 'auth' };
      if (e.status === 409) {
        const cur = (e.body as { current?: ServerSave } | null)?.current;
        const stored = cur ? fromServer(cur) : null;
        if (stored) return { ok: false, reason: 'conflict', current: stored };
      }
      if (e.status === 422) return { ok: false, reason: 'invalid' };
      return { ok: false, reason: 'server' };
    }
  },
  async clear() {
    await api('/saves/main', { method: 'DELETE' });
  },
};
