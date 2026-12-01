import { describe, expect, it } from 'vitest';
import { isSpecialType, typeMult } from '../src/core/typechart';
import { sp } from './helpers';

describe('typechart', () => {
  const cases: [Parameters<typeof typeMult>[0], string, number][] = [
    ['electric', 'k050', 0.25],
    ['ground', 'k095', 2],
    ['fighting', 'k095', 2],
    ['normal', 'k074', 0.5],
    ['poison', 'k035', 1],
    ['fighting', 'k035', 2],
    ['flying', 'k046', 4],
    ['electric', 'k041', 2],
    ['bug', 'k046', 2],
    ['ground', 'k016', 0.25],
    ['fire', 'k046', 4],
    ['fire', 'k007', 0.5],
    ['water', 'k074', 4],
    ['water', 'k004', 2],
    ['grass', 'k007', 2],
    ['rock', 'k006', 4],
    ['electric', 'k009', 2],
    ['bug', 'k004', 0.5],
    ['ground', 'k006', 0.25],
  ];
  for (const [atk, id, want] of cases) it(`${atk}→${id} = ${want}`, () => expect(typeMult(atk, sp(id).types)).toBe(want));
  it('관동 스타터의 풀·불꽃·물 공격은 3세대 특수 기술이다', () => {
    for (const type of ['grass', 'fire', 'water'] as const) expect(isSpecialType(type)).toBe(true);
    expect(isSpecialType('normal')).toBe(false);
  });
});
