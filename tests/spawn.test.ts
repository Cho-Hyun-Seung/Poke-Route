import { describe, expect, it } from 'vitest';
import { effectiveSlots, pickWeighted, totalWeight } from '../src/core/environment';
import { px } from './helpers';
import type { TimeOfDay, Weather } from '../src/core/types';

const H = (id: string) => px.locations.get(id)!;
function freq(id: string, time: TimeOfDay, weather: Weather) {
  const slots = effectiveSlots(px, H(id), { time, weather });
  const tot = totalWeight(slots);
  const count = new Map<string, number>();
  for (let r = 0; r < tot; r++) {
    const s = pickWeighted(slots, r);
    const k = `${s.speciesId}@${s.level}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return { tot, count, slots };
}

describe('spawn', () => {
  it('전체 출현 지역 × 12조합: 빈도 = 유효 가중치', () => {
    const times: TimeOfDay[] = ['morning', 'day', 'evening', 'night'];
    const ws: Weather[] = ['clear', 'cloudy', 'rain'];
    for (const h of px.locations.values())
      for (const t of times)
        for (const w of ws) {
          const { count, slots } = freq(h.id, t, w);
          for (const s of slots) expect(count.get(`${s.speciesId}@${s.level}`)).toBe(s.weight);
        }
  });
  it('낮·맑음 기준값', () => {
    const r1 = freq('route1', 'day', 'clear');
    expect(r1.count.get('k016@5')! / r1.tot).toBeCloseTo(1 / 100);
    const vf = freq('viridian_forest', 'day', 'clear');
    expect(vf.count.get('k025@3')! / vf.tot).toBeCloseTo(4 / 100);
    const rt = freq('rock_tunnel_b1f', 'day', 'clear');
    expect(rt.count.get('k095@17')! / rt.tot).toBeCloseTo(1 / 85);
  });
  it('밤·비: 숲 피카츄 780/9880, 달맞이산 1F 주뱃 8970/12070', () => {
    const vf = freq('viridian_forest', 'night', 'rain');
    const pika = vf.slots.filter((s) => s.speciesId === 'k025').reduce((a, s) => a + s.weight, 0);
    expect([pika, vf.tot]).toEqual([780, 9880]);
    const mm = freq('mt_moon_1f', 'night', 'rain');
    const zubat = mm.slots.filter((s) => s.speciesId === 'k041').reduce((a, s) => a + s.weight, 0);
    expect([zubat, mm.tot]).toEqual([8970, 12070]);
  });
});
