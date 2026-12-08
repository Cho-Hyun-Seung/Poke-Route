import { describe, expect, it } from 'vitest';
import { bossTick, startBoss } from '../src/core/boss';
import { bossLocation } from '../src/core/journey';
import { allyTick, chooseMove } from '../src/core/ai';
import { castMove, computeDamage, statFactor, tickStatuses } from '../src/core/combat';
import { learnedMoves, movePp, selectedMoves } from '../src/core/moveset';
import { getMove } from '../src/core/pack';
import { parseSave } from '../src/core/save';
import { makeAlly } from '../src/core/state';
import { apply, applyOffline, drainEvents, tick, toSave } from '../src/core/world';
import { addWild, px, sp, stubRng, world } from './helpers';

type World = ReturnType<typeof world>;
const select = (w: World, speciesId: string, ...moveIds: string[]) => apply(w, { type: 'setAllowedMoves', speciesId, moveIds }, w.now);
const manual = (w: World, slot: 0 | 1 | 2, moveId?: string) => apply(w, { type: 'useSkill', slot, moveId }, w.now);

function extraAlly(w: World, id: string) {
  w.save.owned[id] = { level: 30, xp: 0, itemId: null };
  w.save.party[2] = id;
  const ally = makeAlly(w, 2, id, true);
  w.units.push(ally);
  return ally;
}

