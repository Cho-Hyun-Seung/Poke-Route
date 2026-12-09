import { BALANCE as B } from '../config/balance';
import { LAYOUT } from '../config/layout';
import { CENTER_EXIT } from './fieldMovement';
import {
  allyMaxHp,
  allyMoveSpeed,
  allyOffense,
  attackIntervalMs,
  researchStatMultiplier,
  wildMaxHp,
  wildOffense,
} from './formulas';
import { getMove, getSpecies, type PackIndex } from './pack';
import type { Rng } from './rng';
import type { BossRun, GymRun, GameEvent, ItemEffect, SaveData, Unit } from './types';

export interface World {
  researchPaused?: boolean;
  px: PackIndex;
  save: SaveData;
  rng: Rng;
  /** 처리한 기준 시각(epoch ms). 입력 시각과의 최대값으로만 전진한다. */
  now: number;
  tickRemainderMs: number;
  units: Unit[];
  nextUid: number;
  spawnTimers: number[];
  events: GameEvent[];
  focus: { wildId: number; remainingMs: number } | null;
  boss: BossRun | null;
  gym: GymRun | null;
  completed: boolean;
}

export function newSave(nowMs: number, packId: SaveData['pack'], start = 'pallet_town'): SaveData {
  return {
    version: 2,
    pack: packId,
    worldStartedAt: nowMs,
    lastSeen: nowMs,
    locationId: start,
    visitedLocations: [start],
    gymBadges: [],
    encounteredAt: {},
    itineraryIndex: 0,
    stage: 1,
    maxStage: 1,
    repeatStage: false,
    stageCaptures: 0,
    coins: 0,
    ball: 'poke',
    ballStock: { great: 0, ultra: 0 },
    autoSkill: true,
    party: [null, null, null],
    owned: {},
    dex: [],
    items: {},
    pity: {},
    bosses: {
      b1: { caught: false, hpLeft: null, nextTryAt: 0 },
      b2: { caught: false, hpLeft: null, nextTryAt: 0 },
      b3: { caught: false, hpLeft: null, nextTryAt: 0 },
    },
    stats: { captures: 0, fled: 0, playMs: 0, boss1AtPlayMs: null },
  };
}

export function itemEffect(w: World, itemId: string | null | undefined): ItemEffect | null {
  if (!itemId) return null;
  return w.px.items.get(itemId)?.effect ?? null;
}
export function speedMultOf(w: World, itemId: string | null | undefined): number {
  const e = itemEffect(w, itemId);
  return e?.kind === 'speed' ? e.mult : 1;
}

function baseUnit(uid: number, side: Unit['side'], speciesId: string, x: number, y: number): Unit {
  return {
    uid,
    side,
    speciesId,
    x,
    y,
    prevX: x,
    prevY: y,
    level: 1,
    hp: 1,
    maxHp: 1,
    atk: 0,
    spAtk: 0,
    attackIntervalMs: 1500,
    moveSpeed: 0,
    state: 'idle',
    targetUid: null,
    attackCooldownMs: 0,
    statuses: [],
    timerMs: 0,
    faceX: 1,
    faceY: 0,
    actSeq: 0,
  };
}

/** 아군 능력치를 보유 정보로 다시 계산(hp 비율 유지는 호출자가). */
export function applyAllyStats(w: World, u: Unit): void {
  const sp = getSpecies(w.px, u.speciesId);
  const o = w.save.owned[u.speciesId];
  const L = o?.level ?? 1;
  const multiplier = researchStatMultiplier(w.save, sp);
  const sm = speedMultOf(w, o?.itemId) * multiplier;
  u.level = L;
  u.maxHp = allyMaxHp(L, sp, multiplier);
  u.atk = allyOffense(L, sp.base.atk) * multiplier;
  u.spAtk = allyOffense(L, sp.base.spAtk) * multiplier;
  u.attackIntervalMs = attackIntervalMs(sp, sm);
  u.moveSpeed = allyMoveSpeed(sp, sm);
  u.itemId = o?.itemId ?? null;
}

export function refreshAllyStats(w: World, u: Unit): void {
  const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
  applyAllyStats(w, u);
  u.hp = Math.round(u.maxHp * ratio);
}

