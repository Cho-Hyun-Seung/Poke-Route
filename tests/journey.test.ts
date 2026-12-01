import { describe, expect, it } from 'vitest';
import { bossLocation, currentLocation, nextHopTo, nextJourneyStop, travelOptions } from '../src/core/journey';
import { endBoss } from '../src/core/boss';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import { apply, applyOffline, drainEvents, tick, toSave, type World } from '../src/core/world';
import { kanto, world } from './helpers';

function move(w: World, locationId: string) {
  return apply(w, { type: 'travel', locationId }, w.now);
}

describe('관동 지역 이동', () => {
  it('태초마을에서 기다리면 스폰이 없고 도로로 걸어가면 해당 슬롯으로 사냥한다', () => {
    const w = world();
    expect(w.save.locationId).toBe('pallet_town');
    expect(applyOffline(w, 15 * 60_000)).toMatchObject({ battles: 0, locationId: 'pallet_town' });
    expect(w.spawnTimers).toEqual([]);
    const before = toSave(w, w.now);
    expect(move(w, 'indigo_plateau')).toEqual({ ok: false, reason: 'notAdjacent' });
    expect(toSave(w, w.now)).toEqual(before);
    expect(move(w, 'route1').ok).toBe(true);
    expect(drainEvents(w)).toEqual([{ t: 'habitatChange', habitatId: 'route1' }]);
    const ally = w.units[0]!;
    ally.hp -= 1;
    ally.pp = 0;
    for (let i = 0; i < 20; i++) spawnOne(w);
    const wilds = w.units.filter((u) => u.side === 'wild');
    expect(wilds).toHaveLength(20);
    for (const u of wilds) expect(currentLocation(w).slots.some((slot) => slot.speciesId === u.speciesId && slot.level === u.level)).toBe(true);
    w.focus = { wildId: wilds[0]!.uid, remainingMs: 300 };
    expect(move(w, 'viridian_city').ok).toBe(true);
    expect(w.units.every((u) => u.side === 'ally')).toBe(true);
    expect(w.focus).toBeNull();
    expect(w.units[0]).toMatchObject({ hp: ally.maxHp - 1, pp: 0 });
    expect(w.save.stage).toBe(1);
    expect(move(w, 'route2_south')).toEqual({ ok: false, reason: 'routeLocked' });
    expect(travelOptions(w).find(({ location }) => location.id === 'route2_south')?.missing.map((l) => l.id)).toEqual(['oak_lab']);
    expect(move(w, 'route1').ok).toBe(true);
    expect(w.save.visitedLocations.filter((id) => id === 'route1')).toHaveLength(1);
  });

  it('도감을 받기 위한 왕복과 관문을 지나, 마지막 보스 포획 후 리그에 입장한다', () => {
    const w = world();
    const itinerary = kanto.journey.itinerary;
    for (let i = 1; i < itinerary.length; i++) {
      const next = itinerary[i]!;
      if (next === 'indigo_plateau') {
        expect(travelOptions(w).find((o) => o.location.id === next)?.requiresBoss).toBe(true);
        expect(move(w, next)).toEqual({ ok: false, reason: 'routeLocked' });
        w.save.bosses.b3.caught = true;
      }
      expect(nextJourneyStop(w)?.id).toBe(next);
      expect(move(w, next).ok).toBe(true);
      expect(w.save.itineraryIndex).toBe(i);
      if (next === 'route4_east') expect(move(w, 'route4_ledge')).toEqual({ ok: false, reason: 'notAdjacent' });
    }
    expect(w.completed).toBe(true);
    expect(nextJourneyStop(w)).toBeNull();
    expect(drainEvents(w).filter((e) => e.t === 'complete')).toHaveLength(1);
    const restored = world(parseSave(toSave(w, w.now)));
    expect(restored.save.locationId).toBe('indigo_plateau');
    expect(restored.save.visitedLocations).toEqual(w.save.visitedLocations);
    expect(restored.completed).toBe(true);
  });

  it('보라타운에서 12~15번도로로 연분홍시티에 도착하면 현지 여정을 안내하고 생략한 체육관에도 갈 수 있다', () => {
    const w = world();
    const path = kanto.journey.itinerary;
    for (const id of path.slice(1, path.indexOf('fuji_house') + 1)) expect(move(w, id).ok).toBe(true);
    for (const id of ['lavender_town', 'route12_north']) expect(move(w, id).ok).toBe(true);
    for (const id of ['route12_south', 'route13', 'route14', 'route15', 'fuchsia_city']) {
      expect(nextJourneyStop(w)?.id).toBe(id);
      expect(move(w, id).ok).toBe(true);
    }
    expect(nextJourneyStop(w)?.id).toBe('fuchsia_gym');
    expect(w.save.visitedLocations).not.toContain('route17');
    for (const id of path.slice(w.save.itineraryIndex + 1, path.indexOf('viridian_gym'))) expect(move(w, id).ok).toBe(true);
    expect(move(w, 'viridian_gym')).toEqual({ ok: false, reason: 'routeLocked' });
    for (let i = 0; i < 250 && w.save.locationId !== 'viridian_gym'; i++) {
      const next = nextJourneyStop(w);
      expect(next).not.toBeNull();
      expect(move(w, next!.id).ok).toBe(true);
    }
    expect(w.save.locationId).toBe('viridian_gym');
    expect(w.save.visitedLocations).toContain('saffron_gym');
  });

  it('태초마을에서 21번수로로 홍련섬에 도착해도 포켓몬저택으로 안내한다', () => {
    const w = world();
    const path = kanto.journey.itinerary;
    for (const id of path.slice(1, path.indexOf('safari_secret_house') + 1)) expect(move(w, id).ok).toBe(true);
    for (let i = 0; i < 100 && w.save.locationId !== 'pallet_town'; i++) {
      const next = nextHopTo(w, 'pallet_town');
      expect(next).not.toBeNull();
      expect(move(w, next!.id).ok).toBe(true);
    }
    expect(w.save.locationId).toBe('pallet_town');
    expect(w.save.visitedLocations).not.toContain('cinnabar_island');
    expect(move(w, 'route21').ok).toBe(true);
    expect(nextJourneyStop(w)?.id).toBe('cinnabar_island');
    expect(move(w, 'cinnabar_island').ok).toBe(true);
    expect(nextJourneyStop(w)?.id).toBe('pokemon_mansion_1f');
  });

  it('기존 단계 저장을 원래 사냥터와 현재 콘텐츠 팩으로 이관하고 스냅샷은 이어간다', () => {
    const w = world();
    move(w, 'route1');
    spawnOne(w);
    const { locationId: _id, visitedLocations: _visits, itineraryIndex: _cursor, ...legacy } = toSave(w, 1234);
    const save = parseSave({ ...legacy, pack: 'placeholder' });
    const restored = world(save);
    expect(restored.save).toMatchObject({ locationId: 'route1', pack: 'kanto' });
    expect(restored.units).toEqual(w.units);
    expect(nextJourneyStop(restored)?.id).toBe('viridian_city');

    const cave = world(parseSave({ ...legacy, stage: 15, field: undefined }));
    expect(cave.save.locationId).toBe('mt_moon_b1f');
    expect(cave.save.visitedLocations).toContain('pallet_town');
  });

  it('보스는 지정 장소에서만 시작하며 전투 중에는 이동할 수 없다', () => {
    const w = world();
    w.save.stage = 10;
    w.save.stageCaptures = 10;
    expect(apply(w, { type: 'challengeBoss' }, 0)).toEqual({ ok: false, reason: 'bossLocation' });
    w.save.locationId = bossLocation(w).id;
    expect(apply(w, { type: 'challengeBoss' }, 0).ok).toBe(true);
    expect(move(w, 'route2_north')).toEqual({ ok: false, reason: 'inBoss' });
    const b = w.units.find((u) => u.side === 'boss')!;
    const ally = w.units[0]!;
    b.x = ally.x;
    b.y = ally.y;
    w.boss!.attackMs = 0;
    tick(w, 100, 100);
    const moveId = w.px.species.get(b.speciesId)!.moves[0];
    expect(w.px.moves.has(moveId)).toBe(true);
    expect(drainEvents(w)).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'cast', src: b.uid, moveId }),
      expect.objectContaining({ t: 'hit', src: b.uid, moveId }),
    ]));
    endBoss(w, true);
    expect(w.save).toMatchObject({ stage: 11, locationId: 'viridian_forest' });
    expect(drainEvents(w).some((e) => e.t === 'habitatChange')).toBe(false);
  });
});
