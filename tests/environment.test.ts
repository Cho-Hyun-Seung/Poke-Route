import { describe, expect, it } from 'vitest';
import { environmentAt } from '../src/core/environment';
import { world } from './helpers';

describe('environment', () => {
  const T0 = 1_700_000_000_000;
  it('경계: +899,999 / +900,000', () => {
    const a = environmentAt(T0, T0 + 899_999);
    const b = environmentAt(T0, T0 + 900_000);
    expect([a.n, a.time, a.weather, a.nextChangeAt]).toEqual([0, 'morning', 'clear', T0 + 900_000]);
    expect([b.n, b.time, b.weather, b.nextChangeAt]).toEqual([1, 'day', 'cloudy', T0 + 1_800_000]);
  });
  it('12조합 전수, 3시간 반복', () => {
    const seen = new Set<string>();
    for (let n = 0; n < 12; n++) {
      const e = environmentAt(T0, T0 + n * 900_000);
      seen.add(`${e.time}/${e.weather}`);
      const prev = environmentAt(T0, T0 + (n - 1) * 900_000);
      if (n > 0) {
        expect(e.time).not.toBe(prev.time);
        expect(e.weather).not.toBe(prev.weather);
      }
      const later = environmentAt(T0, T0 + (n + 12) * 900_000);
      expect([later.time, later.weather]).toEqual([e.time, e.weather]);
    }
    expect(seen.size).toBe(12);
  });
  it('조회 전후 RNG 상태 동일', () => {
    const w = world();
    const s = w.rng.state;
    environmentAt(w.save.worldStartedAt, 12345678);
    expect(w.rng.state).toBe(s);
  });
});
