import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { effectiveSlots, pickWeighted, totalWeight } from '../src/core/environment';
import { spawnOne } from '../src/core/spawn';
import type { TimeOfDay, Weather } from '../src/core/types';
import { px, stubRng, world } from './helpers';

function distribution(id: string, time: TimeOfDay = 'day', weather: Weather = 'clear') {
  return effectiveSlots(px, px.locations.get(id)!, { time, weather });
}

describe('야생 출현', () => {
  it('모든 여행지에서 12가지 환경 조합의 모든 종·레벨 슬롯에 도달한다', () => {
    const times: TimeOfDay[] = ['morning', 'day', 'evening', 'night'];
    const weathers: Weather[] = ['clear', 'cloudy', 'rain'];
    for (const h of px.locations.values()) {
      for (const time of times) for (const weather of weathers) {
        const slots = distribution(h.id, time, weather);
        expect(slots).toHaveLength(h.slots.length);
        let start = 0;
        for (const s of slots) {
          expect(s.weight).toBeGreaterThan(0);
          expect(pickWeighted(slots, start)).toBe(s);
          expect(pickWeighted(slots, start + s.weight / 2)).toBe(s);
          start += s.weight;
        }
      }
    }
  });

  it('낮·맑음 1번도로에서는 흔함 70%, 드묾 25%, 희귀 5%를 기존 레벨 비율로 나눈다', () => {
    const slots = distribution('route1');
    for (const [species, percent] of Object.entries({ k016: 35, k019: 35, k021: 25, k029: 5 })) {
      expect(totalWeight(slots.filter((s) => s.speciesId === species)) / totalWeight(slots)).toBeCloseTo(percent / 100);
    }
    const w = world();
    w.save.locationId = 'route1';
    w.now = w.save.worldStartedAt + 9 * B.ENV_PERIOD_MS; // 낮·맑음
    stubRng(w, [0.347]); // 구구 Lv5의 0.7% 구간 [34.3%, 35%)
    spawnOne(w);
    expect(w.units.at(-1)).toMatchObject({ speciesId: 'k016', level: 5 });
  });

  it('무인발전소에서는 흔함과 희귀만으로 추첨하고 단일 등급 지역은 원래 비율을 보존한다', () => {
    const plant = distribution('power_plant');
    expect(totalWeight(plant.filter((s) => s.speciesId === 'k025')) / totalWeight(plant)).toBeCloseTo(5 / 75);
    const cave = distribution('digletts_cave_b1f');
    expect(totalWeight(cave.filter((s) => s.speciesId === 'k051')) / totalWeight(cave)).toBeCloseTo(0.05);
  });

  it('시간과 날씨는 희귀 포켓몬의 확률도 바꾸고 같은 종의 레벨 분포를 보존한다', () => {
    for (const [time, weather, expected] of [
      ['day', 'clear', 0.05], ['night', 'rain', 7.8 / 99.3],
    ] as const) {
      const slots = distribution('viridian_forest', time, weather);
      const pika = slots.filter((s) => s.speciesId === 'k025');
      expect(totalWeight(pika) / totalWeight(slots)).toBeCloseTo(expected, 8);
      expect(pika.find((s) => s.level === 3)!.weight / totalWeight(pika)).toBeCloseTo(0.8);
    }
    expect(distribution('mt_moon_1f', 'night', 'rain')).toEqual(distribution('mt_moon_1f', 'night', 'clear'));
  });
});
