// 씬·UI와 코어 사이의 접점. 고정 틱 누적, 명령, 이벤트 분배, 백그라운드 복귀(3장 8번).
import { BALANCE as B } from '../config/balance';
import { LAYOUT } from '../config/layout';
import type { AdventureStart } from '../core/starters';
import type { Command, CommandResult, GameEvent, OfflineReport, Pack, SaveData } from '../core/types';
import { apply, applyOffline, createWorld, drainEvents, tick, toSave, type World } from '../core/world';

export type Listener = (events: GameEvent[]) => void;
type ReplayResult = { save: SaveData; report: OfflineReport };
type AccountPlay = {
  command: (command: Command) => Promise<CommandResult>;
  resume: () => Promise<OfflineReport | null>;
};
type FieldTap = { kind: 'ally' | 'focus' | 'capture'; ok: boolean; speciesId: string };

function replayInWorker(pack: Pack, save: SaveData, until: number): Promise<ReplayResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./replay.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<ReplayResult>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.postMessage({ pack, save, until });
  });
}

export class Controller {
  world: World;
  private frameAt: number;
  private replay: Promise<OfflineReport | null> | null = null;
  private listeners = new Set<Listener>();
  private worldListeners = new Set<() => void>();
  private hiddenAt: number | null = null;
  private account: AccountPlay | null = null;
  private serverClock = 0;
  private clockReceivedAt = 0;
  get catchingUp(): boolean {
    return this.replay !== null;
  }

  get accountPlay(): boolean {
    return this.account !== null;
  }

  constructor(
    readonly pack: Pack,
    initial: SaveData | AdventureStart | null,
    readonly seed: number,
  ) {
    this.world = createWorld(pack, initial, seed, Date.now());
    this.frameAt = this.world.now;
  }

  setAccountPlay(account: AccountPlay | null): void {
    this.account = account;
  }

  /** 서버가 확정한 필드에서 예측을 다시 시작한다. 열린 상세 화면과 지도 선택은 같은 모험에서 유지한다. */
  acceptAccountState(save: SaveData, events: GameEvent[], changeAdventure = false): void {
    const restored = createWorld(this.pack, save, this.seed, save.lastSeen);
    if (changeAdventure) {
      this.replay = null;
      this.world = restored;
      this.worldListeners.forEach((listener) => listener());
    } else Object.assign(this.world, restored);
    this.frameAt = this.serverClock = save.lastSeen;
    this.clockReceivedAt = performance.now();
    this.world.events = events;
    this.flush();
  }

  private clock(): number {
    return this.account ? this.serverClock + Math.floor(performance.now() - this.clockReceivedAt) : Date.now();
  }

  async replaceWorld(initial: SaveData | AdventureStart, now = Date.now()): Promise<OfflineReport | null> {
    // 계정 변경이나 초기화가 이전 복귀 계산보다 우선한다.
    this.replay = null;
    this.world = createWorld(this.pack, initial, this.seed, now);
    this.frameAt = this.world.now;
    this.worldListeners.forEach((f) => f());
    return typeof initial === 'object' && 'version' in initial ? this.replayUntil(now) : null;
  }

  private replayUntil(now: number): Promise<OfflineReport | null> {
    const w = this.world;
    const start = this.frameAt;
    w.save.lastSeen = Math.max(w.save.lastSeen, start);
    if (now - start < B.CATCHUP_LIMIT_MS || typeof Worker === 'undefined') {
      const report = applyOffline(w, now);
      this.frameAt = w.now;
      if (report.newSightings.length) {
        for (const speciesId of report.newSightings) {
          w.events.push({ t: 'discovery', locationId: report.locationId, speciesId });
        }
        this.flush();
      }
      return Promise.resolve(report);
    }
    const job = replayInWorker(this.pack, toSave(w, start), now)
      .then(({ save, report }) => {
        if (this.world !== w) return null;
        this.world = createWorld(this.pack, save, this.seed, now);
        this.frameAt = this.world.now;
        this.worldListeners.forEach((f) => f());
        return report;
      })
      .catch(() => {
        if (this.world !== w) return null;
        const report = applyOffline(w, now);
        this.frameAt = w.now;
        this.worldListeners.forEach((f) => f());
        return report;
      })
      .finally(() => {
        if (this.replay === job) this.replay = null;
      });
    this.replay = job;
    return job;
  }

  on(f: Listener): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  onWorldReplaced(f: () => void): () => void {
    this.worldListeners.add(f);
    return () => this.worldListeners.delete(f);
  }

  /** 틱은 원래 경계 시각에 실행하고 프레임 사이의 잔여 시간도 세이브에 포함한다. */
  private advanceTo(now: number, limit = Infinity): void {
    const elapsed = Math.max(0, now - this.frameAt);
    const total = this.world.tickRemainderMs + elapsed;
    const due = Math.floor(total / B.TICK_MS);
    const ticks = Math.min(due, limit);
    const lastTick = this.frameAt - this.world.tickRemainderMs;
    for (let i = 1; i <= ticks; i++) tick(this.world, B.TICK_MS, lastTick + i * B.TICK_MS);
    this.frameAt = ticks === due ? this.frameAt + elapsed : lastTick + ticks * B.TICK_MS;
    this.world.tickRemainderMs = ticks === due ? total - ticks * B.TICK_MS : 0;
  }

