import { BALANCE as B } from '../config/balance';
import { isIndoors } from './journey';
import type { PackIndex } from './pack';
import type { JourneyLocation, Species, TimeOfDay, Weather } from './types';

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

/** 5.3.1 시간대·날씨를 적용한 서식지 전체 슬롯 가중치. */
export function effectiveSlots(
  px: PackIndex,
  h: JourneyLocation,
  env: Pick<Environment, 'time' | 'weather'>,
): WeightedSlot[] {
  const out: WeightedSlot[] = [];
  for (const s of h.slots) {
    const sp = px.species.get(s.speciesId);
    if (!sp) continue;
    out.push({
      speciesId: s.speciesId,
      level: s.level,
      weight: s.weight * timeFactor(sp, env.time) * weatherFactor(sp, env.weather, h),
    });
  }
  return out;
}

/** r ∈ [0, Σw) 정수로 누적합이 처음 r을 초과하는 슬롯. */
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
