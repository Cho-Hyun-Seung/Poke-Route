import { describe, expect, it } from 'vitest';
import { allyTick } from '../src/core/ai';
import { castMove, tickStatuses } from '../src/core/combat';
import { attackIntervalMs, moveDurationMs } from '../src/core/formulas';
import { movePp, regenPp, tickMoveCooldowns } from '../src/core/moveset';
import { parseSave } from '../src/core/save';
import { apply, toSave } from '../src/core/world';
import { moveCooldown } from '../src/ui/moveCooldown';
import { addWild, kanto, placeholder, sp, world } from './helpers';

describe('기술별 재사용 시간', () => {
  it('각 포켓몬이 배우는 기술은 기본 스피드에서 서로 다른 재사용 시간을 갖는다', () => {
    for (const pack of [kanto, placeholder]) {
      const moves = new Map(pack.moves.map((move) => [move.id, move]));
      for (const species of pack.species) {
        const interval = attackIntervalMs(species);
        const durations = species.moves.map((id) => moveDurationMs(moves.get(id)!, interval));
        expect(new Set(durations).size, species.id).toBe(durations.length);
      }
    }
  });

  it('자동 시전은 쓴 기술만 대기시키고 다른 기술은 독립적으로 시전·재사용한다', () => {
    const w = world();
    const u = w.units[1]!;
    const species = sp(u.speciesId);
    w.save.owned[u.speciesId]!.level = u.level = 20;
    const ids = ['hyper_fang', 'quick_attack', 'tackle'];
    apply(w, { type: 'setAllowedMoves', speciesId: u.speciesId, moveIds: ids }, w.now);
    const target = addWild(w, 'k016', 3, u.x, u.y);
    target.hp = target.maxHp = 10000;
    const fast = w.px.moves.get('quick_attack')!;
    const slow = w.px.moves.get('hyper_fang')!;
    const fastMs = moveDurationMs(fast, u.attackIntervalMs);
    const slowMs = moveDurationMs(slow, u.attackIntervalMs);
    const casts: Array<[number, string]> = [];
    for (let t = 0; t <= slowMs; t += 100) {
      allyTick(w, u, 100);
      for (const e of w.events.splice(0)) if (e.t === 'cast') casts.push([t, e.moveId]);
      if (t === 0) {
        expect(moveCooldown(w, u, species, fast).state).toBe('ready');
        expect(moveCooldown(w, u, species, slow).progress).toBe(0);
      }
    }
    expect(casts.slice(0, 3)).toEqual([[0, slow.id], [100, fast.id], [200, 'tackle']]);
    expect(casts.filter(([, id]) => id === fast.id).slice(0, 2)).toEqual([[100, fast.id], [100 + fastMs, fast.id]]);
    expect(casts.filter(([, id]) => id === slow.id)).toEqual([[0, slow.id], [slowMs, slow.id]]);
  });

  it('금지·재허용, 마비 해제, 저장 복귀에도 시전 당시 기술의 남은 시간과 비율을 유지한다', () => {
    const w = world();
    const u = w.units[1]!;
    const species = sp(u.speciesId);
    const move = w.px.moves.get(species.moves[0])!;
    u.statuses = [{ kind: 'paralyze', remainingMs: 100 }];
    castMove(w, u, move, addWild(w, 'k016'), false);
    apply(w, { type: 'setAllowedMoves', speciesId: u.speciesId, moveIds: [] }, w.now);
    const duration = u.moveCooldowns![move.id]!.durationMs;
    tickMoveCooldowns(u, duration / 2);
    tickStatuses(u, 100);
    apply(w, { type: 'setAllowedMoves', speciesId: u.speciesId, moveIds: [move.id] }, w.now);
    const restored = world(parseSave(toSave(w, w.now)));
    expect(moveCooldown(restored, restored.units[1]!, species, move).progress).toBe(0.5);
    tickMoveCooldowns(u, duration / 2);
    expect(moveCooldown(w, u, species, move).state).toBe('ready');
  });

  it('재사용 시간이 끝난 기술에만 남은 PP 충전 대기를 표시한다', () => {
    const w = world();
    const u = w.units[1]!;
    const species = sp(u.speciesId);
    u.level = 30;
    u.pp = 0;
    u.itemId = 'pp_regen';
    const move = w.px.moves.get(species.moves[1])!;
    u.ppTimerMs = move.ppRegenSec * 1000 * 0.7 - 400;
    u.moveCooldowns = { [move.id]: { remainingMs: 200, durationMs: 800 } };
    expect(moveCooldown(w, u, species, move).label).toBe('0.2초');
    expect(moveCooldown(w, u, species, w.px.moves.get(species.moves[0])!).state).toBe('ready');
    tickMoveCooldowns(u, 200);
    regenPp(w.px, species, u, 200, 0.7);
    expect(moveCooldown(w, u, species, move).label).toBe('PP 0.2초');
    regenPp(w.px, species, u, 200, 0.7);
    expect(moveCooldown(w, u, species, move).state).toBe('ready');
  });

  it('전기쇼크는 피카츄의 기본기와 쥬피썬더의 선택 기술 양쪽에서 자동 시전된다', () => {
    for (const id of ['k025', 'k135']) {
      const w = world();
      w.save.owned[id] = { level: 30, xp: 0, itemId: null, allowedMoves: ['thunder_shock'] };
      apply(w, { type: 'setParty', slot: 2, speciesId: id }, w.now);
      const caster = w.units.find((u) => u.slot === 2)!;
      const move = w.px.moves.get('thunder_shock')!;
      addWild(w, 'k016', 3, caster.x, caster.y);
      allyTick(w, caster, 100);
      expect(moveCooldown(w, caster, sp(id), move).state).toBe('waiting');
      expect(movePp(sp(id), caster, move)).toBe(id === 'k025' ? Infinity : move.maxPp - 1);
    }
  });

  it('구버전 저장에 남은 공용 대기는 한 번만 이행한다', () => {
    const saved = toSave(world(), 0);
    const old = saved.field!.units[1]!;
    old.attackCooldownMs = 400;
    old.cooldownDurationMs = 1000;
    const restored = world(parseSave(saved));
    const u = restored.units[1]!;
    for (const id of sp(u.speciesId).moves) expect(u.moveCooldowns?.[id]).toEqual({ remainingMs: 400, durationMs: 1000 });
    tickMoveCooldowns(u, 400);
    const again = world(parseSave(toSave(restored, 400)));
    expect(again.units[1]!.moveCooldowns).toEqual({});
  });
});
