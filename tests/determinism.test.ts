import { describe, expect, it } from 'vitest';
import { apply, createWorld, tick, toSave } from '../src/core/world';
import { kanto } from './helpers';

function run() {
  const w = createWorld(kanto, null, 99, 0);
  apply(w, { type: 'travel', locationId: 'route1' }, 0);
  for (let t = 100; t <= 30 * 60_000; t += 100) {
    tick(w, 100, t);
    if (t % 60_000 === 0) apply(w, { type: 'levelUp', speciesId: 'k016' }, t);
  }
  return toSave(w, 30 * 60_000);
}
describe('determinism', () => {
  it('같은 시드·시각·명령 → 같은 세이브', () => {
    expect(run()).toEqual(run());
  });
});
