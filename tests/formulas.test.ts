import { describe, expect, it } from 'vitest';
import { allyOffense, attackIntervalMs, levelUpCost, starsFor, wildMaxHp } from '../src/core/formulas';
import { sp } from './helpers';

describe('formulas', () => {
  it('wildMaxHp', () => {
    expect(wildMaxHp(1, 3, sp('k019'))).toBe(26);
    expect(wildMaxHp(30, 17, sp('k095'))).toBe(1011);
  });
  it('allyOffense(0, 50) = 5', () => expect(allyOffense(0, 50)).toBe(5));
  it('attackIntervalMs', () => {
    const fake = (spd: number) => ({ ...sp('k016'), base: { ...sp('k016').base, spd } });
    expect(attackIntervalMs(fake(50))).toBe(1500);
    expect(attackIntervalMs(fake(20))).toBe(2500);
    expect(attackIntervalMs(fake(95))).toBeCloseTo(789.47, 1);
  });
  it('levelUpCost', () => {
    expect(levelUpCost(0)).toBe(10);
    expect(levelUpCost(10)).toBe(31);
  });
  it('starsFor', () => {
    expect([0, 1, 3, 6, 10, 11].map(starsFor)).toEqual([1, 2, 3, 4, 4, 5]);
  });
});
