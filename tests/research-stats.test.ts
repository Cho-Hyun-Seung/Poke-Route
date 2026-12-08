import { describe, expect, it } from 'vitest';
import { bossTick, startBoss } from '../src/core/boss';
import { computeDamage } from '../src/core/combat';
import { allyMaxHp, allyOffense, researchStatMultiplier } from '../src/core/formulas';
import { allyBasicDps } from '../src/core/offline';
import { refreshResearch } from '../src/core/research';
import { parseSave } from '../src/core/save';
import { makeTrainerPokemon, resetField } from '../src/core/state';
import type { ResearchState } from '../src/core/types';
import { apply, toSave } from '../src/core/world';
import { addWild, legacySave, sp, stubRng, world } from './helpers';

function field(stacks: ResearchState['typeStacks']) {
  const save = legacySave();
  for (const id of ['k010', 'k133']) {
    save.dex.push(id);
    save.owned[id] = { level: 25, xp: 0, itemId: null };
  }
  const w = world(save);
  refreshResearch(w);
  w.save.research!.typeStacks = stacks;
  resetField(w);
  return w;
}

describe('특별 관찰의 타입별 영구 능력치', () => {
  it('복합 타입의 중첩을 합산해 HP, 두 공격과 행동 속도를 갱신한다', () => {
    const normal = field({});
    const boosted = field({ normal: 2, flying: 1, rock: 4 });
    const base = normal.units[0]!;
    const ally = boosted.units[0]!;
    expect(researchStatMultiplier(boosted.save, sp('k016'))).toBe(1.03);
    expect(researchStatMultiplier(boosted.save, sp('k019'))).toBe(1.02);
    expect(researchStatMultiplier(boosted.save, sp('k010'))).toBe(1);
    expect(ally.maxHp).toBe(allyMaxHp(ally.level, sp('k016'), 1.03));
    expect(ally.atk).toBeCloseTo(base.atk * 1.03);
    expect(ally.spAtk).toBeCloseTo(base.spAtk * 1.03);
    expect(ally.attackIntervalMs).toBeCloseTo(base.attackIntervalMs / 1.03);
    expect(ally.moveSpeed).toBeCloseTo(base.moveSpeed * 1.03);
    expect(addWild(boosted, 'k016')).toEqual(addWild(normal, 'k016'));
    expect(makeTrainerPokemon(boosted, 'k016', 25)).toEqual(makeTrainerPokemon(normal, 'k016', 25));

    // 한 틱 단위의 쿨타임·정수 피해가 달라질 만큼 올려 시뮬레이터 선택 점수까지 확인한다.
    boosted.save.research!.typeStacks.flying = 50;
    const dps = (w: typeof normal) => allyBasicDps(w.px, w.save, 'k016', sp('k010'));
    expect(dps(boosted)).toBeGreaterThan(dps(normal));
  });

  it('일반·특수 기술을 쓸 때 아군의 방어·특방에 각각 적용하고 보스 범위 공격에도 반영한다', () => {
    const normal = field({});
    const boosted = field({ flying: 50 });
    for (const move of ['scratch', 'ember']) {
      const hit = (w: typeof normal) => {
        const enemy = makeTrainerPokemon(w, 'k004', 30);
        stubRng(w, [0.5]);
        return computeDamage(w, enemy, w.units[0]!, w.px.moves.get(move)!).dmg;
      };
      expect(hit(boosted)).toBeLessThan(hit(normal));
    }
    const bossHit = (w: typeof normal) => {
      w.save.stage = 10;
      w.save.stageCaptures = 10;
      w.save.locationId = 'viridian_forest';
      expect(startBoss(w).ok).toBe(true);
      const boss = w.units.find((u) => u.side === 'boss')!;
      const ally = w.units[0]!;
      ally.x = boss.x;
      ally.y = boss.y;
      const hp = ally.hp;
      w.boss!.attackMs = 0;
      bossTick(w, 100);
      return hp - ally.hp;
    };
    expect(bossHit(boosted)).toBeLessThan(bossHit(normal));
  });

  it('진화한 종의 타입으로 다시 계산하고 저장·복원 또는 재편성해도 강화가 한 번만 반영된다', () => {
    const w = field({ normal: 2, water: 5 });
    w.save.items.water_stone = 1;
    expect(apply(w, { type: 'setParty', slot: 2, speciesId: 'k133' }, w.now).ok).toBe(true);
    const eevee = w.units.find((u) => u.speciesId === 'k133')!;
    expect(eevee.atk).toBeCloseTo(allyOffense(25, sp('k133').base.atk) * 1.02);
    expect(apply(w, { type: 'evolve', speciesId: 'k133', itemId: 'water_stone' }, w.now).ok).toBe(true);
    const evolved = w.units.find((u) => u.speciesId === 'k134')!;
    expect(evolved.spAtk).toBeCloseTo(allyOffense(25, sp('k134').base.spAtk) * 1.05);
    evolved.hp -= 1.25;
    const save = parseSave(toSave(w, w.now))!;
    expect(world(save).units.find((u) => u.speciesId === 'k134')).toEqual(evolved);
    delete save.field;
    const fresh = world(save).units.find((u) => u.speciesId === 'k134')!;
    expect(fresh.maxHp).toBe(evolved.maxHp);
    expect(fresh.spAtk).toBe(evolved.spAtk);
    expect(fresh.attackIntervalMs).toBe(evolved.attackIntervalMs);
  });
});
