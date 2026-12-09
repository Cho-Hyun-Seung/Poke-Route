// 계정과 저장 상태. 자동 저장과 직접 저장은 같은 슬롯과 revision을 사용한다.
import { ENCOUNTER_ITEMS, INCENSE_IDS, type CommandResult, type OfflineReport, type SaveData } from '../core/types';
import type { AdventureStart } from '../core/starters';
import { STAMP_TYPES, stampCount } from '../core/researchStamps';
import { selectedMoves } from '../core/moveset';
import { fetchMe, logout as apiLogout, type User } from '../net/auth';
import { cloudStore, localStore, type LoadResult, type PutResult, type SaveStore, type StoredSave } from '../net/saveStore';
import type { Controller } from './controller';
import { AccountPlay } from './accountPlay';
import { gameFailure, startOperation, type GameFailure, type GameReply } from '../net/accountGame';

export type SaveOutcome =
  | { ok: true }
  | { ok: false; reason: 'boss' | 'busy' }
  | Exclude<PutResult, { ok: true }>;

type Listener = () => void;
const AUTOSAVE_INTERVAL_MS = 30_000;

export class Session {
  user: User | null = null;
  store: SaveStore = localStore;
  revision: number | null = null;
  lastSavedAt: number | null = null;
  private savedProgress: SaveData | null = null;
  private pendingSave: Promise<SaveOutcome> | null = null;
  autoSaveIssue: 'auth' | 'conflict' | 'account_save_changed' | null = null;
  private retryAtByAccount = new Map<string, number>();
  private listeners = new Set<Listener>();
  private play: AccountPlay | null = null;
  private gameId: string | undefined;
  private emptyGeneration: string | undefined;
  private guestBeforeLogin: StoredSave | null | undefined;
  onPlayIssue?: (failure: GameFailure) => void;
  onRecoveredReport?: (report: OfflineReport) => void;
  private awaitingReport = false;
  private deliveredReport?: OfflineReport;
  lastPlayIssue: GameFailure | null = null;

  get canImportGuest(): boolean {
    return this.emptyGeneration === undefined;
  }

  get saving(): boolean {
    return this.pendingSave !== null;
  }

  get retryAfterMs(): number {
    if (!this.user || this.store.kind !== 'cloud') return 0;
    return Math.max(0, (this.retryAtByAccount.get(this.user.id) ?? 0) - performance.now());
  }

  async waitForSave(): Promise<void> {
    await this.pendingSave;
    await this.play?.wait();
  }

