import { z } from 'zod';
import { BALANCE } from '../config/balance';
import { applyExperience, xpToNextLevel } from './formulas';
import { heldTypeStamps, stampItemId } from './researchStamps';
import { MAX_ALLOWED_MOVES } from './moveset';
import { STARTER_IDS, TRAINER_NAME_MAX_LENGTH } from './starters';
import { newSave } from './state';
import { INCENSE_IDS, TYPE_NAMES, type SaveData } from './types';

const ownedFields = {
  researchFullAt: z.number().nonnegative().optional(), researchExcluded: z.boolean().optional(),
  formMoves: z.record(z.string(), z.array(z.string()).max(MAX_ALLOWED_MOVES)).optional(),
  shiny: z.boolean().optional(),
  level: z.number().int().min(1).max(BALANCE.MAX_LEVEL),
  itemId: z.string().nullable(),
  allowedMoves: z.array(z.string()).max(MAX_ALLOWED_MOVES).refine((ids) => new Set(ids).size === ids.length).optional(),
};
const owned = z.union([
  z.object({ ...ownedFields, xp: z.number().int().nonnegative() })
    .refine((o) => o.level === BALANCE.MAX_LEVEL ? o.xp === 0 : o.xp < xpToNextLevel(o.level)),
  z.object({ ...ownedFields, xp: z.undefined().optional(), stars: z.number().int().min(1).max(5), dupes: z.number().int().nonnegative() })
    .transform(({ dupes, level, itemId, allowedMoves }) => {
      const entry = { level, itemId, allowedMoves, xp: 0 };
      applyExperience(entry, dupes * BALANCE.CAPTURE_XP);
      return entry;
    }),
]);
const boss = z.object({ caught: z.boolean(), hpLeft: z.number().nullable(), nextTryAt: z.number() });
const number = z.number();
const uid = z.number().int().positive();
const ballKind = z.enum(['poke', 'great', 'ultra']);
const stock = z.number().int().nonnegative();
const researchType = z.enum(TYPE_NAMES);
const researchCount = z.number().int().nonnegative();
const researchTypeCounts = z.partialRecord(researchType, researchCount);
const researchMembers = z.array(z.string()).min(1).max(3).refine((ids) => new Set(ids).size === ids.length);
const researchTeam = {
  kind: z.enum(['regular', 'special']), targetType: researchType, members: researchMembers,
  locationId: z.string().optional(), xp: researchCount, baseOnly: researchMembers.optional(),
};
const research = z.object({
  stamps: researchCount.optional(), clockMs: z.number().nonnegative().optional(),
  allowStampExchange: z.boolean().default(false), stampsEarned: researchTypeCounts.optional(),
  auto: z.boolean().default(false), specialType: researchType.nullable().default(null),
  nextOfferAt: z.number().nonnegative(),
  offers: z.array(z.object({
    id: z.string(), targetType: researchType, count: z.number().int().min(1).max(3), levelGoal: researchCount,
  })).max(BALANCE.RESEARCH_MAX_OFFERS),
  active: z.union([z.object({ ...researchTeam, startedAt: z.number() }),
    z.object({ ...researchTeam, progress: researchCount.lt(20) })])
    .refine((run) => run.kind === 'regular' || (run.members.length === 1 && !!run.locationId)).nullable(),
  invitations: researchTypeCounts, typeStacks: researchTypeCounts,
  observations: z.array(z.object({
    member: z.string(), locationId: z.string(), targetType: researchType, count: researchCount.positive(), clueType: researchType.optional(),
  })),
  lastResult: z.object({ ...researchTeam, stampType: researchType.optional(), invitation: z.boolean(), clueType: researchType.optional() }).nullable(),
});
const unit = z.object({
  uid, side: z.enum(['ally', 'wild', 'boss', 'trainer']), speciesId: z.string(),
  x: number, y: number, prevX: number, prevY: number, level: number, hp: number, maxHp: number,
  atk: number, spAtk: number, attackIntervalMs: number, moveSpeed: number,
  state: z.enum(['wander', 'chase', 'attack', 'retreat', 'rest', 'idle', 'capturing', 'fleeing']),
  targetUid: uid.nullable(), attackCooldownMs: number,
  statuses: z.array(z.object({ kind: z.enum(['paralyze', 'confuse', 'slow', 'rooted']), remainingMs: number })),
  modifiers: z.array(z.object({
    stat: z.enum(['attack', 'defense', 'speed', 'accuracy']), multiplier: number.positive(), remainingMs: number,
  })).optional(),
  moveCooldowns: z.record(z.string(), z.object({ remainingMs: number.positive(), durationMs: number.positive() })).optional(),
  moveEnergy: z.record(z.string(), z.object({ pp: number.int().nonnegative(), timerMs: number.nonnegative() })).optional(),
  lastSkillId: z.string().optional(), burrowMoveId: z.string().optional(),
  slot: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  pp: number.optional(), ppTimerMs: number.optional(), cooldownDurationMs: number.positive().optional(),
  restMs: number.optional(), itemId: z.string().nullish(), burrowMs: number.optional(),
  shiny: z.boolean().optional(),
  rarity: z.enum(['common', 'uncommon', 'rare']).optional(), spawnStage: number.optional(),
  aggroUid: uid.nullish(), wanderTo: z.object({ x: number, y: number }).optional(),
  capture: z.object({ elapsedMs: number, tapBonus: z.boolean(), lastHitUid: uid.nullable(), baseChance: number, ball: ballKind.optional() }).optional(),
  timerMs: number.optional(), fadeMs: number.optional(), burrowTargetUid: uid.nullish(),
  bind: z.object({ moveId: z.string().optional(), dstUid: uid, left: number, nextMs: number }).nullish(),
  faceX: number.optional(), faceY: number.optional(), actSeq: number.optional(),
});
const field = z.object({
  gym: z.object({ opponentIndex: number.int().nonnegative(), remainingMs: number.positive() }).optional(),
  units: z.array(unit), nextUid: uid, spawnTimers: z.array(number),
  focus: z.object({ wildId: uid, remainingMs: number }).nullable(),
  boss: z.object({ bossId: z.enum(['b1', 'b2', 'b3']), uid, stage: number, remainingMs: number, attackMs: number }).nullable(),
  rngState: number.int().min(0).max(0xffffffff),
  tickRemainderMs: number.min(0).lt(BALANCE.TICK_MS),
});
const common = {
  trainerName: z.string().trim().min(1).max(TRAINER_NAME_MAX_LENGTH).optional(),
  starterId: z.enum(STARTER_IDS).optional(),
  pack: z.enum(['kanto', 'placeholder']),
  lastSeen: z.number().nonnegative(),
  stage: z.number().int().min(1).max(30),
  maxStage: z.number().int().min(1).max(30),
  repeatStage: z.boolean(),
  stageCaptures: z.number().int().min(0).max(10),
  coins: z.number().nonnegative(),
  ball: ballKind,
  ballStock: z.object({ great: stock, ultra: stock }).optional(),
  encounterBoosts: z.partialRecord(z.enum(INCENSE_IDS), z.number().nonnegative()).optional(),
  lure: z.object({ type: z.enum(TYPE_NAMES), remaining: z.number().int().positive().max(BALANCE.LURE_ENCOUNTERS) }).optional(),
  autoSkill: z.boolean(),
  party: z.tuple([z.string().nullable(), z.string().nullable(), z.string().nullable()]),
  owned: z.record(z.string(), owned),
  dex: z.array(z.string()),
  shinyDex: z.array(z.string()).optional(),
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
    gymBadges: z.array(z.string()).optional(),
    research: research.optional(),
    encounteredAt: z.record(z.string(), z.array(z.string())).default({}),
    itineraryIndex: z.number().int().nonnegative().default(0),
    field: field.optional() })
  .refine((s) => s.lastSeen >= s.worldStartedAt, 'lastSeen < worldStartedAt')
  .refine((s) => {
    const run = s.research?.active;
    return !run || run.members.every((id) => !!s.owned[id] && !s.party.includes(id));
  }, '잘못된 조사대')
  .transform((raw) => {
    // 종전 강화 비용(2,000 / 15,000)을 소모형 도입 당시의 수량으로 한 번만 환산한다.
    const ballStock = raw.ballStock ?? { great: raw.ball === 'poke' ? 0 : 40, ultra: raw.ball === 'ultra' ? 60 : 0 };
    if (!raw.ballStock && raw.field) {
      for (const unit of raw.field.units) {
        if (unit.capture) unit.capture.ball ??= raw.ball;
      }
    }
    const ball = raw.ball !== 'poke' && !ballStock[raw.ball] ? 'poke' : raw.ball;
    const s = { ...raw, ball, ballStock };
    if (!s.research) return s;
    const { stamps, ...board } = s.research;
    if (stamps) {
      const id = stampItemId('common');
      s.items[id] = (s.items[id] ?? 0) + stamps;
    }
    const clockMs = board.clockMs ?? s.stats.playMs;
    let active = board.active;
    if (active && 'progress' in active) {
      const { progress, ...run } = active;
      active = { ...run, startedAt: clockMs - BALANCE.RESEARCH_DURATION_MS * progress / 20 };
    }
    return { ...s, research: { ...board, active, clockMs, stampsEarned: board.stampsEarned ?? heldTypeStamps(s.items) } };
  });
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
