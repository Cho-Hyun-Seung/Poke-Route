import { expect, it } from 'vitest';
import { sortedPartySpecies } from '../src/ui/partySort';
import { legacySave, sp } from './helpers';

it('정렬은 출전·대기 포켓몬을 함께 다루고 레벨 동률은 도감순으로 표시한다', () => {
  const save = legacySave();
  save.party = ['k025', 'k004', null];
  const levels = { k025: 3, k016: 10, k010: 10, k004: 5 };
  save.owned = Object.fromEntries(Object.entries(levels).map(([id, level]) => [id, { level, xp: 0, itemId: null }]));
  const species = ['k025', 'k016', 'k010', 'k004', 'k007'].map(sp);
  const rows = (mode: Parameters<typeof sortedPartySpecies>[2]) =>
    sortedPartySpecies(species, save, mode).map((s) => s.id);

  expect(rows('deployed')).toEqual(['k004', 'k025', 'k010', 'k016']);
  expect(rows('levelDesc')).toEqual(['k010', 'k016', 'k004', 'k025']);
  expect(rows('levelAsc')).toEqual(['k025', 'k004', 'k010', 'k016']);
  expect(rows('name')).toEqual(['k016', 'k010', 'k004', 'k025']);
  expect(rows('dex')).toEqual(['k004', 'k010', 'k016', 'k025']);
  expect(save.party).toEqual(['k025', 'k004', null]);
});
