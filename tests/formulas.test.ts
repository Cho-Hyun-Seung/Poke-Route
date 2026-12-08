import { describe, expect, it } from 'vitest';
import { allyOffense, attackIntervalMs, encounterXp, xpToNextLevel, wildMaxHp } from '../src/core/formulas';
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
  it('xpToNextLevel', () => {
    expect([1, 3, 10, 49].map(xpToNextLevel)).toEqual([10, 30, 100, 490]);
  });
  it('레벨 차이가 두 칸을 넘으면 경험치를 단계적으로 줄이고, 최고 레벨은 경험치를 받지 않는다', () => {
    const opponents = [30, 20, 18, 17, 16, 15, 8, 5, 2, 1];
    expect(opponents.map((level) => encounterXp(10, 20, level))).toEqual([10, 10, 10, 9, 9, 8, 5, 3, 2, 1]);
    expect(encounterXp(10, 49, 1)).toBe(1);
    expect(encounterXp(10, 50, 50)).toBe(0);
  });
});
