import { z } from 'zod';
import { BALANCE } from '../config/balance';
import { MAX_ALLOWED_MOVES } from './moveset';
import { STARTER_IDS } from './starters';
import { newSave } from './state';
import type { SaveData } from './types';

const owned = z.object({
  level: z.number().int().min(1),
  stars: z.number().int().min(1).max(5),
  dupes: z.number().int().min(0),
  itemId: z.string().nullable(),
  allowedMoves: z.array(z.string()).max(MAX_ALLOWED_MOVES).refine((ids) => new Set(ids).size === ids.length).optional(),
});
const boss = z.object({ caught: z.boolean(), hpLeft: z.number().nullable(), nextTryAt: z.number() });
const number = z.number();
const uid = z.number().int().positive();
const unit = z.object({
  uid, side: z.enum(['ally', 'wild', 'boss']), speciesId: z.string(),
  x: number, y: number, prevX: number, prevY: number, level: number, hp: number, maxHp: number,
  atk: number, spAtk: number, attackIntervalMs: number, moveSpeed: number,
  state: z.enum(['wander', 'chase', 'attack', 'retreat', 'rest', 'idle', 'capturing', 'fleeing']),
  targetUid: uid.nullable(), attackCooldownMs: number,
  statuses: z.array(z.object({ kind: z.enum(['paralyze', 'confuse', 'slow', 'rooted']), remainingMs: number })),
  modifiers: z.array(z.object({
    stat: z.enum(['attack', 'defense', 'speed', 'accuracy']), multiplier: number.positive(), remainingMs: number,
  })).optional(),
  moveEnergy: z.record(z.string(), z.object({ pp: number.int().nonnegative(), timerMs: number.nonnegative() })).optional(),
  queuedMoveId: z.string().optional(), lastSkillId: z.string().optional(), burrowMoveId: z.string().optional(),
  slot: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  pp: number.optional(), ppTimerMs: number.optional(), queuedSkill: z.boolean().optional(),
  restMs: number.optional(), itemId: z.string().nullish(), burrowMs: number.optional(),
  rarity: z.enum(['common', 'uncommon', 'rare']).optional(), spawnStage: number.optional(),
  aggroUid: uid.nullish(), wanderTo: z.object({ x: number, y: number }).optional(),
  capture: z.object({ elapsedMs: number, tapBonus: z.boolean(), lastHitUid: uid.nullable(), baseChance: number }).optional(),
  timerMs: number.optional(), fadeMs: number.optional(), burrowTargetUid: uid.nullish(),
  bind: z.object({ moveId: z.string().optional(), dstUid: uid, left: number, nextMs: number }).nullish(),
  faceX: number.optional(), faceY: number.optional(), actSeq: number.optional(),
});
const field = z.object({
  units: z.array(unit), nextUid: uid, spawnTimers: z.array(number),
  focus: z.object({ wildId: uid, remainingMs: number }).nullable(),
  boss: z.object({ bossId: z.enum(['b1', 'b2', 'b3']), uid, stage: number, remainingMs: number, attackMs: number }).nullable(),
  rngState: number.int().min(0).max(0xffffffff),
  tickRemainderMs: number.min(0).lt(BALANCE.TICK_MS),
});
const common = {
  starterId: z.enum(STARTER_IDS).optional(),
  pack: z.enum(['kanto', 'placeholder']),
  lastSeen: z.number().nonnegative(),
  stage: z.number().int().min(1).max(30),
  maxStage: z.number().int().min(1).max(30),
  repeatStage: z.boolean(),
  stageCaptures: z.number().int().min(0).max(10),
  coins: z.number().nonnegative(),
  ball: z.enum(['poke', 'great', 'ultra']),
  autoSkill: z.boolean(),
  party: z.tuple([z.string().nullable(), z.string().nullable(), z.string().nullable()]),
  owned: z.record(z.string(), owned),
  dex: z.array(z.string()),
  items: z.record(z.string(), z.number().int().min(0)),
  pity: z.record(z.string(), z.number().min(0)),
  bosses: z.object({ b1: boss, b2: boss, b3: boss }),
  stats: z.object({
    captures: z.number().int().min(0),
    fled: z.number().int().min(0),
    playMs: z.number().min(0),
    boss1AtPlayMs: z.number().nullable(),
  }),
};
export const saveV2Schema = z
  .object({ version: z.literal(2), worldStartedAt: z.number().nonnegative(), ...common,
    // 지역 선택 기능 이전 저장은 팩의 단계별 서식지에서 이어 간다.
    locationId: z.string().default(''),
    visitedLocations: z.array(z.string()).default([]),
    encounteredAt: z.record(z.string(), z.array(z.string())).default({}),
    itineraryIndex: z.number().int().nonnegative().default(0),
    field: field.optional() })
  .refine((s) => s.lastSeen >= s.worldStartedAt, 'lastSeen < worldStartedAt');
const saveV1Schema = z.object({ version: z.literal(1), ...common });

/** 검증·이관. 실패하면 null. */
export function parseSave(raw: unknown): SaveData | null {
  const v2 = saveV2Schema.safeParse(raw);
  if (v2.success) return v2.data as SaveData;
  const v1 = saveV1Schema.safeParse(raw);
  if (v1.success) {
    const migrated = { ...v1.data, version: 2 as const, worldStartedAt: v1.data.lastSeen };
    const again = saveV2Schema.safeParse(migrated);
    return again.success ? (again.data as SaveData) : null;
  }
  return null;
}

export function parseSaveJson(text: string | null): SaveData | null {
  if (!text) return null;
  try {
    return parseSave(JSON.parse(text));
  } catch {
    return null;
  }
}

/** 본 값 → 백업 → 새 게임 순서(9.1). */
export function loadOrNew(
  main: string | null,
  backup: string | null,
  nowMs: number,
  packId: SaveData['pack'],
): { save: SaveData; source: 'main' | 'backup' | 'new'; corrupt: boolean } {
  const a = parseSaveJson(main);
  if (a) return { save: a, source: 'main', corrupt: false };
  const b = parseSaveJson(backup);
  if (b) return { save: b, source: 'backup', corrupt: main !== null };
  return { save: newSave(nowMs, packId), source: 'new', corrupt: main !== null || backup !== null };
}
