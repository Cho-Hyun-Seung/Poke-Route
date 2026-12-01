import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { captureTap, resolveCapture } from '../src/core/capture';
import { baseChance, pCatch } from '../src/core/formulas';
import { sp, stubRng, world, capturingWild } from './helpers';

describe('capture', () => {
  it('확률', () => {
    expect(pCatch(baseChance(sp('k016'), 'poke', false, 0), false)).toBeCloseTo(0.6, 5);
    expect(pCatch(baseChance(sp('k025'), 'poke', false, 0), false)).toBeCloseTo(0.44706, 4);
    expect(pCatch(baseChance(sp('k095'), 'ultra', true, 0.3), true)).toBeCloseTo(0.71765, 4);
    expect(pCatch(baseChance(sp('k016'), 'ultra', false, 0), false)).toBe(0.95);
  });
  it('혼란은 포획률을 바꾸지 않는다', () => {
    const w = world();
    const a = capturingWild(w, 'k016');
    const u2 = capturingWild(w, 'k016');
    u2.statuses.push({ kind: 'confuse', remainingMs: 1000 });
    expect(a.capture?.baseChance).toBe(u2.capture?.baseChance);
  });
  it('탭 창: 700ms 반영, 1300ms 무시', () => {
    const w = world();
    const u = capturingWild(w, 'k016');
    if (!u.capture) throw new Error();
    u.capture.elapsedMs = 700;
    expect(captureTap(w, u)).toBe(true);
    const v = capturingWild(w, 'k016');
    if (!v.capture) throw new Error();
    v.capture.elapsedMs = 1300;
    expect(captureTap(w, v)).toBe(false);
  });
  it('실패 시 rare만 pity +0.1, 성공 시 0', () => {
    const w = world();
    stubRng(w, [0.99]);
    resolveCapture(w, capturingWild(w, 'k025'));
    expect(w.save.pity.k025).toBeCloseTo(B.PITY_STEP);
    stubRng(w, [0.99]);
    resolveCapture(w, capturingWild(w, 'k016'));
    expect(w.save.pity.k016).toBeUndefined();
    stubRng(w, [0.0, 0.9]);
    resolveCapture(w, capturingWild(w, 'k025'));
    expect(w.save.pity.k025).toBe(0);
  });
  it('recatch는 1회만', () => {
    const w = world();
    w.save.items.recatch = 1;
    w.save.owned.k016!.itemId = 'recatch';
    const ally = w.units.find((u) => u.side === 'ally' && u.speciesId === 'k016')!;
    ally.itemId = 'recatch';
    const u = capturingWild(w, 'k019', ally.uid);
    const seq = [0.99, 0.99, 0.0];
    let calls = 0;
    w.rng.next = () => (calls++, seq.shift() ?? 0.5);
    resolveCapture(w, u);
    expect(calls).toBe(2);
    expect(u.state).toBe('fleeing');
  });
});