describe('포켓몬별 허용 기술', () => {
  it('습득한 기술과 출전 시계 목록은 현재 레벨에서 실제로 개방된 기술만 포함한다', () => {
    const rattata = sp('k019');
    const configured = ['hyper_fang', 'quick_attack', 'tackle'];
    expect(learnedMoves(rattata, 0)).toEqual([]);
    expect(learnedMoves(rattata, 1)).toEqual(['tackle', 'tail_whip']);
    expect(learnedMoves(rattata, 9, configured)).toEqual(['quick_attack', 'tackle']);
    expect(learnedMoves(rattata, 10, configured)).toEqual(configured);
  });

  it('기본기를 포함해 0~3개, 중복·미보유·다른 종 기술 거부, 기존 저장 기본값 유지', () => {
    const w = world();
    expect(selectedMoves(sp('k019'), w.save.owned.k019)).toEqual(['tackle', 'hyper_fang']);
    expect(select(w, 'k019', 'quick_attack', 'tackle', 'tail_whip')).toEqual({ ok: true });
    const before = toSave(w, w.now);
    expect(select(w, 'k019', ...sp('k019').moves)).toEqual({ ok: false, reason: 'moveLimit' });
    expect(select(w, 'k019', 'tackle', 'tackle')).toEqual({ ok: false, reason: 'invalidMove' });
    expect(select(w, 'k019', 'gust')).toEqual({ ok: false, reason: 'invalidMove' });
    expect(select(w, 'k035')).toEqual({ ok: false, reason: 'notOwned' });
    expect(toSave(w, w.now)).toEqual(before);
    expect(chooseMove(w, w.units[1]!, addWild(w, 'k016'))?.move.id).toBe('tail_whip');
    expect(select(w, 'k019')).toEqual({ ok: true });
    const u = w.units.find((a) => a.speciesId === 'k019')!;
    const restored = world(parseSave(toSave(w, 0)));
    expect(selectedMoves(sp('k019'), restored.save.owned.k019)).toEqual([]);
    const wild = addWild(restored, 'k016', 3, u.x, u.y);
    const ally = restored.units.find((a) => a.uid === u.uid)!;
    expect(chooseMove(restored, ally, wild)).toBeNull();
    allyTick(restored, ally, 100);
    expect(drainEvents(restored).some((e) => e.t === 'cast')).toBe(false);
  });

  it('이전 저장의 수동 예약과 꺼진 자동 설정은 첫 보스 전에도 시전에 영향을 주지 않는다', () => {
    const w = world();
    const u = extraAlly(w, 'k025');
    const raw = toSave(w, w.now);
    raw.autoSkill = false;
    Object.assign(raw.field!.units.find((unit) => unit.uid === u.uid)!, { queuedSkill: true, queuedMoveId: 'thunder_shock' });
    const restored = world(parseSave(raw)!);
    const ally = restored.units.find((unit) => unit.uid === u.uid)!;
    const target = addWild(restored, 'k019', 2, ally.x, ally.y);
    expect(restored.save.bosses.b1.caught).toBe(false);
    expect(manual(restored, 2, 'thunder_shock')).toEqual({ ok: false, reason: 'autoOnly' });
    expect(apply(restored, { type: 'toggleAutoSkill' }, restored.now)).toEqual({ ok: false, reason: 'autoOnly' });
    allyTick(restored, ally, 100);
    expect(target.statuses.some((s) => s.kind === 'paralyze')).toBe(true);
    expect(toSave(restored, restored.now).autoSkill).toBe(true);
  });

  it('꼬리흔들기는 시전자의 양쪽 32px에만 8초간 방어 하락, 자동 시전한 기술의 PP만 소모', () => {
    const w = world();
    const u = w.units.find((a) => a.slot === 1)!;
    u.x = 100;
    u.y = 120;
    const front = addWild(w, 'k016', 3, 128, 120);
    const behind = addWild(w, 'k016', 3, 68, 120);
    const outside = addWild(w, 'k016', 3, 135, 120);
    const primaryPp = u.pp;
    select(w, 'k019', 'tail_whip');
    w.focus = { wildId: front.uid, remainingMs: 2000 };
    expect(chooseMove(w, u, front)?.move.id).toBe('tail_whip');
    allyTick(w, u, 100);
    const casts = drainEvents(w);
    expect(casts.filter((e) => e.t === 'cast')).toEqual([{ t: 'cast', src: u.uid, dst: null, moveId: 'tail_whip' }]);
    expect(casts.filter((e) => e.t === 'modifier').map((e) => e.dst)).toEqual([front.uid, behind.uid]);
    expect(statFactor(outside, 'defense')).toBe(1);
    expect(statFactor(u, 'defense')).toBe(1);
    expect(u.pp).toBe(primaryPp);
    const m = getMove(px, 'tail_whip');
    expect(movePp(sp(u.speciesId), u, m)).toBe(m.maxPp - 1);
    select(w, u.speciesId);
    select(w, u.speciesId, m.id);
    const restored = world(parseSave(toSave(w, 0)));
    expect(movePp(sp(u.speciesId), restored.units.find((a) => a.uid === u.uid), m)).toBe(m.maxPp - 1);
    tickStatuses(front, 7_999);
    expect(statFactor(front, 'defense')).toBe(0.8);
    stubRng(w, [0.5, 0.5]);
    u.atk = 200;
    const dmg = () => computeDamage(w, u, front, getMove(px, 'tackle')).dmg;
    const weakened = dmg();
    tickStatuses(front, 1);
    expect(statFactor(front, 'defense')).toBe(1);
    expect(dmg()).toBeLessThan(weakened);
  });

  it('팀 버프는 거리와 무관하게 전원에게 적용하고 지친 아군과 적은 제외', () => {
    const w = world();
    const u = extraAlly(w, 'k074');
    const [far, resting] = w.units;
    far!.x = u.x + 150;
    resting!.state = 'rest';
    resting!.hp = 0;
    const enemy = addWild(w, 'k019', 2, far!.x, far!.y);
    select(w, u.speciesId, 'defense_curl');
    allyTick(w, u, 100);
    expect(w.events.filter((e) => e.t === 'modifier').map((e) => e.dst)).toEqual([far!.uid, u.uid]);
    expect([u, far!, resting!, enemy].map((a) => statFactor(a, 'defense'))).toEqual([1.25, 1.25, 1, 1]);
    expect(chooseMove(w, u, enemy)).toBeNull();
    const spent = u.actSeq;
    delete u.moveCooldowns?.defense_curl; // 쿨타임이 끝나도 기존 방어 상승이 남으면 재시전하지 않는다.
    allyTick(w, u, 100);
    expect(u.actSeq).toBe(spent);
    expect(statFactor(far!, 'defense')).toBe(1.25);
    tickStatuses(far!, 8_000);
    expect(statFactor(far!, 'defense')).toBe(1);
  });

  it('금지하면 조이기 후속 타격 즉시 취소, 재배치와 진화 후에도 선택 보존', () => {
    const w = world();
    const u = extraAlly(w, 'k095');
    const t = addWild(w, 'k016', 10, u.x + 8, u.y);
    select(w, u.speciesId, 'bind');
    stubRng(w, [0, 0, 0]);
    allyTick(w, u, 100);
    expect(u.bind).toBeTruthy();
    select(w, u.speciesId);
    expect(u.bind).toBeNull();
    const hp = t.hp;
    allyTick(w, u, 1000);
    expect(t.hp).toBe(hp);
    apply(w, { type: 'setParty', slot: 2, speciesId: null }, 0);
    apply(w, { type: 'setParty', slot: 2, speciesId: u.speciesId }, 0);
    expect(chooseMove(w, w.units.find((a) => a.slot === 2)!, t)).toBeNull();
    select(w, 'k019', 'tail_whip');
    w.save.owned.k019!.level = 20;
    expect(apply(w, { type: 'evolve', speciesId: 'k019' }, 0).ok).toBe(true);
    expect(w.save.owned.k020?.allowedMoves).toEqual(['tail_whip']);
  });

  it('허용 기술을 설정한 저장에서 오프라인 전투와 온라인 전투가 동일', () => {
    const w = world();
    apply(w, { type: 'travel', locationId: 'route1' }, 0);
    select(w, 'k016');
    select(w, 'k019', 'tail_whip');
    const u = w.units.find((a) => a.slot === 1)!;
    addWild(w, 'k016', 3, u.x + 4, u.y);
    const snap = parseSave(toSave(w, 0))!;
    const online = world(snap);
    const closed = world(snap);
    const moves = new Set<string>();
    for (let ms = 100; ms <= 30_000; ms += 100) {
      tick(online, 100, ms);
      for (const e of drainEvents(online)) if (e.t === 'cast' && e.src === u.uid) moves.add(e.moveId);
    }
    expect(moves).toEqual(new Set(['tail_whip']));
    applyOffline(closed, 30_000);
    expect(toSave(closed, 30_000)).toEqual(toSave(online, 30_000));
  });

  it('실뿜기는 시전자 주변, 저리가루는 지정한 적 주변에 적용', () => {
    const w = world();
    const u = extraAlly(w, 'k012');
    u.x = 100;
    const target = addWild(w, 'k016', 3, 125, u.y);
    const left = addWild(w, 'k019', 3, 90, u.y);
    const right = addWild(w, 'k016', 3, 140, u.y);
    stubRng(w, [0, 0]);
    castMove(w, u, getMove(px, 'string_shot'), target, true);
    castMove(w, u, getMove(px, 'stun_spore'), target, true);
    expect(left.statuses.map((s) => s.kind)).toEqual(['slow']);
    expect(right.statuses.map((s) => s.kind)).toEqual(['paralyze']);
    expect(target.statuses.map((s) => s.kind)).toEqual(['slow', 'paralyze']);
  });

  it('보스전에서도 허용된 기술만 사용하고 방어 버프가 보스 광역 피해를 줄인다', () => {
    const w = world();
    const caster = extraAlly(w, 'k074');
    w.save.stage = 10;
    w.save.stageCaptures = 10;
    w.save.locationId = bossLocation(w).id;
    expect(startBoss(w).ok).toBe(true);
    const boss = w.units.find((unit) => unit.side === 'boss')!;
    const a = w.units[0]!;
    a.x = caster.x = boss.x;
    a.y = caster.y = boss.y;
    select(w, a.speciesId);
    select(w, caster.speciesId, 'defense_curl');
    expect(chooseMove(w, a, boss)).toBeNull();
    const bossAttack = () => {
      drainEvents(w);
      w.boss!.attackMs = 1;
      bossTick(w, 100);
      return drainEvents(w).find((event) => event.t === 'hit' && event.dst === a.uid);
    };
    const plain = bossAttack();
    allyTick(w, caster, 100);
    const defended = bossAttack();
    expect(plain?.t).toBe('hit');
    expect(defended?.t).toBe('hit');
    if (plain?.t === 'hit' && defended?.t === 'hit') expect(defended.dmg).toBeLessThan(plain.dmg);
  });

  it('서로 다른 기술의 PP는 독립적으로 회복하고 재허용해도 충전되지 않는다', () => {
    const w = world();
    const u = extraAlly(w, 'k025');
    const species = sp(u.speciesId);
    const a = getMove(px, 'tail_whip');
    const b = getMove(px, 'quick_attack');
    select(w, u.speciesId);
    u.moveEnergy = { [a.id]: { pp: 0, timerMs: a.ppRegenSec * 1000 - 100 }, [b.id]: { pp: 0, timerMs: 0 } };
    allyTick(w, u, 100);
    select(w, u.speciesId, a.id, b.id);
    expect(movePp(species, u, a)).toBe(1);
    expect(movePp(species, u, b)).toBe(0);
    expect(chooseMove(w, u, addWild(w, 'k019'))?.move.id).toBe(a.id);
  });

  it('자동 선택은 PP가 0이면 다음 기술을 거쳐 기본기로 돌아간다', () => {
    const w = world();
    const u = extraAlly(w, 'k025');
    select(w, u.speciesId, 'thunder_wave', 'quick_attack', 'thunder_shock');
    const target = addWild(w, 'k019');
    u.pp = 0;
    expect(chooseMove(w, u, target)?.move.id).toBe('quick_attack');
    u.moveEnergy = { quick_attack: { pp: 0, timerMs: 0 } };
    expect(chooseMove(w, u, target)?.move.id).toBe('thunder_shock');
  });
});
