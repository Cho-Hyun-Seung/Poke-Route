import { describe, expect, it } from 'vitest';
import { startBoss } from '../src/core/boss';
import { applyCommand } from '../src/core/commands';
import { canEvolve } from '../src/core/evolution';
import { px, world } from './helpers';

describe('evolution', () => {
  it('레벨이 모자라면 실패하고 상태를 바꾸지 않는다', () => {
    const w = world();
    const before = JSON.stringify(w.save);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' })).toEqual({ ok: false, reason: 'level' });
    expect(JSON.stringify(w.save)).toBe(before);
  });
  it('진화: 보유·도감·파티·필드 유닛이 바뀌고 레벨·경험치·물건은 유지', () => {
    const w = world();
    const o = w.save.owned.k016!;
    o.level = 18;
    o.xp = 10;
    o.itemId = 'power_band';
    const u = w.units.find((x) => x.side === 'ally' && x.speciesId === 'k016')!;
    const atkBefore = u.atk;
    u.hp = Math.round(u.maxHp / 2);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.owned.k016).toBeUndefined();
    expect(w.save.owned.k017).toMatchObject({ level: 18, xp: 10, itemId: 'power_band' });
    expect(w.save.dex).toContain('k017');
    expect(w.save.party[0]).toBe('k017');
    expect(u.speciesId).toBe('k017');
    expect(u.atk).toBeGreaterThan(atkBefore);
    expect(u.hp / u.maxHp).toBeCloseTo(0.5, 1);
    expect(w.events.some((e) => e.t === 'evolve' && e.from === 'k016' && e.to === 'k017' && e.uid === u.uid)).toBe(true);
  });
  it('이미 진화형이 있으면 합친다', () => {
    const w = world();
    w.save.owned.k017 = { level: 5, xp: 0, itemId: null };
    w.save.owned.k016!.level = 20;
    w.save.owned.k016!.xp = 180;
    w.save.owned.k017!.xp = 20;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.owned.k017).toMatchObject({ level: 21, xp: 10 });
  });
  it('파티에 진화형이 이미 출전 중이면 진화 전 슬롯을 비운다', () => {
    const w = world();
    w.save.owned.k017 = { level: 5, xp: 0, itemId: null };
    applyCommand(w, { type: 'setParty', slot: 2, speciesId: 'k017' });
    w.save.owned.k016!.level = 18;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.party).toEqual([null, 'k019', 'k017']);
    expect(w.units.filter((u) => u.side === 'ally')).toHaveLength(2);
  });
  it('2단 진화와 보스전 중 금지', () => {
    const w = world();
    w.save.owned.k010 = { level: 10, xp: 0, itemId: null };
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k010' }).ok).toBe(true);
    expect(canEvolve(px, w.save, 'k011').ok).toBe(true);
    w.save.stage = 10;
    w.save.stageCaptures = 10;
    w.save.locationId = 'viridian_forest';
    startBoss(w);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k011' })).toEqual({ ok: false, reason: 'inBoss' });
  });
  it('롱스톤은 진화하지 않는다', () => {
    const w = world();
    w.save.owned.k095 = { level: 50, xp: 0, itemId: null };
    expect(canEvolve(px, w.save, 'k095')).toEqual({ ok: false, reason: 'noEvolution' });
  });
});

describe('evolution · 재포획', () => {
  it('진화 후 진화 전 종을 잡으면 출전 중인 진화형이 재포획과 전투 경험치를 받는다', async () => {
    const { resolveCapture } = await import('../src/core/capture');
    const { capturingWild, stubRng } = await import('./helpers');
    const w = world();
    w.save.owned.k016!.level = 18;
    applyCommand(w, { type: 'evolve', speciesId: 'k016' });
    w.events.length = 0;
    stubRng(w, [0, 0.9]);
    resolveCapture(w, capturingWild(w, 'k016'));
    expect(w.save.owned.k016).toBeUndefined();
    expect(w.save.owned.k017).toMatchObject({ level: 18, xp: 6 });
    expect(w.events.find((e) => e.t === 'captureEnd')).toMatchObject({ isNew: false, xp: 3 });
  });
});

