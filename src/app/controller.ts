// 씬·UI와 코어 사이의 접점. 고정 틱 누적, 명령, 이벤트 분배, 백그라운드 복귀(3장 8번).
import { BALANCE as B } from '../config/balance';
import { LAYOUT } from '../config/layout';
import type { StarterId } from '../core/starters';
import type { Command, CommandResult, GameEvent, OfflineReport, Pack, SaveData } from '../core/types';
import { apply, applyOffline, createWorld, drainEvents, tick, toSave, type World } from '../core/world';

export type Listener = (events: GameEvent[]) => void;
type ReplayResult = { save: SaveData; report: OfflineReport };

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
  get catchingUp(): boolean {
    return this.replay !== null;
  }

  constructor(
    readonly pack: Pack,
    initial: SaveData | StarterId | null,
    readonly seed: number,
  ) {
    this.world = createWorld(pack, initial, seed, Date.now());
    this.frameAt = this.world.now;
  }

  async replaceWorld(initial: SaveData | StarterId, now = Date.now()): Promise<OfflineReport | null> {
    // 계정 변경이나 초기화가 이전 복귀 계산보다 우선한다.
    this.replay = null;
    this.world = createWorld(this.pack, initial, this.seed, now);
    this.frameAt = this.world.now;
    this.worldListeners.forEach((f) => f());
    return typeof initial === 'string' ? null : this.replayUntil(now);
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
    const now = Date.now();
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
    if (this.replay || this.hiddenAt !== null) return { ok: false, reason: 'busy' };
    const now = Date.now();
    this.advanceTo(now);
    const r = apply(this.world, c, now);
    this.flush();
    return r;
  }

  snapshot(now = Date.now()): SaveData {
    if (!this.replay && this.hiddenAt === null) this.advanceTo(now);
    return toSave(this.world, this.frameAt);
  }

  acknowledgeSave(seen: number): void {
    this.world.save.lastSeen = Math.max(this.world.save.lastSeen, seen);
    this.world.now = Math.max(this.world.now, seen);
    this.frameAt = Math.max(this.frameAt, seen);
  }

  /** 포획 중인 볼이 겹치면 시간 제한이 있는 포획 입력을 우선한다. */
  tapAt(lx: number, ly: number): { kind: 'ally' | 'focus' | 'capture'; ok: boolean; speciesId: string } | null {
    let best: World['units'][number] | null = null;
    let nearest = Infinity;
    for (const u of this.world.units) {
      if (u.side === 'boss' || u.state === 'fleeing') continue;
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
    if (best.side === 'ally') return { kind: 'ally', ok: true, speciesId: best.speciesId };
    if (best.state === 'capturing') {
      const r = this.command({ type: 'captureTap', wildId: best.uid });
      return { kind: 'capture', ok: r.ok, speciesId: best.speciesId };
    }
    const r = this.command({ type: 'focus', wildId: best.uid });
    return { kind: 'focus', ok: r.ok, speciesId: best.speciesId };
  }

  // ---------- 백그라운드(3장 8번) ----------
  hide(now = Date.now()): void {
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
    if (this.hiddenAt !== null || now <= this.frameAt) return null;
    return this.replayUntil(now);
  }

  get isBoss(): boolean {
    return this.world.boss !== null;
  }
}

export const FIELD = LAYOUT.FIELD;
