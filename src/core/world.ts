// 코어 공개 API(3장 2번). 씬·UI는 이 파일의 함수만 호출한다.
import { BALANCE as B } from '../config/balance';
import { allyTick, separate, wildTick } from './ai';
import { bossTick } from './boss';
import { removeUnit, resolveCapture } from './capture';
import { tickStatuses } from './combat';
import { restoreFieldSightings } from './discovery';
import { applyCommand } from './commands';
import { leagueId, restoreJourney } from './journey';
import { countOfflineEvents, emptyReport } from './offline';
import { cancelUnavailable, selectedMoves } from './moveset';
import { indexPack } from './pack';
import { createRng, seedFromMs } from './rng';
import { spawnTick } from './spawn';
import { newAdventure, type StarterId } from './starters';
import { newSave, resetField, type World } from './state';
import type { Command, CommandResult, GameEvent, OfflineReport, Pack, SaveData } from './types';

export type { World } from './state';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createWorld(pack: Pack, initial: SaveData | StarterId | null, seed: number, nowMs: number): World {
  const px = indexPack(pack);
  const save = typeof initial === 'object' ? initial : null;
  const s = typeof initial === 'string' ? newAdventure(pack, initial, nowMs)
    : save ? clone(save) : newSave(nowMs, pack.id, pack.journey.start);
  s.pack = pack.id;
  restoreJourney(px, s);
  for (const [id, owned] of Object.entries(s.owned)) {
    const sp = px.species.get(id);
    if (owned.allowedMoves && sp) owned.allowedMoves = owned.allowedMoves.filter((moveId) => sp.moves.includes(moveId));
  }
  const field = s.field;
  delete s.field;
  const w: World = {
    px,
    save: s,
    rng: createRng(field?.rngState ?? (save ? seedFromMs(s.lastSeen) : seed)),
    now: save ? s.lastSeen : nowMs,
    tickRemainderMs: field?.tickRemainderMs ?? 0,
    units: field?.units ?? [],
    nextUid: field?.nextUid ?? 1,
    spawnTimers: field?.spawnTimers ?? [],
    events: [],
    focus: field?.focus ?? null,
    boss: field?.boss ?? null,
    completed: s.bosses.b3.caught && s.visitedLocations.includes(leagueId),
  };
  if (!field || field.units.some((u) => !px.species.has(u.speciesId))) resetField(w);
  else {
    for (const u of w.units) {
      const sp = px.species.get(u.speciesId);
      if (u.side === 'ally' && sp) cancelUnavailable(sp, u, selectedMoves(sp, s.owned[sp.id]));
    }
    restoreFieldSightings(w);
  }
  return w;
}

const capturing: World['units'] = [];

export function tick(w: World, dtMs: number, nowMs: number): void {
  const dt = dtMs;
  w.now = Math.max(w.now, nowMs);
  w.save.stats.playMs += dt;

  // 스폰 / 보스
  if (w.boss) bossTick(w, dt);
  else spawnTick(w, dt);

  // AI·전투
  for (const u of w.units) {
    u.prevX = u.x;
    u.prevY = u.y;
    tickStatuses(u, dt);
  }
  for (const u of w.units) {
    if (u.side === 'ally') allyTick(w, u, dt);
    else if (u.side === 'wild') wildTick(w, u, dt);
  }
  separate(w);

  // 포획 판정·도망 정리
  capturing.length = 0;
  for (const u of w.units) if (u.side === 'wild' && (u.state === 'capturing' || u.state === 'fleeing')) capturing.push(u);
  for (const u of capturing) {
    if (!w.units.includes(u)) continue;
    if (u.state === 'capturing' && u.capture) {
      u.capture.elapsedMs += dt;
      if (u.capture.elapsedMs >= B.CAPTURE_ANIM_MS) resolveCapture(w, u);
    } else if (u.state === 'fleeing') {
      u.fadeMs = (u.fadeMs ?? 0) - dt;
      if (u.fadeMs <= 0) removeUnit(w, u);
    }
  }

  if (w.focus) {
    w.focus.remainingMs -= dt;
    if (w.focus.remainingMs <= 0) w.focus = null;
  }
}

export function apply(w: World, command: Command, nowMs: number): CommandResult {
  w.now = Math.max(w.now, nowMs);
  return applyCommand(w, command);
}

export function drainEvents(w: World): GameEvent[] {
  if (w.events.length === 0) return EMPTY;
  const out = w.events;
  w.events = [];
  return out;
}
const EMPTY: GameEvent[] = [];

/** 전투·난수·다음 틱까지의 경과분을 같은 시각의 진행도와 함께 복사한다. */
export function toSave(w: World, nowMs: number): SaveData {
  const s = clone(w.save);
  const ref = Math.max(w.now, nowMs);
  s.lastSeen = Math.max(s.lastSeen, ref);
  s.field = clone({
    units: w.units, nextUid: w.nextUid, spawnTimers: w.spawnTimers,
    focus: w.focus, boss: w.boss, rngState: w.rng.state, tickRemainderMs: w.tickRemainderMs,
  });
  return s;
}

/** 처음 24시간 동안 입력 없는 필드를 동일한 고정 틱과 난수 상태로 진행한다. */
export function applyOffline(w: World, returnNowMs: number): OfflineReport {
  const start = Math.max(w.now, w.save.lastSeen);
  const end = Math.max(start, returnNowMs);
  const awayMs = end - start;
  const elapsedMs = Math.min(awayMs, B.OFFLINE_CAP_MS);
  const report = emptyReport(w.save, elapsedMs, awayMs > B.OFFLINE_CAP_MS, awayMs);
  const coinsBefore = w.save.coins;
  const dexBefore = w.save.dex.length;
  const remainder = w.tickRemainderMs;
  const count = Math.floor((elapsedMs + remainder) / B.TICK_MS);
  w.events.length = 0;
  for (let i = 1; i <= count; i++) {
    tick(w, B.TICK_MS, start + i * B.TICK_MS - remainder);
    if (w.events.length > 0) {
      countOfflineEvents(report, w.events, w.px);
      w.events.length = 0;
    }
  }
  w.tickRemainderMs = elapsedMs + remainder - count * B.TICK_MS;
  report.coins = w.save.coins - coinsBefore;
  report.newSpecies = w.save.dex.slice(dexBefore);
  report.stageTo = w.save.stage;
  w.save.lastSeen = end;
  w.now = end;
  return report;
}

export { applyCommand };