  step(deltaMs: number): number {
    if (this.hiddenAt !== null || this.replay) return 0;
    const now = this.clock();
    if (now < this.frameAt) {
      // 기기 시계가 뒤로 바뀌어도 진행 중인 전투는 프레임 경과량으로 계속 움직인다.
      const total = this.world.tickRemainderMs + Math.min(deltaMs, B.TICK_MS * B.MAX_TICKS_PER_FRAME);
      const ticks = Math.floor(total / B.TICK_MS);
      for (let i = 0; i < ticks; i++) tick(this.world, B.TICK_MS, this.frameAt);
      this.world.tickRemainderMs = total - ticks * B.TICK_MS;
    } else {
      this.advanceTo(now, B.MAX_TICKS_PER_FRAME);
    }
    this.flush();
    return this.world.tickRemainderMs / B.TICK_MS;
  }

  flush(): void {
    const ev = drainEvents(this.world);
    if (ev.length) this.listeners.forEach((f) => f(ev));
  }

  command(c: Command): CommandResult {
    if (this.account || this.replay || this.hiddenAt !== null) return { ok: false, reason: 'busy' };
    const now = Date.now();
    this.advanceTo(now);
    const r = apply(this.world, c, now);
    this.flush();
    return r;
  }

  async execute(c: Command): Promise<CommandResult> {
    if (this.replay || this.hiddenAt !== null) return { ok: false, reason: 'busy' };
    return this.account ? this.account.command(c) : this.command(c);
  }

  snapshot(now = this.clock()): SaveData {
    if (!this.replay && this.hiddenAt === null) this.advanceTo(now);
    return toSave(this.world, this.frameAt);
  }

  acknowledgeSave(seen: number): void {
    this.world.save.lastSeen = Math.max(this.world.save.lastSeen, seen);
    this.world.now = Math.max(this.world.now, seen);
    this.frameAt = Math.max(this.frameAt, seen);
  }

  /** 포획 중인 볼이 겹치면 시간 제한이 있는 포획 입력을 우선한다. */
  private targetAt(lx: number, ly: number) {
    let best: World['units'][number] | null = null;
    let nearest = Infinity;
    for (const u of this.world.units) {
      if (u.side === 'boss' || u.side === 'trainer' || u.state === 'fleeing') continue;
      const d = Math.hypot(u.x - lx, u.y - 7 - ly);
      if (d > B.TAP_RADIUS_PX) continue;
      if (best?.state === 'capturing' && u.state !== 'capturing') continue;
      const firstBall = u.state === 'capturing' && best?.state !== 'capturing';
      if (firstBall || d < nearest) {
        nearest = d;
        best = u;
      }
    }
    if (!best) return null;
    const kind = best.side === 'ally' ? 'ally' : best.state === 'capturing' ? 'capture' : 'focus';
    const command: Command | null = kind === 'ally' ? null :
      { type: kind === 'capture' ? 'captureTap' : 'focus', wildId: best.uid };
    return { tap: { kind, ok: true, speciesId: best.speciesId } as FieldTap, command };
  }

  tapAt(lx: number, ly: number): FieldTap | null {
    const target = this.targetAt(lx, ly);
    if (!target) return null;
    return { ...target.tap, ok: !target.command || this.command(target.command).ok };
  }

  async tap(lx: number, ly: number): Promise<FieldTap | null> {
    const target = this.targetAt(lx, ly);
    if (!target) return null;
    return { ...target.tap, ok: !target.command || (await this.execute(target.command)).ok };
  }

  // ---------- 백그라운드(3장 8번) ----------
  hide(now = this.clock()): void {
    if (this.hiddenAt !== null) return;
    // 기기가 먼저 잠들어 마지막 프레임이 오래된 경우, 그 공백까지 복귀 시 한 번에 정산한다.
    if (!this.replay && now - this.frameAt < B.CATCHUP_LIMIT_MS) {
      this.advanceTo(now);
      this.flush();
    }
    this.hiddenAt = now;
  }

  async show(now = Date.now()): Promise<OfflineReport | null> {
    if (this.hiddenAt === null) return null;
    this.hiddenAt = null;
    while (this.replay) await this.replay;
    if (this.account && this.hiddenAt === null) {
      // 숨겨진 시간은 서버가 정산한다. 연결이 끊겨도 그 시간을 프레임 틱으로 다시 재생하지 않는다.
      this.serverClock = this.frameAt;
      this.clockReceivedAt = performance.now();
      const job = this.account.resume();
      this.replay = job;
      try { return await job; }
      finally { if (this.replay === job) this.replay = null; }
    }
    if (this.hiddenAt !== null || now <= this.frameAt) return null;
    return this.replayUntil(now);
  }

  get isBoss(): boolean {
    return this.world.boss !== null;
  }
}

export const FIELD = LAYOUT.FIELD;
