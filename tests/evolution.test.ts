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
  it('진화: 보유·도감·파티·필드 유닛이 바뀌고 레벨·별·물건은 유지', () => {
    const w = world();
    const o = w.save.owned.k016!;
    o.level = 18;
    o.stars = 2;
    o.itemId = 'power_band';
    const u = w.units.find((x) => x.side === 'ally' && x.speciesId === 'k016')!;
    const atkBefore = u.atk;
    u.hp = Math.round(u.maxHp / 2);
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.owned.k016).toBeUndefined();
    expect(w.save.owned.k017).toMatchObject({ level: 18, stars: 2, itemId: 'power_band' });
    expect(w.save.dex).toContain('k017');
    expect(w.save.party[0]).toBe('k017');
    expect(u.speciesId).toBe('k017');
    expect(u.atk).toBeGreaterThan(atkBefore);
    expect(u.hp / u.maxHp).toBeCloseTo(0.5, 1);
    expect(w.events.some((e) => e.t === 'evolve' && e.from === 'k016' && e.to === 'k017' && e.uid === u.uid)).toBe(true);
  });
  it('이미 진화형이 있으면 합친다', () => {
    const w = world();
    w.save.owned.k017 = { level: 5, stars: 1, dupes: 0, itemId: null };
    w.save.owned.k016!.level = 20;
    w.save.owned.k016!.dupes = 2;
    w.save.owned.k016!.stars = 2;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.owned.k017).toMatchObject({ level: 20, dupes: 3, stars: 3 });
  });
  it('파티에 진화형이 이미 출전 중이면 진화 전 슬롯을 비운다', () => {
    const w = world();
    w.save.owned.k017 = { level: 5, stars: 1, dupes: 0, itemId: null };
    applyCommand(w, { type: 'setParty', slot: 2, speciesId: 'k017' });
    w.save.owned.k016!.level = 18;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k016' }).ok).toBe(true);
    expect(w.save.party).toEqual([null, 'k019', 'k017']);
    expect(w.units.filter((u) => u.side === 'ally')).toHaveLength(2);
  });
  it('2단 진화와 보스전 중 금지', () => {
    const w = world();
    w.save.owned.k010 = { level: 10, stars: 1, dupes: 0, itemId: null };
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
    w.save.owned.k095 = { level: 50, stars: 5, dupes: 11, itemId: null };
    expect(canEvolve(px, w.save, 'k095')).toEqual({ ok: false, reason: 'noEvolution' });
  });
});

describe('evolution · 재포획', () => {
  it('진화 후 진화 전 종을 다시 잡으면 Lv1 새 개체지만 도감상 새 종은 아니다', async () => {
    const { resolveCapture } = await import('../src/core/capture');
    const { capturingWild, stubRng } = await import('./helpers');
    const w = world();
    w.save.owned.k016!.level = 18;
    applyCommand(w, { type: 'evolve', speciesId: 'k016' });
    w.events.length = 0;
    stubRng(w, [0, 0.9]);
    resolveCapture(w, capturingWild(w, 'k016'));
    expect(w.save.owned.k016).toMatchObject({ level: 1, stars: 1 });
    expect(w.events.find((e) => e.t === 'captureEnd')).toMatchObject({ isNew: false });
  });
});
