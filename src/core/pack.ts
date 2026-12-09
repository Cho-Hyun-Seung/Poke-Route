import { z } from 'zod';
import { BALANCE } from '../config/balance';
import { challengeSites, leagueId } from './journey';
import type { Habitat, Item, Journey, JourneyLocation, Move, Pack, Species, Zone } from './types';
import { TYPE_NAMES } from './types';

const typeName = z.enum(TYPE_NAMES);
const posInt = z.number().int().positive();
const timeFactors = z
  .object({ morning: posInt, day: posInt, evening: posInt, night: posInt })
  .partial()
  .strict();
const weatherFactors = z.object({ clear: posInt, cloudy: posInt, rain: posInt }).partial().strict();

export const speciesSchema = z
  .object({
    id: z.string().regex(/^k\d{3}$/),
    dexNo: posInt,
    name: z.string().min(1),
    types: z.union([z.tuple([typeName]), z.tuple([typeName, typeName])]),
    rarity: z.enum(['common', 'uncommon', 'rare']),
    base: z.object({ hp: posInt, atk: posInt, def: posInt, spAtk: posInt, spDef: posInt, spd: posInt }).strict(),
    catchRate: z.number().int().min(1).max(255),
    encounterFactors: z.object({ time: timeFactors.optional(), weather: weatherFactors.optional() }).strict().optional(),
    learnLevels: z.tuple([posInt, posInt]).rest(posInt),
    moves: z.tuple([z.string(), z.string()]).rest(z.string()),
    stoneEvolutions: z.array(z.object({ itemId: z.string(), to: z.string() }).strict()).nonempty().optional(),
    evolution: z.object({ to: z.string(), level: posInt }).strict().optional(),
  })
  .strict()
  .refine((s) => s.learnLevels.length === s.moves.length, '기술별 습득 레벨 누락')
  .refine((s) => new Set(s.moves).size === s.moves.length, '종별 기술 중복');

export const moveSchema = z
  .object({
    id: z.string(),
    name: z.string().min(1),
    type: typeName,
    kind: z.enum(['attack', 'area', 'status', 'heal', 'drain', 'burrow', 'bind', 'buff', 'debuff']),
    source: z.object({
      power: z.union([z.number().int().nonnegative(), z.literal('weight')]),
      accuracy: z.number().int().min(1).max(100).nullable(),
      pp: posInt,
    }),
    power: z.number().nonnegative(),
    cooldownMs: posInt,
    range: z.number().positive().optional(),
    radius: z.number().positive().optional(),
    maxPp: z.number().int().nonnegative(),
    ppRegenSec: z.number().nonnegative(),
    status: z
      .object({ kind: z.enum(['paralyze', 'confuse', 'slow', 'rooted']), durationSec: z.number().positive() })
      .optional(),
    modifier: z.object({
      stat: z.enum(['attack', 'defense', 'speed', 'accuracy']),
      multiplier: z.number().positive(), durationSec: z.number().positive(),
    }).strict().optional(),
    healPct: z.number().positive().optional(),
    rainHealMult: z.number().positive().optional(),
    drainPct: z.number().positive().optional(),
    ticks: posInt.optional(),
    noEffectOn: z.array(typeName).optional(),
  })
  .strict()
  .refine((m) => (m.kind === 'heal' || m.kind === 'buff') === (m.range === undefined), '기술 사거리 오류')
  .refine((m) => {
    if (m.kind === 'buff') return m.modifier && m.modifier.multiplier > 1;
    if (m.kind === 'debuff') return m.modifier && m.modifier.multiplier < 1 && m.radius === m.range;
    return !m.modifier;
  }, '능력 변화 또는 효과 반경 오류');

const encounterSlot = z.object({ speciesId: z.string(), level: posInt, weight: posInt }).strict();
const journeySchema = z.object({
  start: z.string(),
  locations: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    unlockStage: posInt.max(30),
    kind: z.enum(['town', 'route', 'forest', 'cave', 'landmark', 'sea']),
    slots: z.array(encounterSlot),
    giftEncounters: z.object({ requires: z.string(), slots: z.array(encounterSlot).min(1) }).strict().optional(),
    gym: z.object({
      opponents: z.array(z.object({ speciesId: z.string(), level: posInt.max(BALANCE.MAX_LEVEL) }).strict()).min(1),
      badge: z.object({ spriteId: posInt }).strict(),
    }).strict().optional(),
    gift: z.object({ speciesId: z.string(), level: posInt.max(BALANCE.MAX_LEVEL) }).strict().optional(),
  }).strict()).min(1),
  connections: z.array(z.object({
    from: z.string(), to: z.string(),
  }).strict()),
  itinerary: z.array(z.string()).min(2),
}).strict();

