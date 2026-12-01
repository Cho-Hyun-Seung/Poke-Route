import { describe, expect, it } from 'vitest';
import { tick } from '../src/core/world';
import { addWild, world } from './helpers';

describe('perf', () => {
  it('유닛 15기 tick 평균 기록', () => {
    const w = world();
    for (let i = 0; i < 12; i++) addWild(w, 'k019', 3, 20 + i * 12, 60 + (i % 4) * 30);
    const N = 1000;
    const t0 = performance.now();
    for (let i = 1; i <= N; i++) tick(w, 100, i * 100);
    const avg = (performance.now() - t0) / N;
    console.log(`tick 평균 ${avg.toFixed(3)}ms (유닛 ${w.units.length})`);
    expect(avg).toBeLessThan(2);
  });
});