export function makeAlly(w: World, slot: 0 | 1 | 2, speciesId: string, atIdle = false): Unit {
  const pos = atIdle ? LAYOUT.ALLY_IDLE[slot] : CENTER_EXIT;
  const u = baseUnit(w.nextUid++, 'ally', speciesId, pos.x, pos.y);
  u.slot = slot;
  applyAllyStats(w, u);
  u.hp = u.maxHp;
  const sp = getSpecies(w.px, speciesId);
  const skill = getMove(w.px, sp.moves[1]);
  u.pp = skill.maxPp;
  u.ppTimerMs = 0;
  u.restMs = 0;
  u.burrowMs = 0;
  u.burrowTargetUid = null;
  u.bind = null;
  return u;
}

export function makeWild(w: World, speciesId: string, level: number, stage: number, x: number, y: number): Unit {
  const sp = getSpecies(w.px, speciesId);
  const u = baseUnit(w.nextUid++, 'wild', speciesId, x, y);
  u.level = level;
  u.maxHp = wildMaxHp(stage, level, sp);
  u.hp = u.maxHp;
  u.atk = wildOffense(stage, level, sp.base.atk);
  u.spAtk = wildOffense(stage, level, sp.base.spAtk);
  u.attackIntervalMs = attackIntervalMs(sp);
  u.moveSpeed = B.WILD_WANDER_SPEED;
  u.state = 'wander';
  u.rarity = sp.rarity;
  u.spawnStage = stage;
  u.aggroUid = null;
  u.timerMs = 0;
  u.bind = null;
  return u;
}

export function makeTrainerPokemon(w: World, speciesId: string, level: number): Unit {
  const sp = getSpecies(w.px, speciesId);
  const { x, y } = LAYOUT.BOSS_SPAWN;
  const u = baseUnit(w.nextUid++, 'trainer', speciesId, x, y);
  u.level = level;
  u.maxHp = u.hp = allyMaxHp(level, sp);
  u.atk = allyOffense(level, sp.base.atk);
  u.spAtk = allyOffense(level, sp.base.spAtk);
  u.attackIntervalMs = attackIntervalMs(sp);
  return u;
}

export function makeBossUnit(w: World, speciesId: string, level: number, maxHp: number, hp: number): Unit {
  const u = baseUnit(w.nextUid++, 'boss', speciesId, LAYOUT.BOSS_SPAWN.x, LAYOUT.BOSS_SPAWN.y);
  const sp = getSpecies(w.px, speciesId);
  u.level = level;
  u.maxHp = maxHp;
  u.hp = hp;
  u.attackIntervalMs = B.BOSS_ATTACK_MS;
  u.moveSpeed = B.BOSS_SPEED;
  u.state = 'chase';
  u.rarity = sp.rarity;
  u.faceX = 0;
  u.faceY = 1;
  return u;
}

/** 파티 아군을 대기 지점에 가득 찬 HP로 배치하고 야생·스폰을 비운다. */
export function resetField(w: World): void {
  w.units.length = 0;
  w.spawnTimers.length = 0;
  w.focus = null;
  w.boss = null;
  w.gym = null;
  w.save.party.forEach((id, i) => {
    if (id) w.units.push(makeAlly(w, i as 0 | 1 | 2, id, true));
  });
}

export function findUnit(w: World, uid: number | null | undefined): Unit | undefined {
  if (uid == null) return undefined;
  for (const u of w.units) if (u.uid === uid) return u;
  return undefined;
}

export function isExhausted(u: Unit): boolean {
  return u.state === 'retreat' || u.state === 'rest';
}
export function hasStatus(u: Unit, k: Unit['statuses'][number]['kind']): boolean {
  for (const s of u.statuses) if (s.kind === k) return true;
  return false;
}
/** 표적·피격 가능 여부 */
export function isTargetable(u: Unit): boolean {
  if (u.side === 'ally') return !isExhausted(u) && !(u.burrowMs && u.burrowMs > 0);
  if (u.side === 'wild') return u.state !== 'capturing' && u.state !== 'fleeing';
  return u.hp > 0;
}