describe('진화의 돌', () => {
  it.each([
    ['k133', 'water_stone', 'k134'], ['k133', 'thunder_stone', 'k135'], ['k133', 'fire_stone', 'k136'],
    ['k025', 'thunder_stone', 'k026'], ['k035', 'moon_stone', 'k036'],
  ])('%s에 %s를 확정하면 1개를 소모하고 %s로 진화한다', (from, itemId, to) => {
    const w = world();
    const owned = { level: 1, xp: 0, itemId: 'power_band' };
    w.save.owned[from] = owned;
    w.save.items[itemId] = 2;
    expect(applyCommand(w, { type: 'setParty', slot: 2, speciesId: from }).ok).toBe(true);
    expect(applyCommand(w, { type: 'evolve', speciesId: from })).toEqual({ ok: false, reason: 'stoneRequired' });
    expect(applyCommand(w, { type: 'evolve', speciesId: from, itemId })).toEqual({ ok: true });
    expect(w.save.items[itemId]).toBe(1);
    expect(w.save.owned[to]).toEqual(owned);
    expect(w.save.owned[from]).toBeUndefined();
    expect(w.save.dex).toContain(to);
    expect(w.save.party[2]).toBe(to);
    expect(w.units.find((u) => u.slot === 2)?.speciesId).toBe(to);
    expect(applyCommand(w, { type: 'evolve', speciesId: from, itemId }).ok).toBe(false);
    expect(w.save.items[itemId]).toBe(1);
  });

  it('틀린 돌, 재고 부족, 보스전, 돌 장착은 재고와 보유 상태를 보존한다', () => {
    const w = world();
    w.save.owned.k133 = { level: 25, xp: 10, itemId: null };
    w.save.items.moon_stone = 1;
    const before = structuredClone(w.save);
    expect(applyCommand(w, { type: 'equipItem', speciesId: 'k133', itemId: 'moon_stone' }).ok).toBe(false);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k133', itemId: 'water_stone' })).toEqual({ ok: false, reason: 'noStock' });
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k133', itemId: 'moon_stone' })).toEqual({ ok: false, reason: 'wrongStone' });
    expect(w.save).toEqual(before);
    Object.assign(w.save, { stage: 10, stageCaptures: 10, locationId: 'viridian_forest' });
    w.save.items.water_stone = 1;
    expect(startBoss(w).ok).toBe(true);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k133', itemId: 'water_stone' })).toEqual({ ok: false, reason: 'inBoss' });
    expect(w.save.items.water_stone).toBe(1);
    expect(w.save.owned.k133).toEqual(before.owned.k133);
  });

  it('맨션 선물은 진화나 재방문에 관계없이 한 번만 받는다', () => {
    const w = world();
    w.save.locationId = 'celadon_city';
    const visit = (locationId: string) => expect(applyCommand(w, { type: 'travel', locationId }).ok).toBe(true);
    visit('celadon_mansion');
    expect(w.save.owned.k133).toMatchObject({ level: 25, xp: 0 });
    w.save.owned.k133!.xp = 20;
    visit('celadon_city');
    visit('celadon_mansion');
    expect(w.save.owned.k133!.xp).toBe(20);
    w.save.items.fire_stone = 1;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k133', itemId: 'fire_stone' }).ok).toBe(true);
    visit('celadon_city');
    visit('celadon_mansion');
    expect(w.save.owned.k133).toBeUndefined();
    expect(w.events.filter((e) => e.t === 'gift')).toHaveLength(1);
    expect(w.save.owned.k136).toMatchObject({ level: 25, xp: 20 });
    expect(w.save.dex.filter((id) => id === 'k133')).toHaveLength(1);
    expect(w.save.stats.captures).toBe(0);
  });
});
