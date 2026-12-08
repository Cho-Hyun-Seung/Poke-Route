import { describe, expect, it } from 'vitest';
import { evolutionTargets } from '../src/core/pack';
import { skillUnlock } from '../src/core/formulas';
import { kanto, placeholder } from './helpers';

describe('pack', () => {
  it('개수', () => {
    for (const p of [kanto, placeholder]) {
      const wildIds = new Set(p.journey.locations.flatMap((l) => [...l.slots, ...(l.giftEncounters?.slots ?? [])].map((s) => s.speciesId)));
      const evolvedIds = p.species.flatMap(evolutionTargets);
      const giftIds = ['k001', 'k004', 'k007', ...p.journey.locations.flatMap((l) => l.gift ? [l.gift.speciesId] : [])];
      expect(wildIds.size).toBe(35);
      expect(p.journey.locations.filter((l) => l.slots.length)).toHaveLength(58);
      expect(new Set(evolvedIds).size).toBe(33);
      expect(new Set([...wildIds, ...evolvedIds, ...giftIds])).toEqual(new Set(p.species.map((s) => s.id)));
      expect(p.species).toHaveLength(59);
      expect(p.moves).toHaveLength(47);
      expect(p.zones).toHaveLength(3);
      expect(p.zones.flatMap((z) => z.areas)).toHaveLength(8);
    }
  });
  it('연구소의 세 계열은 야생 슬롯에 없고 원작 레벨에서 두 번 진화한다', () => {
    const species = new Map(kanto.species.map((s) => [s.id, s]));
    const encounters = [
      ...kanto.zones.flatMap((z) => z.areas.flatMap((a) => a.slots)),
      ...kanto.journey.locations.flatMap((l) => l.slots),
    ].map((s) => s.speciesId);
    for (const [start, mid, end, finalLevel] of [
      ['k001', 'k002', 'k003', 32], ['k004', 'k005', 'k006', 36], ['k007', 'k008', 'k009', 36],
    ] as const) {
      expect(species.get(start)?.evolution).toEqual({ to: mid, level: 16 });
      expect(species.get(mid)?.evolution).toEqual({ to: end, level: finalLevel });
      expect(species.get(end)?.evolution).toBeUndefined();
      expect(encounters.some((id) => id === start || id === mid || id === end)).toBe(false);
    }
  });
  it('두 팩은 이름만 다르다', () => {
    const strip = (p: typeof kanto) =>
      JSON.stringify({
        ...p,
        id: '',
        journey: { ...p.journey, locations: p.journey.locations.map((l) => ({ ...l, name: '' })) },
        species: p.species.map((s) => ({ ...s, name: '' })),
        moves: p.moves.map((m) => ({ ...m, name: '' })),
        zones: p.zones.map((z) => ({ ...z, name: '', areas: z.areas.map((a) => ({ ...a, name: '' })) })),
      });
    expect(strip(placeholder)).toBe(strip(kanto));
    for (const s of placeholder.species) expect(kanto.species.some((k) => k.name === s.name)).toBe(false);
  });
  it('기술 개방 경계', () => {
    const u = Object.fromEntries(kanto.species.map((s) => [s.id, skillUnlock(s)]));
    expect(u).toMatchObject({ k010: 5, k025: 8, k016: 9, k035: 10, k019: 10, k046: 7, k095: 8 });
  });
  it('종별 후보 기술과 습득 레벨이 대응하고 진화 후에도 배운 기술을 유지한다', () => {
    const species = new Map(kanto.species.map((s) => [s.id, s]));
    const moveIds = new Set(kanto.moves.map((m) => m.id));
    for (const s of kanto.species) {
      expect(new Set(s.moves).size).toBe(s.learnLevels.length);
      for (const id of s.moves) expect(moveIds.has(id)).toBe(true);
      for (const to of evolutionTargets(s)) {
        const evolved = species.get(to)!;
        for (const [i, id] of s.moves.entries()) {
          const j = evolved.moves.indexOf(id);
          expect(j).toBeGreaterThanOrEqual(0);
          expect(evolved.learnLevels[j]).toBeLessThanOrEqual(s.learnLevels[i]!);
        }
      }
    }
    expect(species.get('k010')!.moves).toEqual(['tackle', 'string_shot']);
    expect(species.get('k013')!.moves).toEqual(['poison_sting', 'string_shot']);
    expect(species.get('k019')).toMatchObject({
      moves: ['tackle', 'hyper_fang', 'tail_whip', 'quick_attack'],
      learnLevels: [1, 13, 1, 7],
    });
  });
  it('꼬리흔들기는 반경 안 적의 방어를 낮추고 웅크리기는 파티 방어를 높인다', () => {
    const moves = new Map(kanto.moves.map((m) => [m.id, m]));
    expect(moves.get('tail_whip')).toMatchObject({
      name: '꼬리흔들기', kind: 'debuff', range: 32, radius: 32,
      modifier: { stat: 'defense', multiplier: 0.8, durationSec: 8 },
    });
    expect(moves.get('defense_curl')).toMatchObject({
      name: '웅크리기', kind: 'buff', modifier: { stat: 'defense', multiplier: 1.25, durationSec: 8 },
    });
    expect(moves.get('defense_curl')!.range).toBeUndefined();
  });
  it('가중치·레벨·계수는 양의 정수', () => {
    for (const z of kanto.zones)
      for (const a of z.areas)
        for (const s of a.slots) expect(Number.isInteger(s.weight) && s.weight > 0 && Number.isInteger(s.level)).toBe(true);
  });
});
