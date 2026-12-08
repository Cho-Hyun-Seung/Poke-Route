import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { resolveCapture } from '../src/core/capture';
import { advanceResearch, refreshResearch, researchCondition, researchXp } from '../src/core/research';
import { stampCount } from '../src/core/researchStamps';
import { parseSave } from '../src/core/save';
import { apply, toSave } from '../src/core/world';
import { capturingWild, legacySave, stubRng, world } from './helpers';

function lab() {
  const save = legacySave();
  save.visitedLocations.push('route1');
  for (const id of ['k013', 'k025']) {
    save.dex.push(id);
    save.owned[id] = { level: 1, xp: 0, itemId: null };
  }
  return world(save);
}

describe('오박사의 의뢰', () => {
  it('네 번째 종의 첫 포획 즉시 대기 멤버 한 마리로 첫 의뢰를 수행할 수 있다', () => {
    const w = world();
    w.save.dex.push('k013', 'k025');
    refreshResearch(w);
    expect(w.save.research).toBeUndefined();
    for (const id of ['k013', 'k025']) {
      stubRng(w, [0, 0.99]);
      resolveCapture(w, capturingWild(w, id));
    }
    const offer = w.save.research!.offers[0]!;
    expect(offer.count).toBe(1);
    expect(apply(w, { type: 'startResearch', offerId: offer.id, members: ['k013'] }, w.now)).toEqual({ ok: true });
    expect(w.save.research!.active).toMatchObject({ startedAt: 0, xp: 40 });
  });

  it('게시판에 가장 오래된 의뢰부터 최대 48건을 보관하고 진행 중인 한 건도 포함한다', () => {
    const w = lab();
    const board = w.save.research!;
    const first = board.offers[0]!;
    const rng = w.rng.state;
    advanceResearch(w, B.RESEARCH_INTERVAL_MS - 1);
    expect(board.offers).toEqual([first]);
    advanceResearch(w, 1);
    expect(board.offers[1]).toMatchObject({ count: 2, targetType: 'poison' });
    advanceResearch(w, 100 * B.RESEARCH_INTERVAL_MS);
    expect(board.offers).toHaveLength(48);
    expect(new Set(board.offers.map((o) => o.id)).size).toBe(48);
    expect(board.offers[0]).toBe(first);
    expect(board.offers.at(-1)!.id).toBe(String(B.RESEARCH_INTERVAL_MS * 47));
    w.save.items.research_stamp_bug = board.invitations.bug = 1;
    expect(apply(w, { type: 'startObservation', targetType: 'bug', member: 'k013', locationId: 'route1' }, w.now)).toMatchObject({ reason: 'researchFull' });
    expect(w.rng.state).toBe(rng);
    advanceResearch(w, 10);
    apply(w, { type: 'startResearch', offerId: first.id, members: ['k013'] }, w.now);
    advanceResearch(w, B.RESEARCH_INTERVAL_MS - 10);
    expect(board.offers).toHaveLength(47);
    expect(board.active?.members).toEqual(['k013']);
  });

  it('복합 타입, 인원·레벨 합과 조사 중 출전·진화 제한을 적용한다', () => {
    const w = lab();
    advanceResearch(w, B.RESEARCH_INTERVAL_MS);
    const board = w.save.research!;
    const offer = board.offers[1]!;
    const start = (members: string[]) => apply(w, { type: 'startResearch', offerId: offer.id, members }, w.now);
    expect(start(['k013', 'k013']).ok).toBe(false);
    expect(start(['k013', 'k016']).ok).toBe(false);
    expect(start(['k013']).ok).toBe(false);
    expect(board.offers).toContain(offer);
    w.save.owned.k013!.level = 14;
    expect(start(['k025', 'k013'])).toEqual({ ok: true });
    expect(board.active?.xp).toBe(B.RESEARCH_XP + B.RESEARCH_BONUS_XP);
    expect(apply(w, { type: 'setParty', speciesId: 'k013', slot: 2 }, w.now)).toMatchObject({ reason: 'onResearch' });
    expect(apply(w, { type: 'evolve', speciesId: 'k013' }, w.now)).toMatchObject({ reason: 'onResearch' });
    stubRng(w, [0.99]);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.lastResult?.xp).toBe(60);
    expect(w.save.items).toMatchObject({ research_stamp_poison: 1 });
    expect(board.lastResult?.stampType).toBe(offer.targetType);
    expect(w.save.owned.k013!.xp).toBe(60);
    expect(w.save.owned.k025!.level).toBe(4);
    expect(apply(w, { type: 'setParty', speciesId: 'k013', slot: 2 }, w.now)).toEqual({ ok: true });
  });

  it('불가능한 의뢰를 보관하고 제외 설정과 타입을 만족하는 가장 오래된 일반 의뢰부터 보낸다', () => {
    const w = lab();
    const board = w.save.research!;
    const [first] = board.offers;
    const electric = { id: 'second', targetType: 'electric' as const, count: 1, levelGoal: 5 };
    board.offers.push(electric, { ...electric, id: 'third' });
    apply(w, { type: 'setResearchExcluded', speciesId: 'k013', excluded: true }, 0);
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: null }, 0);
    expect(board.active?.members).toEqual(['k025']);
    expect(board.offers.map((o) => o.id)).toEqual([first!.id, 'third']);
    apply(w, { type: 'setResearchExcluded', speciesId: 'k013', excluded: false }, 0);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.active?.members).toEqual(['k013']);
    expect(board.offers[0]!.id).toBe('third');
  });

  it.each([[0.00999, true], [0.01, false]] as const)('전투 횟수와 무관하게 15분 경계에서만 1%%를 판정한다 (난수 %s)', (roll, discovered) => {
    const w = lab();
    const board = w.save.research!;
    const offer = board.offers[0]!;
    apply(w, { type: 'startResearch', offerId: offer.id, members: ['k013'] }, w.now);
    for (let i = 0; i < 30; i++) {
      stubRng(w, [0.99]);
      resolveCapture(w, capturingWild(w, 'k016'));
    }
    advanceResearch(w, B.RESEARCH_DURATION_MS - 1);
    expect(stampCount(w.save.items, 'bug')).toBe(0);
    expect(board.lastResult).toBeNull();
    stubRng(w, [roll]);
    advanceResearch(w, 1);
    expect(stampCount(w.save.items, 'bug')).toBe(1);
    expect(board.invitations).toEqual(discovered ? { bug: 1 } : {});
    expect(board.lastResult).toMatchObject({ xp: 40, invitation: discovered });
    expect(w.save.owned.k013).toMatchObject({ level: 3, xp: 10 });
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(w.events.filter((e) => e.t === 'researchComplete')).toHaveLength(1);
  });

  it('컨디션은 파견 중 멈추고 귀환 시 줄어들며, 0칸인 참가자에게만 레벨 합 보너스를 제외한다', () => {
    const w = lab();
    const board = w.save.research!;
    w.save.owned.k013!.researchFullAt = 3 * B.RESEARCH_RECOVERY_MS;
    const offer = board.offers[0]!;
    offer.count = 2;
    offer.levelGoal = 2;
    apply(w, { type: 'startResearch', offerId: offer.id, members: ['k013', 'k025'] }, 0);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(researchXp(board.lastResult!, 'k025')).toBe(60);
    expect(researchXp(board.lastResult!, 'k013')).toBe(40);
    expect(stampCount(w.save.items, 'bug')).toBe(1);
    expect(researchCondition(w.save, 'k013')).toBe(0);
    expect(researchCondition(w.save, 'k025')).toBe(2);
    advanceResearch(w, B.RESEARCH_RECOVERY_MS - 1);
    expect(researchCondition(w.save, 'k013')).toBe(0);
    advanceResearch(w, 1);
    expect(researchCondition(w.save, 'k013')).toBe(1);
    expect(researchCondition(w.save, 'k025')).toBe(3);
  });

  it('자동 편성은 컨디션이 높은 멤버부터, 같으면 레벨이 낮은 멤버부터 보낸다', () => {
    const w = lab();
    const board = w.save.research!;
    w.save.owned.k010 = { level: 8, xp: 0, itemId: null };
    w.save.owned.k013!.level = 2;
    board.offers.push({ ...board.offers[0]!, id: 'second' });
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: null }, 0);
    expect(board.active?.members).toEqual(['k013']);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.active?.members).toEqual(['k010']);
  });

  it('허용한 타입의 특별 관찰만 자동 수락하고, 관찰권이 소진되면 일반 의뢰로 돌아간다', () => {
    const w = lab();
    const board = w.save.research!;
    w.save.items.research_stamp_flying = board.invitations.flying = board.invitations.water = 1;
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'flying' }, 0);
    expect(board.active).toMatchObject({ kind: 'special', targetType: 'flying', locationId: 'route1' });
    expect(stampCount(w.save.items, 'flying')).toBe(0);
    expect(board.invitations).toEqual({ water: 1 });
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.typeStacks).toEqual({ flying: 1 });
    expect(board.active?.kind).toBe('regular');
  });

  it('이전 저장의 전투 진행률을 15분으로 환산하고 파견 멤버, 예약, 수동 모드를 보존한다', () => {
    const w = lab();
    const snap = toSave(w, 0);
    const { clockMs, auto, specialType, ...oldBoard } = snap.research!;
    expect([clockMs, auto, specialType]).toEqual([0, false, null]);
    const migrated = parseSave({ ...snap, research: { ...oldBoard, active: {
      kind: 'regular', targetType: 'bug', members: ['k013'], progress: 10, xp: 40,
    } } })!;
    const restored = world(migrated);
    const board = restored.save.research!;
    expect(board.offers).toEqual(oldBoard.offers);
    expect(board.auto).toBe(false);
    advanceResearch(restored, B.RESEARCH_DURATION_MS / 2 - 1);
    expect(board.active?.members).toEqual(['k013']);
    advanceResearch(restored, 1);
    expect(stampCount(restored.save.items, 'bug')).toBe(1);
    expect(board.active).toBeNull();
  });

  it('도장과 관찰권을 함께 소비하고 같은 타입을 확정으로 반복 강화하며, 발견 기록은 직접 관찰할 때 남긴다', () => {
    const w = lab();
    const board = w.save.research!;
    const start = (locationId = 'route1') => apply(w, { type: 'startObservation', targetType: 'flying', member: 'k025', locationId }, w.now);
    w.save.items.research_stamp_flying = 2;
    expect(start()).toMatchObject({ reason: 'researchInvitation' });
    board.invitations.flying = 2;
    expect(start('pallet_town')).toMatchObject({ reason: 'researchLocation' });
    expect(start('mt_moon_1f')).toMatchObject({ reason: 'researchLocation' });
    w.save.items.research_stamp_flying = 0;
    w.save.items.research_stamp_water = 3;
    expect(start()).toMatchObject({ reason: 'researchStamps' });
    expect(board.invitations.flying).toBe(2);
    w.save.items.research_stamp_flying = 2;
    const before = w.rng.state;
    for (let i = 1; i <= 2; i++) {
      expect(start()).toEqual({ ok: true });
      expect(start()).toMatchObject({ reason: 'researchActive' });
      expect(stampCount(w.save.items, 'flying')).toBe(2 - i);
      expect(stampCount(w.save.items, 'water')).toBe(3);
      advanceResearch(w, B.RESEARCH_DURATION_MS);
      expect(board.typeStacks).toEqual({ flying: i });
      expect(board.observations).toEqual([{ member: 'k025', locationId: 'route1', targetType: 'flying', count: i, clueType: 'flying' }]);
      expect(board.lastResult).toMatchObject({ kind: 'special', invitation: false, clueType: 'flying' });
      expect(w.save.encounteredAt.route1).toBeUndefined();
    }
    expect(w.rng.state).toBe(before);
    expect(board.invitations).toEqual({});
  });

  it('기존 도장을 가방에 한 번만 옮기고 특별 관찰은 해당 타입 도장을 공용 도장보다 먼저 쓴다', () => {
    const snap = toSave(lab(), 0);
    snap.items.research_stamp_water = 3;
    snap.items.research_stamp_flying = 1;
    const migrated = parseSave({ ...snap, research: { ...snap.research, stamps: 2, invitations: { flying: 2 } } })!;
    expect(migrated.research).not.toHaveProperty('stamps');
    expect(migrated.items.research_stamp_common).toBe(2);
    expect(parseSave(migrated)?.items).toEqual(migrated.items);
    const w = world(migrated);
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'flying' }, 0);
    expect(w.save.items).toMatchObject({ research_stamp_common: 2, research_stamp_flying: 0 });
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(w.save.research?.active).toMatchObject({ kind: 'special', targetType: 'flying' });
    expect(w.save.items).toMatchObject({ research_stamp_common: 1, research_stamp_flying: 0, research_stamp_water: 3 });
  });

  it('다른 타입 도장만 있으면 자동 파견은 관찰권을 보존하고 일반 의뢰로 진행한다', () => {
    const w = lab();
    const board = w.save.research!;
    board.invitations.water = 1;
    w.save.items.research_stamp_bug = 1;
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'water' }, 0);
    expect(board.active?.kind).toBe('regular');
    expect(board.invitations.water).toBe(1);
    expect(w.save.items.research_stamp_bug).toBe(1);
  });

  it('확정 관찰은 같은 타입 도장 50개로 출발하며 재시도와 저장 복원 시 추가로 차감하지 않는다', () => {
    const w = lab();
    const cmd = { type: 'startObservation', targetType: 'flying', member: 'k025', locationId: 'route1', allowStampExchange: true } as const;
    w.save.items.research_stamp_common = 70;
    w.save.items.research_stamp_bug = 80;
    w.save.items.research_stamp_flying = 49;
    expect(apply(w, cmd, 0)).toMatchObject({ reason: 'researchStamps' });
    w.save.items.research_stamp_flying = 50;
    expect(apply(w, { ...cmd, allowStampExchange: false }, 0)).toMatchObject({ reason: 'researchInvitation' });
    expect(apply(w, { ...cmd, locationId: 'pallet_town' }, 0)).toMatchObject({ reason: 'researchLocation' });
    expect(w.save.items.research_stamp_flying).toBe(50);
    expect(apply(w, cmd, 0).ok).toBe(true);
    expect(apply(w, cmd, 0)).toMatchObject({ reason: 'researchActive' });
    expect(w.save.items).toMatchObject({ research_stamp_flying: 0, research_stamp_common: 70, research_stamp_bug: 80 });
    const restored = world(parseSave(toSave(w, 0)));
    advanceResearch(restored, B.RESEARCH_DURATION_MS - 1);
    expect(restored.save.research?.typeStacks).toEqual({});
    advanceResearch(restored, 1);
    expect(restored.save.research?.typeStacks).toEqual({ flying: 1 });
    expect(restored.save.items).toEqual(w.save.items);
  });

  it('자동 확정 관찰은 명시한 타입에서 관찰권을 먼저 쓰고 타입을 바꾸면 도장 자동 사용을 해제한다', () => {
    const w = lab();
    const board = w.save.research!;
    w.save.items.research_stamp_flying = 51;
    w.save.items.research_stamp_water = 50;
    board.invitations.flying = 1;
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'flying', allowStampExchange: true }, 0);
    expect(w.save.items.research_stamp_flying).toBe(50);
    expect(board.invitations).toEqual({});
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.active).toMatchObject({ kind: 'special', targetType: 'flying' });
    expect(w.save.items.research_stamp_flying).toBe(0);
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'water' }, 0);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(board.allowStampExchange).toBe(false);
    expect(board.active?.kind).toBe('regular');
    expect(w.save.items.research_stamp_water).toBe(50);
  });

  it('업데이트로 없어진 조사 장소에서 돌아와도 타입 강화와 조사 노트를 저장한다', () => {
    const w = lab();
    const board = w.save.research!;
    board.invitations.flying = w.save.items.research_stamp_flying = 1;
    expect(apply(w, { type: 'startObservation', targetType: 'flying', member: 'k025', locationId: 'route1' }, 0).ok).toBe(true);
    const snap = toSave(w, 0);
    snap.research!.active!.locationId = 'former_habitat';
    const parsed = parseSave(snap);
    expect(parsed?.research?.active?.locationId).toBe('former_habitat');
    const restored = world(parsed);
    advanceResearch(restored, B.RESEARCH_DURATION_MS);
    expect(restored.save.research?.typeStacks).toEqual({ flying: 1 });
    expect(restored.save.research?.observations).toEqual([{ member: 'k025', locationId: 'former_habitat', targetType: 'flying', count: 1 }]);
    expect(restored.save.research?.lastResult).not.toHaveProperty('clueType');
    expect(parseSave(JSON.parse(JSON.stringify(toSave(restored, 0))))?.research).toStrictEqual(restored.save.research);
  });
});