const habitatSchema = z
  .object({
    id: z.enum([
      'route1',
      'viridian_forest',
      'mt_moon_1f',
      'mt_moon_b1f',
      'mt_moon_b2f',
      'digletts_cave_b1f',
      'rock_tunnel_1f',
      'rock_tunnel_b1f',
    ]),
    name: z.string().min(1),
    exposure: z.enum(['outdoor', 'cave']),
    stages: z.tuple([posInt, posInt]),
    slots: z.array(encounterSlot).min(1),
  })
  .strict();

export const zoneSchema = z
  .object({
    id: z.enum(['zone1', 'zone2', 'zone3']),
    name: z.string().min(1),
    stages: z.tuple([posInt, posInt]),
    bossId: z.enum(['b1', 'b2', 'b3']),
    bossSpeciesId: z.string(),
    bossLevel: posInt,
    bossItemId: z.string(),
    areas: z.array(habitatSchema).min(1),
  })
  .strict();

const itemEffect = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('evolutionStone') }),
  z.object({ kind: z.literal('hpRegen'), pctPerSec: z.number().positive() }),
  z.object({ kind: z.literal('ppRegen'), mult: z.number().positive() }),
  z.object({ kind: z.literal('recatch') }),
  z.object({ kind: z.literal('basicDamage'), mult: z.number().positive() }),
  z.object({ kind: z.literal('speed'), mult: z.number().positive() }),
  z.object({ kind: z.literal('coinOnCatch'), mult: z.number().positive() }),
]);
export const itemSchema = z.object({ id: z.string(), name: z.string(), desc: z.string(), effect: itemEffect }).strict();

function indexExits(journey: Journey) {
  const exits = new Map<string, string[]>(journey.locations.map((l) => [l.id, []]));
  for (const { from, to } of journey.connections) {
    exits.get(from)?.push(to);
    exits.get(to)?.push(from);
  }
  return exits;
}

export function evolutionTargets(s: Species): string[] {
  const targets = (s.stoneEvolutions ?? []).map((rule) => rule.to);
  if (s.evolution) targets.push(s.evolution.to);
  return targets;
}

