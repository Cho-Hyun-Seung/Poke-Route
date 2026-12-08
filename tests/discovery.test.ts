import { describe, expect, it } from 'vitest';
import { endBoss, startBoss } from '../src/core/boss';
import { resolveCapture, startCapture } from '../src/core/capture';
import { encounterChecklist, knownSpeciesIds } from '../src/core/discovery';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import { newSave } from '../src/core/state';
import { apply, applyOffline, drainEvents, toSave } from '../src/core/world';
import { px, stubRng, world } from './helpers';

const forest = px.locations.get('viridian_forest')!;
const route1 = px.locations.get('route1')!;
const route2 = px.locations.get('route2_south')!;

describe('장소별 조우 기록', () => {
  it('동료와 다른 곳에서 본 종도 현지 출현을 보기 전까지 미발견으로 표시한다', () => {
    const w = world();
    expect(knownSpeciesIds(w.save)).toEqual(new Set(['k016', 'k019']));
    expect(encounterChecklist(w.save, route1)).toEqual([null, null, null, null]);
    expect(apply(w, { type: 'travel', locationId: route1.id }, w.now).ok).toBe(true);
    expect(encounterChecklist(w.save, route1)).toEqual([null, null, null, null]);
    stubRng(w, [0]);
    spawnOne(w);
    expect(encounterChecklist(w.save, route1)).toEqual(['k016', null, null, null]);
    expect(encounterChecklist(w.save, route2)).toEqual([null, null, null, null]);
    expect(apply(w, { type: 'travel', locationId: 'pallet_town' }, w.now).ok).toBe(true);
    expect(encounterChecklist(w.save, route1)).toEqual(['k016', null, null, null]);
    expect(encounterChecklist(w.save, px.locations.get('pallet_town')!)).toEqual([]);
  });

  it('처음 나타난 순간 기록하며 도망가거나 같은 종이 재등장해도 발견은 한 번이다', () => {
    const w = world();
    w.save.locationId = forest.id;
    stubRng(w, [0]);
    spawnOne(w);
    const wild = w.units.find((u) => u.side === 'wild')!;
    expect(wild.speciesId).toBe('k010');
    expect(knownSpeciesIds(w.save).has(wild.speciesId)).toBe(true);
    startCapture(w, wild, null);
    stubRng(w, [0.999]);
    resolveCapture(w, wild);
    expect(w.save.stats.fled).toBe(1);
    expect(w.save.dex).not.toContain(wild.speciesId);
    stubRng(w, [0]);
    spawnOne(w);
    expect(w.save.encounteredAt[forest.id]).toEqual([wild.speciesId]);
    expect(drainEvents(w).filter((e) => e.t === 'discovery')).toEqual([
      { t: 'discovery', locationId: forest.id, speciesId: wild.speciesId },
    ]);
    const restored = world(parseSave(toSave(w, 1000)));
    expect(encounterChecklist(restored.save, forest)).toEqual(['k010', null, null, null, null]);
    expect(drainEvents(restored)).toEqual([]);
    expect(knownSpeciesIds(restored.save).has('k010')).toBe(true);
  });

  it('이전 저장은 기존 도감과 저장된 필드에서 실제 확인할 수 있는 장소 기록을 이어받는다', () => {
    const w = world();
    w.save.locationId = forest.id;
    w.save.visitedLocations.push(forest.id, route2.id);
    w.save.dex.push('k025');
    stubRng(w, [0]);
    spawnOne(w);
    const { encounteredAt: _missing, ...legacy } = toSave(w, 3000);
    const restored = world(parseSave(legacy));
    expect(knownSpeciesIds(restored.save)).toEqual(new Set(['k016', 'k019', 'k025', 'k010']));
    expect(encounterChecklist(restored.save, forest)).toEqual(['k010', null, null, null, null]);
    expect(encounterChecklist(restored.save, route2)).toEqual([null, null, null, null]);
    const withoutField = world(parseSave({ ...legacy, field: undefined }));
    expect(withoutField.save.encounteredAt).toEqual({});
    expect(knownSpeciesIds(withoutField.save).has('k025')).toBe(true);
    expect(knownSpeciesIds(withoutField.save).has('k010')).toBe(false);
  });

  it('오프라인에서 등장한 종과 쓰러뜨리지 못한 보스도 현지 발견으로 남긴다', () => {
    const s = newSave(0, 'kanto');
    s.locationId = forest.id;
    s.party = [null, null, null];
    const w = world(s);
    const report = applyOffline(w, 10_000);
    expect(report.battles).toBe(0);
    expect(report.newSightings.length).toBeGreaterThan(0);
    expect(report.newSightings).toEqual(w.save.encounteredAt[forest.id]);
    expect(applyOffline(w, 10_000).newSightings).toEqual([]);
    const bossWorld = world();
    bossWorld.save.locationId = forest.id;
    bossWorld.save.stage = bossWorld.save.stageCaptures = 10;
    expect(startBoss(bossWorld).ok).toBe(true);
    endBoss(bossWorld, false);
    expect(encounterChecklist(bossWorld.save, forest)).toEqual([null, null, null, null, 'k025']);
    expect(bossWorld.save.dex).not.toContain('k025');
  });
});
