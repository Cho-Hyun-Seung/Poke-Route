import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { effectiveSlots, environmentAt } from '../src/core/environment';
import { currentLocation } from '../src/core/journey';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import type { Command, IncenseId } from '../src/core/types';
import { apply, applyOffline, tick, toSave, type World } from '../src/core/world';
import { stubRng, world } from './helpers';

function buyAndUse(w: World, item: IncenseId) {
  expect(apply(w, { type: 'buyEncounterItem', item }, w.now)).toEqual({ ok: true });
  expect(apply(w, { type: 'useEncounterItem', item }, w.now)).toEqual({ ok: true });
}

describe('시간제 조우 아이템', () => {
  it('마을에서 구입해 보관하고, 사용할 때 한 개를 소비하며 중첩 사용은 지속 시간을 연장한다', () => {
    const w = world();
    const buy = { type: 'buyEncounterItem', item: 'rare_incense' } as const;
    const use = { type: 'useEncounterItem', item: 'rare_incense' } as const;
    w.save.coins = B.ENCOUNTER_COST.rare_incense - 1;
    const before = toSave(w, w.now);
    expect(apply(w, buy, w.now)).toEqual({ ok: false, reason: 'coins' });
    expect(apply(w, use, w.now)).toEqual({ ok: false, reason: 'noStock' });
    expect(toSave(w, w.now)).toEqual(before);

    w.save.coins = 2 * B.ENCOUNTER_COST.rare_incense + B.ENCOUNTER_COST.shiny_incense;
    expect(apply(w, buy, w.now).ok).toBe(true);
    expect(w.save.items.rare_incense).toBe(1);
    expect(w.save.encounterBoosts?.rare_incense).toBeUndefined();
    const restored = world(parseSave(toSave(w, 10_000))!);
    expect(apply(restored, use, restored.now).ok).toBe(true);
    const until = restored.now + B.INCENSE_DURATION_MS;
    buyAndUse(restored, 'shiny_incense');
    expect(restored.save.encounterBoosts).toEqual({ rare_incense: until, shiny_incense: until });
    expect(apply(restored, buy, restored.now + 200).ok).toBe(true);
    expect(apply(restored, use, restored.now).ok).toBe(true);
    expect(restored.save).toMatchObject({ coins: 0, items: { rare_incense: 0, shiny_incense: 0 },
      encounterBoosts: { rare_incense: until + B.INCENSE_DURATION_MS, shiny_incense: until } });
    restored.save.items.shiny_incense = 1;
    expect(apply(restored, { type: 'useEncounterItem', item: 'shiny_incense' }, until + 3_000).ok).toBe(true);
    expect(restored.save.encounterBoosts!.shiny_incense).toBe(until + 3_000 + B.INCENSE_DURATION_MS);
  });

  it.each(['rare_incense', 'shiny_incense'] as const)('%s 일괄 사용은 선택한 수량만큼 시간을 더하고 저장 후 이어진다', (item) => {
    const w = world();
    w.save.items[item] = 110;
    const start = 50_000;
    w.save.encounterBoosts = { [item]: start - 1 };
    const use = (quantity: 10 | 100, now: number) => apply(w, { type: 'useEncounterItem', item, quantity }, now);
    expect(use(10, start)).toEqual({ ok: true });
    expect(w.save.items[item]).toBe(100);
    expect(w.save.encounterBoosts[item]).toBe(start + 10 * B.INCENSE_DURATION_MS);
    expect(use(100, start + 3_000)).toEqual({ ok: true });
    const end = start + 110 * B.INCENSE_DURATION_MS;
    expect(w.save.encounterBoosts).toEqual({ [item]: end });
    expect(w.save.items[item]).toBe(0);
    expect(use(10, w.now)).toMatchObject({ reason: 'noStock' });
    const restored = world(parseSave(toSave(w, w.now)));
    expect(restored.save.encounterBoosts).toEqual({ [item]: end });
    expect(restored.save.items[item]).toBe(0);
  });

  it('재고 부족이나 지원하지 않는 일괄 수량은 재고와 효과를 바꾸지 않는다', () => {
    const w = world();
    w.save.items.rare_incense = 99;
    w.save.items.type_lure = 100;
    const before = toSave(w, w.now);
    expect(apply(w, { type: 'useEncounterItem', item: 'rare_incense', quantity: 100 }, w.now)).toMatchObject({ reason: 'noStock' });
    for (const quantity of [0, -1, 1.5, 11]) {
      const command = { type: 'useEncounterItem', item: 'rare_incense', quantity } as Command;
      expect(apply(w, command, w.now)).toMatchObject({ reason: 'invalidQuantity' });
    }
    const bulkLure = { type: 'useEncounterItem', item: 'type_lure', targetType: 'flying', quantity: 10 } as unknown as Command;
    expect(apply(w, bulkLure, w.now)).toMatchObject({ reason: 'invalidQuantity' });
    expect(toSave(w, w.now)).toEqual(before);
  });

  it('두 향로와 타입 미끼는 동시에 작용하고, 만료 시각부터 새 야생만 기본 추첨으로 돌아간다', () => {
    const w = world();
    w.save.locationId = 'route1';
    w.save.coins = B.ENCOUNTER_COST.rare_incense + B.ENCOUNTER_COST.shiny_incense;
    const location = currentLocation(w);
    const env = environmentAt(w.save.worldStartedAt, w.now);
    const base = effectiveSlots(w.px, location, env);
    const lured = effectiveSlots(w.px, location, env, 'poison', B.RARE_WEIGHT_MULT);
    for (const [i, slot] of base.entries()) {
      const sp = w.px.species.get(slot.speciesId)!;
      const rare = sp.rarity === 'rare' ? B.RARE_WEIGHT_MULT : 1;
      const poison = sp.types.includes('poison') ? B.LURE_WEIGHT_MULT : 1;
      expect(lured[i]!.weight).toBeCloseTo(slot.weight * rare * poison);
    }
    const spawn = (roll: number, speciesRoll = 0.92) => {
      stubRng(w, [speciesRoll, 0.5, 0.5, 0.5, 0.5, roll]);
      spawnOne(w);
      return w.units.at(-1)!;
    };
    const shinyRoll = (B.SHINY_CHANCE_MULT - 0.01) / B.SHINY_ODDS;
    const original = spawn(shinyRoll);
    expect(original.rarity).not.toBe('rare');
    expect(original.shiny).toBeUndefined();
    buyAndUse(w, 'rare_incense');
    buyAndUse(w, 'shiny_incense');
    w.now = B.INCENSE_DURATION_MS - 1;
    expect(spawn(shinyRoll)).toMatchObject({ rarity: 'rare', shiny: true });
    expect(spawn(B.SHINY_CHANCE_MULT / B.SHINY_ODDS).shiny).toBeUndefined();
    w.save.items.type_lure = 1;
    expect(apply(w, { type: 'useEncounterItem', item: 'type_lure', targetType: 'poison' }, w.now).ok).toBe(true);
    expect(spawn(shinyRoll, 0.8)).toMatchObject({ rarity: 'rare', shiny: true });
    expect(w.save.lure?.remaining).toBe(B.LURE_ENCOUNTERS - 1);
    expect(original.shiny).toBeUndefined();
    w.now = B.INCENSE_DURATION_MS;
    const expired = spawn(shinyRoll, 0.8);
    expect(expired.rarity).not.toBe('rare');
    expect(expired.shiny).toBeUndefined();
  });

  it('향로 만료 경계를 넘는 재접속에서 온라인과 동일한 야생·난수 상태를 복원한다', () => {
    const w = world();
    w.save.locationId = 'route1';
    w.save.coins = B.ENCOUNTER_COST.rare_incense + B.ENCOUNTER_COST.shiny_incense;
    buyAndUse(w, 'rare_incense');
    buyAndUse(w, 'shiny_incense');
    const start = B.INCENSE_DURATION_MS - 5_000;
    const save = parseSave(toSave(w, start))!;
    expect(save.encounterBoosts).toEqual(w.save.encounterBoosts);
    const online = world(save);
    const closed = world(save);
    for (const end of [B.INCENSE_DURATION_MS - 500, B.INCENSE_DURATION_MS + 5_000]) {
      while (online.now < end) {
        tick(online, B.TICK_MS, online.now + B.TICK_MS);
        online.events.length = 0;
      }
      applyOffline(closed, end);
      expect(toSave(closed, end)).toEqual(toSave(online, end));
    }
  });
});