export const packSchema = z
  .object({
    id: z.enum(['kanto', 'placeholder']),
    species: z.array(speciesSchema),
    moves: z.array(moveSchema),
    zones: z.array(zoneSchema),
    journey: journeySchema,
    items: z.array(itemSchema),
  })
  .superRefine((p, ctx) => {
    const sp = new Set(p.species.map((s) => s.id));
    const mv = new Set(p.moves.map((m) => m.id));
    const it = new Set(p.items.map((i) => i.id));
    const stones = new Set(p.items.filter((item) => item.effect.kind === 'evolutionStone').map((item) => item.id));
    const paths = new Map(p.species.map((s) => [s.id, evolutionTargets(s)]));
    const visiting = new Set<string>();
    const checked = new Set<string>();
    const visit = (id: string): void => {
      if (checked.has(id)) return;
      if (visiting.has(id)) {
        ctx.addIssue({ code: 'custom', message: `${id}: 진화 순환` });
        return;
      }
      visiting.add(id);
      for (const to of paths.get(id) ?? []) {
        if (!sp.has(to)) ctx.addIssue({ code: 'custom', message: `${id}: 없는 진화 대상 ${to}` });
        else visit(to);
      }
      visiting.delete(id);
      checked.add(id);
    };
    for (const s of p.species) {
      visit(s.id);
      const itemIds = (s.stoneEvolutions ?? []).map((rule) => rule.itemId);
      if (new Set(itemIds).size !== itemIds.length || itemIds.some((id) => !stones.has(id))) {
        ctx.addIssue({ code: 'custom', message: `${s.id}: 진화의 돌 설정 오류` });
      }
    }
    for (const s of p.species)
      for (const m of s.moves) if (!mv.has(m)) ctx.addIssue({ code: 'custom', message: `${s.id}: 없는 기술 ${m}` });
    for (const z2 of p.zones) {
      if (!sp.has(z2.bossSpeciesId)) ctx.addIssue({ code: 'custom', message: `${z2.id}: 없는 보스 종` });
      if (!it.has(z2.bossItemId)) ctx.addIssue({ code: 'custom', message: `${z2.id}: 없는 보상 물건` });
      for (const a of z2.areas) {
        const seen = new Set<string>();
        for (const s of a.slots) {
          if (!sp.has(s.speciesId)) ctx.addIssue({ code: 'custom', message: `${a.id}: 없는 종 ${s.speciesId}` });
          const k = `${s.speciesId}@${s.level}`;
          if (seen.has(k)) ctx.addIssue({ code: 'custom', message: `${a.id}: 중복 슬롯 ${k}` });
          seen.add(k);
        }
      }
    }
    const { start, locations, connections, itinerary } = p.journey;
    const ids = new Set(locations.map((l) => l.id));
    const issue = (message: string) => ctx.addIssue({ code: 'custom', path: ['journey'], message });
    if (ids.size !== locations.length || !ids.has(start) || itinerary[0] !== start) issue('지역 ID 또는 출발지 오류');
    if (itinerary.at(-1) !== leagueId || Object.values(challengeSites).some((id) => !ids.has(id))) {
      issue('리그 종착지 또는 보스 도전 장소 오류');
    }
    for (const l of locations) {
      if (l.gym?.opponents.some((o) => !sp.has(o.speciesId))) issue(`${l.id}: 없는 체육관 상대`);
      if (l.gift && !sp.has(l.gift.speciesId)) issue(`${l.id}: 없는 선물 종 ${l.gift.speciesId}`);
      if (l.giftEncounters && !locations.some((source) => source.gift?.speciesId === l.giftEncounters!.requires)) issue(`${l.id}: 없는 선물 조건`);
      const slots = new Set<string>();
      for (const s of [...l.slots, ...(l.giftEncounters?.slots ?? [])]) {
        const key = `${s.speciesId}@${s.level}`;
        if (!sp.has(s.speciesId) || slots.has(key)) issue(`${l.id}: 잘못된 슬롯 ${key}`);
        slots.add(key);
      }
    }
    const exits = indexExits(p.journey);
    for (const {from, to} of connections) {
      if (!ids.has(from) || !ids.has(to)) issue(`${from}–${to}: 없는 지역`);
    }
    for (const [id, edges] of exits) {
      const destinations = new Set(edges);
      if (destinations.has(id) || destinations.size !== edges.length) issue(`${id}: 중복 경로`);
    }
    const huntStages = new Set(locations.filter((place) => place.slots.length).map((place) => place.unlockStage));
    if (locations.find((place) => place.id === start)?.unlockStage !== 1 || locations.some((place) => !huntStages.has(place.unlockStage))) {
      issue('각 개방 단계에는 포획으로 진행할 사냥터가 필요함');
    }
    for (let i = 1; i < itinerary.length; i++) {
      const from = itinerary[i - 1]!;
      const to = itinerary[i]!;
      if (!exits.get(from)?.includes(to)) issue(`${from}–${to}: 여정 순서 오류`);
    }
    const covered: number[] = [];
    for (const z2 of p.zones) for (const a of z2.areas) for (let s = a.stages[0]; s <= a.stages[1]; s++) covered.push(s);
    covered.sort((a, b) => a - b);
    if (covered.length !== 30 || covered.some((s, i) => s !== i + 1))
      ctx.addIssue({ code: 'custom', message: '1~30단계를 중복이나 누락 없이 덮어야 함' });
  });

export function parsePack(raw: unknown): Pack {
  return packSchema.parse(raw) as Pack;
}

/** 조회 인덱스 */
export interface PackIndex {
  pack: Pack;
  species: Map<string, Species>;
  family: Map<string, string[]>;
  moves: Map<string, Move>;
  items: Map<string, Item>;
  zones: Zone[];
  habitats: Habitat[];
  locations: Map<string, JourneyLocation>;
  exits: Map<string, string[]>;
  stageHunts: JourneyLocation[];
}

export function indexPack(pack: Pack): PackIndex {
  const hunts = new Map<number, JourneyLocation>();
  for (const place of pack.journey.locations) {
    if (place.slots.length && !hunts.has(place.unlockStage)) hunts.set(place.unlockStage, place);
  }
  const species = new Map(pack.species.map((s) => [s.id, s]));
  const evolved = new Set(pack.species.flatMap(evolutionTargets));
  const family = new Map<string, string[]>();
  for (const root of pack.species.filter((s) => !evolved.has(s.id))) {
    const members = [root.id];
    for (const id of members) {
      family.set(id, members);
      members.push(...evolutionTargets(species.get(id)!));
    }
  }
  return {
    family,
    pack,
    exits: indexExits(pack.journey),
    stageHunts: [...hunts.values()].sort((a, b) => b.unlockStage - a.unlockStage),
    locations: new Map(pack.journey.locations.map((l) => [l.id, l])),
    species,
    moves: new Map(pack.moves.map((m) => [m.id, m])),
    items: new Map(pack.items.map((i) => [i.id, i])),
    zones: pack.zones,
    habitats: pack.zones.flatMap((z2) => z2.areas),
  };
}

export function getSpecies(px: PackIndex, id: string): Species {
  const s = px.species.get(id);
  if (!s) throw new Error(`unknown species ${id}`);
  return s;
}
export function getMove(px: PackIndex, id: string): Move {
  const m = px.moves.get(id);
  if (!m) throw new Error(`unknown move ${id}`);
  return m;
}
