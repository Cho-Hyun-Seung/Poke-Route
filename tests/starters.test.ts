import { describe, expect, it } from 'vitest';
import { Controller } from '../src/app/controller';
import { Session } from '../src/app/session';
import { journeyDex, knownSpeciesIds } from '../src/core/discovery';
import { chooseMove } from '../src/core/ai';
import { removeUnit, resolveCapture } from '../src/core/capture';
import { parseSave } from '../src/core/save';
import { STARTER_IDS } from '../src/core/starters';
import { apply, createWorld, toSave } from '../src/core/world';
import { localStore } from '../src/net/saveStore';
import { addWild, capturingWild, kanto, legacySave } from './helpers';

describe('오박사의 첫 파트너', () => {
  it.each(STARTER_IDS)('%s만 지급하며, 도감에 등록하고 배운 기술로 출전한다', (id) => {
    const w = createWorld(kanto, id, 99, 2000);
    const s = w.save;
    expect(s).toMatchObject({
      starterId: id, party: [id, null, null], dex: [id], worldStartedAt: 2000, lastSeen: 2000,
      visitedLocations: ['pallet_town'], encounteredAt: {}, stageCaptures: 0, stats: { captures: 0 },
    });
    expect(Object.keys(s.owned)).toEqual([id]);
    const owned = s.owned[id]!;
    expect(owned).toMatchObject({ level: 5, xp: 0 });
    expect(w.units.map((unit) => unit.speciesId)).toEqual([id]);
    expect(chooseMove(w, w.units[0]!, addWild(w, 'k019'))?.move.id).toBe(id === 'k007' ? 'tail_whip' : 'growl');
    expect(knownSpeciesIds(s)).toEqual(new Set([id]));
    const available = journeyDex(w).map((sp) => sp.id);
    expect(available).toHaveLength(kanto.species.length - 6);
    expect(STARTER_IDS.filter((starter) => available.includes(starter))).toEqual([id]);
  });

  it.each(STARTER_IDS)('%s는 재포획 없이 최종 진화하며 저장 후 원래 선택이 남는다', (starter) => {
    const w = createWorld(kanto, starter, 1, 1000);
    w.rng.next = () => 0.99;
    let id: string = starter;
    for (let step = 0; step < 2; step++) {
      const evo = w.px.species.get(id)!.evolution!;
      for (let level = w.save.owned[id]!.level; level < evo.level; level++) {
        // 같은 레벨의 상대를 잡으면 전투당 경험치 10을 받는다.
        for (let i = 0; i < level; i++) {
          const wild = capturingWild(w, 'k019');
          wild.level = level;
          resolveCapture(w, wild);
          removeUnit(w, wild);
        }
      }
      expect(w.save.owned[id]!.level).toBe(evo.level);
      expect(apply(w, { type: 'evolve', speciesId: id }, w.now).ok).toBe(true);
      id = evo.to;
    }
    const restored = createWorld(kanto, parseSave(toSave(w, 1100)), 42, 2000);
    expect(restored.save.starterId).toBe(starter);
    expect(restored.save.party).toEqual([id, null, null]);
    expect(Object.keys(restored.save.owned)).toEqual([id]);
    expect(restored.save.dex).toHaveLength(3);
    expect(journeyDex(restored)).toHaveLength(kanto.species.length - 6);
  });

  it('이전 여행에는 파트너를 소급 지급하지 않고, 선물 선택은 즉시 수동 저장 대상이 된다', async () => {
    const old = legacySave(Date.now());
    const ctl = new Controller(kanto, old, 1);
    const session = new Session();
    session.store = { ...localStore, clear: async () => {}, put: async () => ({ ok: true, revision: 1, savedAt: Date.now() }) };
    expect(journeyDex(ctl.world)).toHaveLength(kanto.species.length - 9);
    expect(ctl.world.save.trainerName).toBeUndefined();
    expect(session.isDirty(ctl)).toBe(false);
    await session.resetSave(ctl, { starterId: 'k004', trainerName: '새봄' });
    expect(session.isDirty(ctl)).toBe(true);
    const stored = parseSave(ctl.snapshot());
    expect(stored?.trainerName).toBe('새봄');
    expect(new Controller(kanto, stored, 2).world.save.trainerName).toBe('새봄');
    expect((await session.save(ctl)).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(false);
    const savedParty = ctl.world.save.party;
    session.store = { ...session.store, clear: async () => { throw new Error('offline'); } };
    await expect(session.resetSave(ctl, 'k007')).rejects.toThrow();
    expect(ctl.world.save.party).toEqual(savedParty);
    expect(ctl.world.save.trainerName).toBe('새봄');
    expect(session.isDirty(ctl)).toBe(false);
  });
});
