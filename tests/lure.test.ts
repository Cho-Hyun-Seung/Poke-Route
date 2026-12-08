import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { effectiveSlots, lureTypesAt } from '../src/core/environment';
import { currentLocation } from '../src/core/journey';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import type { Command, TypeName } from '../src/core/types';
import { apply, applyOffline, tick, toSave, type World } from '../src/core/world';
import { stubRng, world } from './helpers';

function travel(w: World, locationId: string): void {
  expect(apply(w, { type: 'travel', locationId }, w.now).ok).toBe(true);
}

function onRoute1() {
  const w = world();
  w.save.bosses.b2.caught = true;
  w.save.coins = B.ENCOUNTER_COST.type_lure * 2;
  travel(w, 'route1');
  return w;
}

const buy: Command = { type: 'buyEncounterItem', item: 'type_lure' };
function use(targetType?: TypeName): Command {
  return { type: 'useEncounterItem', item: 'type_lure', targetType };
}

function buyAndUse(w: World) {
  expect(apply(w, buy, w.now)).toEqual({ ok: true });
  expect(apply(w, use('flying'), w.now)).toEqual({ ok: true });
}

function expectRejected(w: World, command: Command, reason: string): void {
  const before = toSave(w, w.now);
  expect(apply(w, command, w.now)).toEqual({ ok: false, reason });
  expect(toSave(w, w.now)).toEqual(before);
}

describe('타입 미끼', () => {
  it('두 번째 보스 포획 후 마을에서 구매하고 서식지에서 타입을 골라 한 개씩 사용한다', () => {
    const w = onRoute1();
    travel(w, 'pallet_town');
    expectRejected(w, use('flying'), 'noStock');
    w.save.bosses.b2.caught = false;
    expectRejected(w, buy, 'locked');
    w.save.bosses.b2.caught = true;
    w.save.coins = B.ENCOUNTER_COST.type_lure - 1;
    expectRejected(w, buy, 'coins');
    w.save.coins = B.ENCOUNTER_COST.type_lure * 2;
    expect(apply(w, buy, w.now)).toEqual({ ok: true });
    expect(w.save.items.type_lure).toBe(1);
    expect(w.save.lure).toBeUndefined();
    expectRejected(w, use('flying'), 'lureHabitat');
    travel(w, 'route1');
    expect(lureTypesAt(w.px, currentLocation(w))).toEqual(['normal', 'flying', 'poison']);
    expectRejected(w, use(), 'lureHabitat');
    expectRejected(w, use('water'), 'lureHabitat');
    expect(apply(w, use('flying'), w.now)).toEqual({ ok: true });
    expect(w.save).toMatchObject({ coins: B.ENCOUNTER_COST.type_lure, items: { type_lure: 0 }, lure: { type: 'flying', remaining: B.LURE_ENCOUNTERS } });
    expect(apply(w, buy, w.now)).toEqual({ ok: true });
    expectRejected(w, use('flying'), 'lureActive');
  });

  it('비행 미끼는 구구와 깨비참의 두 번째 타입을 인식해 해당 슬롯을 3배로 만든다', () => {
    const w = onRoute1();
    const route = currentLocation(w);
    const env = { time: 'evening', weather: 'rain' } as const;
    const base = effectiveSlots(w.px, route, env);
    const lured = effectiveSlots(w.px, route, env, 'flying');
    expect(lured).toEqual(base.map((slot) => ({
      ...slot, weight: ['k016', 'k021'].includes(slot.speciesId) ? slot.weight * 3 : slot.weight,
    })));
    // 1번도로 아침의 같은 추첨값은 미끼 사용 전엔 꼬렛, 사용 후엔 구구에 해당한다.
    stubRng(w, [0.47]);
    spawnOne(w);
    expect(w.units.at(-1)?.speciesId).toBe('k019');
    buyAndUse(w);
    stubRng(w, [0.47]);
    spawnOne(w);
    expect(w.units.at(-1)?.speciesId).toBe('k016');
  });

  it('마을과 비행 타입이 없는 숲에서는 잔여 횟수를 보존한다', () => {
    const w = onRoute1();
    buyAndUse(w);
    w.save.stage = w.save.maxStage = 11;
    for (const id of ['viridian_city', 'viridian_forest', 'mt_moon_1f']) {
      travel(w, id);
      if (id === 'viridian_city' || id === 'viridian_forest') {
        spawnOne(w);
        expect(w.units.some((u) => u.side === 'wild')).toBe(id !== 'viridian_city');
        expect(w.save.lure?.remaining).toBe(B.LURE_ENCOUNTERS);
      }
    }
    spawnOne(w);
    expect(w.save.lure?.remaining).toBe(B.LURE_ENCOUNTERS - 1);
  });

  it('효과가 적용되는 출현 20회에는 다른 타입이 뽑힌 경우도 포함하며, 소진 후 다시 살 수 있다', () => {
    const w = onRoute1();
    buyAndUse(w);
    for (let count = 1; count < B.LURE_ENCOUNTERS; count++) {
      stubRng(w, [0.99]);
      spawnOne(w);
      expect(w.units.at(-1)?.speciesId).toBe('k029');
      expect(w.save.lure?.remaining).toBe(B.LURE_ENCOUNTERS - count);
    }
    spawnOne(w);
    expect(w.save.lure).toBeUndefined();
    stubRng(w, [0.47]);
    spawnOne(w);
    expect(w.units.at(-1)?.speciesId).toBe('k019');
    buyAndUse(w);
    expect(w.save).toMatchObject({ coins: 0, lure: { type: 'flying', remaining: B.LURE_ENCOUNTERS } });
  });

  it('구매 직후 저장해도 온라인과 오프라인의 스폰, 남은 횟수, 소진 후 난수 상태가 일치한다', () => {
    const online = onRoute1();
    buyAndUse(online);
    const save = toSave(online, online.now);
    const parsed = parseSave(JSON.parse(JSON.stringify(save)));
    expect(parsed).not.toBeNull();
    const closed = world(parsed, 999);
    expect(toSave(closed, closed.now)).toEqual(save);
    function compareProgress(end: number): void {
      while (online.now < end) {
        tick(online, B.TICK_MS, online.now + B.TICK_MS);
        online.events.length = 0;
      }
      applyOffline(closed, end);
      expect(toSave(closed, end)).toEqual(toSave(online, end));
    }
    compareProgress(5_000);
    expect(closed.save.lure!.remaining).toBeGreaterThan(0);
    expect(closed.save.lure!.remaining).toBeLessThan(B.LURE_ENCOUNTERS);
    compareProgress(600_000);
    expect(closed.save.lure).toBeUndefined();
  });
});
