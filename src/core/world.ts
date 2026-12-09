// 코어 공개 API(3장 2번). 씬·UI는 이 파일의 함수만 호출한다.
import { BALANCE as B } from '../config/balance';
import { allyTick, separate, wildTick } from './ai';
import { consolidateFamilies } from './families';
import { keepOutsideCenter } from './fieldMovement';
import { bossTick } from './boss';
import { advanceGym, trainerTick } from './gym';
import { removeUnit, resolveCapture } from './capture';
import { tickStatuses } from './combat';
import { restoreFieldSightings } from './discovery';
import { applyCommand } from './commands';
import { leagueId, restoreJourney } from './journey';
import { countOfflineEvents, emptyReport } from './offline';
import { cancelUnavailable, selectedMoves } from './moveset';
import { indexPack } from './pack';
import { createRng, seedFromMs } from './rng';
import { advanceResearch, refreshResearch } from './research';
import { spawnTick } from './spawn';
import { newAdventure, type AdventureStart } from './starters';
import { isExhausted, newSave, refreshAllyStats, resetField, type World } from './state';
import type { Command, CommandResult, GameEvent, OfflineReport, Pack, SaveData } from './types';

export type { World } from './state';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function createWorld(pack: Pack, initial: SaveData | AdventureStart | null, seed: number, nowMs: number, restoredSeed?: number): World {
  const px = indexPack(pack);
  const resuming = initial !== null && typeof initial === 'object' && 'version' in initial;
  const s = resuming ? clone(initial)
    : initial ? newAdventure(pack, initial, nowMs) : newSave(nowMs, pack.id, pack.journey.start);
  s.pack = pack.id;
  s.autoSkill = true; // 이전 저장의 자동 사용 설정을 이행한다.
  restoreJourney(px, s);
  for (const [id, owned] of Object.entries(s.owned)) {
    const sp = px.species.get(id);
    if (owned.allowedMoves && sp) owned.allowedMoves = owned.allowedMoves.filter((moveId) => sp.moves.includes(moveId));
  }
  const field = s.field;
  if (!field?.gym) consolidateFamilies(px, s);
  if (field) field.units = field.units.filter((u) => u.side !== 'ally' || s.party[u.slot!] === u.speciesId);
  delete s.field;
  const w: World = {
    px,
    save: s,
    rng: createRng(field?.rngState ?? restoredSeed ?? (resuming ? seedFromMs(s.lastSeen) : seed)),
    now: resuming ? s.lastSeen : nowMs,
    tickRemainderMs: field?.tickRemainderMs ?? 0,
    units: field?.units ?? [],
    nextUid: field?.nextUid ?? 1,
    spawnTimers: field?.spawnTimers ?? [],
    events: [],
    focus: field?.focus ?? null,
    boss: field?.boss ?? null,
    gym: field?.gym ?? null,
    completed: s.bosses.b3.caught && s.visitedLocations.includes(leagueId),
  };
  const trainer = w.units.find((u) => u.side === 'trainer');
  const expectedOpponent = w.gym && px.locations.get(s.locationId)?.gym?.opponents[w.gym.opponentIndex];
  const validGym = w.gym ? !!expectedOpponent && trainer?.speciesId === expectedOpponent.speciesId && !w.boss : !trainer;
  if (!field || !validGym || field.units.some((u) => !px.species.has(u.speciesId))) {
    if (field?.gym) consolidateFamilies(px, s);
    resetField(w);
  } else {
    for (const u of w.units) {
      if (keepOutsideCenter(u, isExhausted(u))) {
        u.prevX = u.x;
        u.prevY = u.y;
      }
      if (u.wanderTo) keepOutsideCenter(u.wanderTo);
      const sp = px.species.get(u.speciesId);
      if (u.side === 'ally' && sp) {
        // 이전 저장에는 마지막으로 시전한 기술을 알 수 없어 남아 있던 공용 대기만 한 번 이어받는다.
        if (!u.moveCooldowns && u.attackCooldownMs > 0) {
          const durationMs = Math.max(u.cooldownDurationMs ?? u.attackIntervalMs, u.attackCooldownMs);
          u.moveCooldowns = Object.fromEntries(sp.moves.map((id) => [id, { remainingMs: u.attackCooldownMs, durationMs }]));
        }
        u.attackCooldownMs = 0;
        delete u.cooldownDurationMs;
        const owned = s.owned[sp.id];
        if (owned && (u.level !== owned.level || u.itemId !== owned.itemId)) refreshAllyStats(w, u);
        cancelUnavailable(sp, u, selectedMoves(sp, owned));
      }
    }
    restoreFieldSightings(w);
  }
  refreshResearch(w);
  return w;
}

const capturing: World['units'] = [];

export function tick(w: World, dtMs: number, nowMs: number): void {
  const dt = dtMs;
  w.now = Math.max(w.now, nowMs);
  w.save.stats.playMs += dt;
  advanceResearch(w, dt);

  // 스폰 / 보스
  if (w.boss) bossTick(w, dt);
  else if (!w.gym) spawnTick(w, dt);

  // AI·전투
  for (const u of w.units) {
    u.prevX = u.x;
    u.prevY = u.y;
    tickStatuses(u, dt);
  }
  for (const u of w.units) {
    if (u.side === 'ally') allyTick(w, u, dt);
    else if (u.side === 'wild') wildTick(w, u, dt);
    else if (u.side === 'trainer') trainerTick(w, u, dt);
  }
  separate(w);
  if (w.gym) advanceGym(w, dt);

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
    ...(w.gym ? { gym: w.gym } : {}),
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
    if (i === B.RESEARCH_OFFLINE_CAP_MS / B.TICK_MS + 1) w.researchPaused = true;
    tick(w, B.TICK_MS, start + i * B.TICK_MS - remainder);
    if (w.events.length > 0) {
      countOfflineEvents(report, w.events, w.px);
      w.events.length = 0;
    }
  }
  if (w.researchPaused) {
    delete w.researchPaused;
    refreshResearch(w);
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
