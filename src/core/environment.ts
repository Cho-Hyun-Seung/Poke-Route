import { BALANCE as B } from '../config/balance';
import { isIndoors } from './journey';
import type { PackIndex } from './pack';
import type { JourneyLocation, Rarity, Species, TimeOfDay, TypeName, Weather } from './types';

export interface Environment {
  n: number;
  time: TimeOfDay;
  weather: Weather;
  nextChangeAt: number;
}

export function environmentAt(worldStartedAt: number, atMs: number): Environment {
  const n = Math.max(0, Math.floor((atMs - worldStartedAt) / B.ENV_PERIOD_MS));
  return {
    n,
    time: B.TIME_CYCLE[n % B.TIME_CYCLE.length] as TimeOfDay,
    weather: B.WEATHER_CYCLE[n % B.WEATHER_CYCLE.length] as Weather,
    nextChangeAt: worldStartedAt + (n + 1) * B.ENV_PERIOD_MS,
  };
}

export function timeFactor(sp: Species, t: TimeOfDay): number {
  return sp.encounterFactors?.time?.[t] ?? B.ENCOUNTER_FACTOR_DEFAULT;
}
export function weatherFactor(sp: Species, w: Weather, h: JourneyLocation): number {
  if (isIndoors(h)) return B.ENCOUNTER_FACTOR_DEFAULT;
  return sp.encounterFactors?.weather?.[w] ?? B.ENCOUNTER_FACTOR_DEFAULT;
}

export interface WeightedSlot {
  speciesId: string;
  level: number;
  weight: number;
}

/** 일부 출현 슬롯에만 속해 미끼로 만날 확률이 달라지는 타입. */
export function lureTypesAt(px: PackIndex, location: JourneyLocation): TypeName[] {
  const slotCounts = new Map<TypeName, number>();
  for (const slot of location.slots) {
    const species = px.species.get(slot.speciesId)!;
    for (const type of new Set(species.types)) slotCounts.set(type, (slotCounts.get(type) ?? 0) + 1);
  }
  return [...slotCounts.keys()].filter((type) => slotCounts.get(type)! < location.slots.length);
}

/** 지역에 있는 등급끼리 기본 비율을 나누고, 같은 등급 안에서는 지역별 종·레벨 분포를 따른다. */
export function effectiveSlots(
  px: PackIndex,
  h: JourneyLocation,
  env: Pick<Environment, 'time' | 'weather'>,
  lureType?: TypeName,
  rareWeightMultiplier = 1,
): WeightedSlot[] {
  const tierTotals: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 0 };
  for (const slot of h.slots) {
    const { rarity } = px.species.get(slot.speciesId)!;
    tierTotals[rarity] += slot.weight;
  }
  return h.slots.map(({ speciesId, level, weight }) => {
    const sp = px.species.get(speciesId)!;
    const base = B.RARITY_SPAWN_WEIGHT[sp.rarity] * weight / tierTotals[sp.rarity];
    const time = timeFactor(sp, env.time) / B.ENCOUNTER_FACTOR_DEFAULT;
    const weather = weatherFactor(sp, env.weather, h) / B.ENCOUNTER_FACTOR_DEFAULT;
    const lure = lureType && sp.types.includes(lureType) ? B.LURE_WEIGHT_MULT : 1;
    const rarity = sp.rarity === 'rare' ? rareWeightMultiplier : 1;
    return { speciesId, level, weight: base * time * weather * lure * rarity };
  });
}

/** r ∈ [0, Σw)에서 누적합이 처음 r을 초과하는 슬롯. */
export function pickWeighted<T extends { weight: number }>(slots: readonly T[], r: number): T {
  let acc = 0;
  for (const s of slots) {
    acc += s.weight;
    if (acc > r) return s;
  }
  const last = slots[slots.length - 1];
  if (!last) throw new Error('empty slots');
  return last;
}
export function totalWeight(slots: readonly { weight: number }[]): number {
  let t = 0;
  for (const s of slots) t += s.weight;
  return t;
}
