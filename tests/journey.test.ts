import { describe, expect, it } from 'vitest';
import { bossLocation, currentLocation, nextJourneyStop, travelOptions } from '../src/core/journey';
import { endBoss } from '../src/core/boss';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import { apply, applyOffline, drainEvents, tick, toSave, type World } from '../src/core/world';
import { world } from './helpers';
import { advanceAfterCapture } from '../src/core/progression';
import { BALANCE } from '../src/config/balance';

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
    expect(move(w, 'indigo_plateau')).toEqual({ ok: false, reason: 'routeLocked' });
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
    expect(move(w, 'pallet_town').ok).toBe(true);
    expect(w.units.every((u) => u.side === 'ally')).toBe(true);
    expect(w.focus).toBeNull();
    expect(w.units[0]).toMatchObject({ hp: ally.maxHp - 1, pp: 0 });
    expect(w.save.stage).toBe(1);
    expect(move(w, 'route2_south')).toEqual({ ok: false, reason: 'routeLocked' });
    expect(travelOptions(w).find(({ location }) => location.id === 'route2_south')).toMatchObject({ reachable: false, location: { unlockStage: 3 } });
    expect(move(w, 'route1').ok).toBe(true);
    expect(w.save.visitedLocations.filter((id) => id === 'route1')).toHaveLength(1);
  });

  it('해당 구간에서 단계를 채워야 다음 구간이 열리고 이전 도로에 돌아가도 진행도가 보존된다', () => {
    const w = world();
    const captures = (count: number) => {
      for (let i = 0; i < count; i++) advanceAfterCapture(w.save, w.px, w.events);
    };
    expect(move(w, 'route1').ok).toBe(true);
    captures(2 * BALANCE.STAGE_CAPTURES - 1);
    expect(move(w, 'route2_south').ok).toBe(false);
    captures(1);
    expect(w.save.stage).toBe(3);
    expect(nextJourneyStop(w)?.id).toBe('route2_south');
    captures(10);
    expect(w.save.stageCaptures).toBe(0);
    expect(move(w, 'route2_south').ok).toBe(true);
    captures(4);
    expect(move(w, 'route1').ok).toBe(true);
    captures(10);
    expect(w.save.stageCaptures).toBe(4);
    expect(move(w, 'route2_south').ok).toBe(true);
    captures(2 * BALANCE.STAGE_CAPTURES - 4);
    expect(move(w, 'viridian_forest').ok).toBe(true);
    expect(w.save.visitedLocations).toEqual(['pallet_town', 'route1', 'route2_south', 'viridian_forest']);
  });

  it('먼 목적지의 선물은 첫 도착에만 지급하고 현재 위치와 없는 장소는 거절한다', () => {
    const w = world();
    w.save.stage = w.save.maxStage = 27;
    w.save.locationId = 'lavender_town';
    expect(move(w, 'celadon_mansion')).toEqual({ ok: true });
    expect(w.save.owned.k133?.level).toBe(25);
    expect(w.save.visitedLocations).not.toContain('celadon_city');
    expect(drainEvents(w).map((e) => e.t)).toEqual(['habitatChange', 'gift']);
    const snapshot = toSave(w, w.now);
    for (const id of ['celadon_mansion', 'missing']) expect(move(w, id)).toMatchObject({ ok: false });
    expect(toSave(w, w.now)).toEqual(snapshot);
    expect(move(w, 'lavender_town').ok).toBe(true);
    expect(move(w, 'celadon_mansion').ok).toBe(true);
    expect(drainEvents(w).filter((e) => e.t === 'gift')).toHaveLength(0);
  });

  it('구간별 사냥과 10·20·30단계 보스전으로 리그에 도착하며, 지도 표시와 실제 이동 조건이 같다', () => {
    const w = world();
    for (let stage = 1; stage <= 30; stage++) {
      expect(w.save.stage).toBe(stage);
      const next = nextJourneyStop(w);
      if (next) expect(move(w, next.id).ok).toBe(true);
      expect(currentLocation(w).slots.length).toBeGreaterThan(0);
      for (const option of travelOptions(w)) {
        expect(option.reachable).toBe(option.location.unlockStage <= stage && option.location.id !== 'indigo_plateau');
      }
      for (let i = 0; i < BALANCE.STAGE_CAPTURES; i++) advanceAfterCapture(w.save, w.px, w.events);
      if (stage % 10 === 0) {
        expect(move(w, 'indigo_plateau').ok).toBe(false);
        const site = bossLocation(w).id;
        if (w.save.locationId !== site) expect(move(w, site).ok).toBe(true);
        expect(apply(w, { type: 'challengeBoss' }, w.now).ok).toBe(true);
        endBoss(w, true);
      }
    }
    expect(w.save.gymBadges).toEqual([]);
    expect(nextJourneyStop(w)?.id).toBe('indigo_plateau');
    expect(move(w, 'indigo_plateau').ok).toBe(true);
    expect(w.completed).toBe(true);
    expect(nextJourneyStop(w)).toBeNull();
    expect(drainEvents(w).filter((event) => event.t === 'complete')).toHaveLength(1);
    expect(world(parseSave(toSave(w, w.now))).completed).toBe(true);
  });

  it('단계보다 앞선 구버전 방문지를 보존하고 과거 일방통행 턱과 건너뛴 마을에도 양방향으로 이동한다', () => {
    const s = world().save;
    s.locationId = 'route4_east';
    s.visitedLocations = ['pallet_town', 'route4_east'];
    let w = world(parseSave(s));
    for (const id of ['route4_ledge', 'viridian_city', 'pallet_town']) expect(move(w, id).ok).toBe(true);
    w = world(parseSave(toSave(w, w.now)));
    expect(move(w, 'route4_east').ok).toBe(true);
    expect(move(w, 'rock_tunnel_1f').ok).toBe(false);
    expect(w.save.visitedLocations).not.toContain('pewter_gym');
    expect(w.save.stage).toBe(1);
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
    expect(nextJourneyStop(restored)).toBeNull();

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