  startAutoSave(ctl: Controller, ready: () => boolean, onResult: (result: SaveOutcome) => void): () => void {
    const timer = setInterval(async () => {
      if (!ready() || this.autoSaveIssue || this.retryAfterMs > 0 || ctl.isBoss || ctl.catchingUp || this.saving) return;
      onResult(await this.save(ctl));
    }, AUTOSAVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }

  on(f: Listener): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  private emit(): void {
    this.listeners.forEach((f) => f());
  }

  /** 부팅: 로그인 상태 확인 → 해당 저장소에서 불러오기 */
  async boot(): Promise<LoadResult & { cloudFailed: boolean }> {
    const user = await fetchMe();
    if (user) {
      try {
        return { ...await this.loadAccountProgress(user), cloudFailed: false };
      } catch {
        // 타이틀 미리보기는 계정 서버에 연결할 수 없어도 기기 기록을 보여 준다.
      }
    }
    this.user = null;
    this.store = localStore;
    return { ...await this.loadProgress(), cloudFailed: !!user };
  }

  async loadAccountProgress(user: User): Promise<LoadResult> {
    this.user = user;
    this.store = cloudStore;
    return this.loadProgress();
  }

  /** 빈 계정은 빈 슬롯의 세대와 가져올 수 있는 기기 기록을 각각 보관한다. */
  async loadProgress(): Promise<LoadResult> {
    const result = await this.store.load();
    this.adopt(result.stored);
    this.emptyGeneration = result.generation;
    if (this.store.kind === 'cloud' && result.corrupt) throw new Error('계정 기록을 복원할 수 없어요');
    if (this.store.kind === 'cloud' && !result.stored) {
      const local = await localStore.load();
      this.guestBeforeLogin = local.stored;
      return { stored: local.stored, corrupt: local.corrupt || result.corrupt };
    }
    return result;
  }

  private adopt(stored: StoredSave | null): void {
    this.autoSaveIssue = null;
    this.revision = stored?.revision ?? null;
    this.lastSavedAt = stored?.savedAt ?? null;
    this.savedProgress = stored?.save ?? null;
    this.gameId = stored?.gameId;
  }

  isDirty(ctl: Controller): boolean {
    if (this.play) return this.play.unconfirmed;
    const saved = this.savedProgress;
    const current = ctl.world.save;
    return (current.gymBadges?.length ?? 0) !== (saved?.gymBadges?.length ?? 0)
      || !!ctl.world.gym !== !!saved?.field?.gym
      || current.coins !== (saved?.coins ?? 0)
      || current.ball !== (saved?.ball ?? 'poke')
      || current.ballStock.great !== (saved?.ballStock.great ?? 0)
      || current.ballStock.ultra !== (saved?.ballStock.ultra ?? 0)
      || INCENSE_IDS.some((id) => current.encounterBoosts?.[id] !== saved?.encounterBoosts?.[id])
      || ENCOUNTER_ITEMS.some((id) => (current.items[id] ?? 0) !== (saved?.items[id] ?? 0))
      || current.lure?.type !== saved?.lure?.type
      || current.lure?.remaining !== saved?.lure?.remaining
      || current.shinyDex?.length !== saved?.shinyDex?.length
      || !!saved && (current.dex.length !== saved.dex.length || Object.keys(current.owned).length !== Object.keys(saved.owned).length)
      || current.starterId !== saved?.starterId
      || current.trainerName !== saved?.trainerName
      || current.stats.playMs - (saved?.stats.playMs ?? 0) > 5_000
      || current.research?.nextOfferAt !== saved?.research?.nextOfferAt
      || !!saved && STAMP_TYPES.some((type) => stampCount(current.items, type) !== stampCount(saved.items, type))
      || current.research?.active?.startedAt !== saved?.research?.active?.startedAt
      || current.research?.auto !== saved?.research?.auto
      || current.research?.specialType !== saved?.research?.specialType
      || current.research?.allowStampExchange !== saved?.research?.allowStampExchange
      || current.research?.offers.length !== saved?.research?.offers.length
      || current.locationId !== (saved?.locationId ?? ctl.pack.journey.start)
      || current.itineraryIndex !== (saved?.itineraryIndex ?? 0)
      || current.visitedLocations.length !== (saved?.visitedLocations?.length ?? 1)
      || Object.entries(current.encounteredAt).some(([id, seen]) => seen.length !== (saved?.encounteredAt[id]?.length ?? 0))
      || Object.entries(current.owned).some(([id, owned]) => {
        const previous = saved?.owned[id];
        if (saved && (!previous || !!previous.shiny !== !!owned.shiny)) return true;
        if (!!owned.researchExcluded !== !!previous?.researchExcluded) return true;
        if (!owned.allowedMoves && !previous?.allowedMoves) return false;
        const species = ctl.world.px.species.get(id);
        if (!species) return false;
        const moves = selectedMoves(species, owned);
        const savedMoves = selectedMoves(species, previous);
        return moves.length !== savedMoves.length || moves.some((move, index) => move !== savedMoves[index]);
      });
  }

  save(ctl: Controller, force = false): Promise<SaveOutcome> {
    return this.saveAtRevision(ctl, force ? null : this.revision);
  }

  private async saveAtRevision(ctl: Controller, revision: number | null): Promise<SaveOutcome> {
    if (ctl.isBoss) return { ok: false, reason: 'boss' };
    if (this.saving || ctl.catchingUp) return { ok: false, reason: 'busy' };
    const retryAfterMs = this.retryAfterMs;
    if (retryAfterMs > 0) return { ok: false, reason: 'rate_limited', retryAfterMs };
    this.pendingSave = this.writeSnapshot(ctl, revision);
    this.emit();
    try {
      return await this.pendingSave;
    } finally {
      this.pendingSave = null;
      this.emit();
    }
  }

  private async writeSnapshot(ctl: Controller, revision: number | null): Promise<SaveOutcome> {
    if (this.store === cloudStore) {
      if (!this.play) return { ok: false, reason: 'busy' };
      const result = await this.play.send({ checkpoint: true });
      if (result.ok) return { ok: true };
      this.handleFailure(ctl, result);
      return result;
    }
    if (!this.store.put) return { ok: false, reason: 'invalid' };
    const snap = ctl.snapshot();
    const res = await this.store.put(snap, revision);
    if (res.ok) {
      this.autoSaveIssue = null;
      this.revision = res.revision;
      this.lastSavedAt = Date.now();
      this.savedProgress = snap;
      ctl.acknowledgeSave(res.lastSeen ?? snap.lastSeen);
      return { ok: true };
    }
    this.handleFailure(ctl, res);
    return res;
  }

  private handleFailure(ctl: Controller, res: GameFailure, checkpoint = true): void {
    if (checkpoint && res.reason === 'rate_limited' && this.user) {
      this.retryAtByAccount.set(this.user.id, performance.now() + res.retryAfterMs);
    }
    if (res.reason === 'conflict' || res.reason === 'account_save_changed' || res.reason === 'auth') {
      this.autoSaveIssue = res.reason;
    }
    if (res.reason === 'auth') {
      this.disconnect(ctl);
      this.user = null;
      this.store = localStore;
      this.revision = null;
    }
  }

  /** 기기 저장 충돌에서 사용자가 선택한 revision을 기준으로 쓴다. */
  overwrite(ctl: Controller, current: StoredSave): Promise<SaveOutcome> {
    if (this.store === cloudStore) return Promise.resolve({ ok: false, reason: 'conflict', current });
    return this.saveAtRevision(ctl, current.revision);
  }

  private disconnect(ctl: Controller): void {
    this.play?.stop();
    this.play = null;
    this.awaitingReport = false;
    this.deliveredReport = undefined;
    ctl.setAccountPlay(null);
  }

  private connect(ctl: Controller, stored?: StoredSave): AccountPlay {
    this.disconnect(ctl);
    let first = !stored;
    const position = stored?.gameId ? { gameId: stored.gameId, revision: stored.revision } : null;
    const play = new AccountPlay(position, (state) => {
      this.adopt(state);
      this.lastPlayIssue = null;
      ctl.acceptAccountState(state.save, state.events ?? [], first);
      first = false;
      if (this.awaitingReport) {
        this.awaitingReport = false;
        if (state.report && this.onRecoveredReport) {
          this.deliveredReport = state.report;
          this.onRecoveredReport(state.report);
        }
      }
      this.emit();
    });
    this.play = play;
    const notifyFailure = (result: GameFailure, checkpoint = true) => {
      this.handleFailure(ctl, result, checkpoint);
      this.lastPlayIssue = result;
      this.emit();
      this.onPlayIssue?.(result);
    };
    ctl.setAccountPlay({
      command: async (command): Promise<CommandResult> => {
        const result = await play.send({ command });
        if (this.play !== play) return { ok: false, reason: 'busy' };
        if (result.ok) return result.state.result ?? { ok: false, reason: 'busy' };
        notifyFailure(result, false);
        return { ok: false, reason: result.reason };
      },
      resume: async () => {
        const result = await play.send({ checkpoint: true });
        if (this.play !== play) return null;
        if (result.ok) return result.state.report === this.deliveredReport ? null : result.state.report ?? null;
        this.awaitingReport = true;
        notifyFailure(result);
        return null;
      },
    });
    return play;
  }

  async startAccount(ctl: Controller, initial: SaveData | AdventureStart): Promise<GameReply> {
    if (this.store !== cloudStore || !this.user) return { ok: false, reason: 'auth' };
    const play = !this.gameId && this.play?.unconfirmed ? this.play : this.connect(ctl);
    const start = typeof initial === 'object' && 'version' in initial
      ? { importSave: initial }
      : { pack: ctl.pack.id, starter: typeof initial === 'string' ? { starterId: initial, trainerName: '트레이너' } : initial };
    const result = await play.send({ start: startOperation(start, this.emptyGeneration) });
    if (!result.ok) this.handleFailure(ctl, result);
    return result;
  }

  /** 계정의 기존 슬롯은 그대로 두고 현재 게스트 모험과 이 기기의 revision으로 돌아간다. */
  async keepGuest(ctl: Controller): Promise<void> {
    await this.waitForSave();
    await apiLogout();
    this.disconnect(ctl);
    this.user = null;
    this.store = localStore;
    this.adopt(this.guestBeforeLogin === undefined ? (await localStore.load()).stored : this.guestBeforeLogin);
    this.guestBeforeLogin = undefined;
    this.emit();
  }

  /** 로그인 직후: 서버 저장을 확인해 선택지를 돌려준다. */
  async afterLogin(user: User): Promise<{ cloud: StoredSave | null }> {
    await this.waitForSave();
    const r = await cloudStore.load();
    if (r.corrupt) throw new Error('계정 기록을 복원할 수 없어요');
    if (this.store.kind === 'local') {
      this.guestBeforeLogin = this.savedProgress && this.revision !== null
        ? { save: this.savedProgress, revision: this.revision, savedAt: this.lastSavedAt ?? this.savedProgress.lastSeen } : null;
    }
    this.user = user;
    this.store = cloudStore;
    this.adopt(r.stored);
    this.emptyGeneration = r.generation;
    this.emit();
    return { cloud: r.stored };
  }

  /** 서버 사본을 불러와 월드를 교체 */
  async useStored(ctl: Controller, stored: StoredSave): Promise<OfflineReport | null> {
    if (this.store === cloudStore && !stored.gameId) throw new Error('계정 모험의 식별자를 확인할 수 없어요');
    this.adopt(stored);
    if (this.store === cloudStore) {
      const play = this.connect(ctl, stored);
      ctl.acceptAccountState(stored.save, [], true);
      const result = await play.send({ checkpoint: true });
      if (!result.ok) {
        this.awaitingReport = true;
        this.handleFailure(ctl, result);
        this.lastPlayIssue = result;
        this.onPlayIssue?.(result);
      }
      this.emit();
      return result.ok ? result.state.report ?? null : null;
    }
    this.disconnect(ctl);
    const rep = await ctl.replaceWorld(stored.save);
    this.emit();
    return rep;
  }

  async logout(ctl: Controller, chooseStarter: () => Promise<AdventureStart>): Promise<OfflineReport | null> {
    await apiLogout();
    this.user = null;
    this.store = localStore;
    this.disconnect(ctl);
    const r = await localStore.load();
    this.adopt(r.stored);
    const rep = await ctl.replaceWorld(r.stored?.save ?? await chooseStarter());
    this.emit();
    return rep;
  }

  async resetSave(ctl: Controller, starter: AdventureStart): Promise<SaveOutcome> {
    if (this.store === cloudStore) {
      try {
        // 삭제 확인 화면에서 보던 계정과 revision만 지운다. 다른 기기의 새 모험은 그대로 둔다.
        if (this.gameId && this.revision !== null) {
          await cloudStore.clear({ gameId: this.gameId, baseRevision: this.revision });
        }
        const empty = await cloudStore.load();
        if (empty.stored) {
          const failure = { ok: false, reason: 'conflict', current: empty.stored } as const;
          this.handleFailure(ctl, failure);
          return failure;
        }
        if (empty.corrupt) return { ok: false, reason: 'server' };
        this.emptyGeneration = empty.generation;
      } catch (error) {
        const failure = gameFailure(error);
        this.handleFailure(ctl, failure);
        return failure;
      }
      this.disconnect(ctl);
      this.adopt(null);
      const result = await this.startAccount(ctl, starter);
      if (!result.ok) return result;
    } else {
      await this.store.clear();
      this.disconnect(ctl);
      this.adopt(null);
      await ctl.replaceWorld(starter);
    }
    this.emit();
    return { ok: true };
  }

  snapshotFor(ctl: Controller): SaveData {
    return ctl.snapshot();
  }
}
