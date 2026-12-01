import { describe, expect, it } from 'vitest';
import { typeMult } from '../src/core/typechart';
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
  ];
  for (const [atk, id, want] of cases) it(`${atk}→${id} = ${want}`, () => expect(typeMult(atk, sp(id).types)).toBe(want));
});
