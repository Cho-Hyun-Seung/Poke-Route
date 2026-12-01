// 계정·저장 상태. 저장은 사용자가 저장 버튼을 누를 때만 일어난다.
import type { OfflineReport, SaveData } from '../core/types';
import type { StarterId } from '../core/starters';
import { selectedMoves } from '../core/moveset';
import { fetchMe, logout as apiLogout, type User } from '../net/auth';
import { cloudStore, localStore, type LoadResult, type PutResult, type SaveStore, type StoredSave } from '../net/saveStore';
import type { Controller } from './controller';

export type SaveOutcome =
  | { ok: true }
  | { ok: false; reason: 'boss' | 'busy' | 'network' | 'auth' | 'invalid' | 'server' | 'quota' }
  | { ok: false; reason: 'conflict'; current: StoredSave };

type Listener = () => void;

export class Session {
  user: User | null = null;
  store: SaveStore = localStore;
  revision: number | null = null;
  lastSavedAt: number | null = null;
  private savedProgress: SaveData | null = null;
  saving = false;
  private listeners = new Set<Listener>();

  on(f: Listener): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  private emit(): void {
    this.listeners.forEach((f) => f());
  }

  /** 부팅: 로그인 상태 확인 → 해당 저장소에서 불러오기 */
  async boot(): Promise<LoadResult & { cloudFailed: boolean }> {
    this.user = await fetchMe();
    this.store = this.user ? cloudStore : localStore;
    try {
      return { ...await this.loadProgress(), cloudFailed: false };
    } catch (error) {
      if (this.store.kind === 'local') throw error;
      this.user = null;
      this.store = localStore;
      return { ...await this.loadProgress(), cloudFailed: true };
    }
  }

  /** 빈 계정은 기기 저장을 이어가고, 첫 계정 저장에는 서버의 빈 리비전을 사용한다. */
  async loadProgress(): Promise<LoadResult> {
    const result = await this.store.load();
    this.adopt(result.stored);
    if (this.store.kind === 'cloud' && !result.stored) {
      const local = await localStore.load();
      return { stored: local.stored, corrupt: local.corrupt || result.corrupt };
    }
    return result;
  }

  private adopt(stored: StoredSave | null): void {
    this.revision = stored?.revision ?? null;
    this.lastSavedAt = stored?.savedAt ?? null;
    this.savedProgress = stored?.save ?? null;
  }

  isDirty(ctl: Controller): boolean {
    const saved = this.savedProgress;
    const current = ctl.world.save;
    return current.starterId !== saved?.starterId
      || current.stats.playMs - (saved?.stats.playMs ?? 0) > 5_000
      || current.locationId !== (saved?.locationId ?? ctl.pack.journey.start)
      || current.itineraryIndex !== (saved?.itineraryIndex ?? 0)
      || current.visitedLocations.length !== (saved?.visitedLocations?.length ?? 1)
      || Object.entries(current.encounteredAt).some(([id, seen]) => seen.length !== (saved?.encounteredAt[id]?.length ?? 0))
      || Object.entries(current.owned).some(([id, owned]) => {
        const previous = saved?.owned[id];
        if (!owned.allowedMoves && !previous?.allowedMoves) return false;
        const species = ctl.world.px.species.get(id);
        if (!species) return false;
        const moves = selectedMoves(species, owned);
        const savedMoves = selectedMoves(species, previous);
        return moves.length !== savedMoves.length || moves.some((move, index) => move !== savedMoves[index]);
      });
  }

  async save(ctl: Controller, force = false): Promise<SaveOutcome> {
    if (ctl.isBoss) return { ok: false, reason: 'boss' };
    if (this.saving || ctl.catchingUp) return { ok: false, reason: 'busy' };
    this.saving = true;
    this.emit();
    try {
      const snap = ctl.snapshot();
      const res: PutResult = await this.store.put(snap, force ? null : this.revision);
      if (res.ok) {
        this.revision = res.revision;
        this.lastSavedAt = Date.now();
        this.savedProgress = snap;
        ctl.acknowledgeSave(res.lastSeen ?? snap.lastSeen);
        return { ok: true };
      }
      if (res.reason === 'auth') {
        this.user = null;
        this.store = localStore;
        this.revision = null;
      }
      return res;
    } finally {
      this.saving = false;
      this.emit();
    }
  }

  /** 충돌 시 서버 사본 기준으로 덮어쓰기 */
  async overwrite(ctl: Controller, current: StoredSave): Promise<SaveOutcome> {
    this.revision = current.revision;
    return this.save(ctl);
  }

  /** 로그인 직후: 서버 저장을 확인해 선택지를 돌려준다. */
  async afterLogin(user: User): Promise<{ cloud: StoredSave | null }> {
    this.user = user;
    this.store = cloudStore;
    const r = await cloudStore.load();
    this.revision = r.stored?.revision ?? null;
    this.emit();
    return { cloud: r.stored };
  }

  /** 서버 사본을 불러와 월드를 교체 */
  async useStored(ctl: Controller, stored: StoredSave): Promise<OfflineReport | null> {
    this.adopt(stored);
    const rep = await ctl.replaceWorld(stored.save);
    this.emit();
    return rep;
  }

  async logout(ctl: Controller, chooseStarter: () => Promise<StarterId>): Promise<OfflineReport | null> {
    try {
      await apiLogout();
    } catch {
      /* 서버 실패여도 이 기기는 게스트로 돌아간다 */
    }
    this.user = null;
    this.store = localStore;
    const r = await localStore.load();
    this.adopt(r.stored);
    const rep = await ctl.replaceWorld(r.stored?.save ?? await chooseStarter());
    this.emit();
    return rep;
  }

  async resetSave(ctl: Controller, starter: StarterId): Promise<void> {
    await this.store.clear();
    this.adopt(null);
    await ctl.replaceWorld(starter);
    this.emit();
  }

  snapshotFor(ctl: Controller): SaveData {
    return ctl.snapshot();
  }
}
