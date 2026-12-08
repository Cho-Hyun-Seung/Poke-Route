import { describe, expect, it } from 'vitest';
import { Controller } from '../src/app/controller';
import { Session } from '../src/app/session';
import { BALANCE as B } from '../src/config/balance';
import { resolveCapture } from '../src/core/capture';
import { advanceResearch } from '../src/core/research';
import { totalStamps } from '../src/core/researchStamps';
import { parseSave } from '../src/core/save';
import { apply, applyOffline, drainEvents, tick, toSave } from '../src/core/world';
import { localStore } from '../src/net/saveStore';
import { capturingWild, kanto, legacySave, stubRng, world } from './helpers';

function threeOwned() {
  const s = legacySave();
  s.owned.k010 = { level: 10, xp: 0, itemId: null };
  s.dex.push('k010');
  return s;
}

describe('조사 의뢰의 전투·저장 연동', () => {
  it('네 번째 종 포획부터 파견·희귀 발견·특별 관찰을 진행하고, 복귀 보상을 한 번만 준다', () => {
    const w = world(threeOwned());
    expect(w.save.research).toBeUndefined();
    expect(apply(w, { type: 'travel', locationId: 'route1' }, w.now).ok).toBe(true);
    stubRng(w, [0, 0.9]);
    resolveCapture(w, capturingWild(w, 'k013'));
    const board = w.save.research!;
    const offer = board.offers[0]!;
    expect(offer).toMatchObject({ count: 1, targetType: 'bug' });
    expect(apply(w, { type: 'startResearch', offerId: offer.id, members: ['k013'] }, w.now).ok).toBe(true);
    // 파견 중인 뿔충이는 진화할 수 없다.
    expect(apply(w, { type: 'evolve', speciesId: 'k013' }, w.now)).toEqual({ ok: false, reason: 'onResearch' });
    stubRng(w, [0]);
    advanceResearch(w, B.RESEARCH_DURATION_MS);
    expect(w.save.items.research_stamp_bug).toBe(1);
    expect(board).toMatchObject({ invitations: { bug: 1 }, active: null, typeStacks: {} });
    expect(apply(w, { type: 'startObservation', targetType: 'bug', member: 'k013', locationId: 'route1' }, w.now).ok).toBe(true);
    // 보상 타입의 포켓몬을 실제 필드에 편성해 둔다.
    expect(apply(w, { type: 'setParty', slot: 2, speciesId: 'k010' }, w.now).ok).toBe(true);
    advanceResearch(w, B.RESEARCH_DURATION_MS - B.TICK_MS);
    const pending = capturingWild(w, 'k019');
    pending.capture!.elapsedMs = B.CAPTURE_ANIM_MS - B.TICK_MS;
    const snap = parseSave(toSave(w, w.now))!;
    const online = world(snap, 1);
    const offline = world(snap, 2);
    const attack = offline.units.find((u) => u.speciesId === 'k010')!.atk;
    tick(online, B.TICK_MS, B.TICK_MS);
    const report = applyOffline(offline, B.TICK_MS);
    expect(report.researchResults).toMatchObject([{ kind: 'special', targetType: 'bug', members: ['k013'] }]);
    expect(drainEvents(online).filter((e) => e.t === 'researchComplete')).toHaveLength(1);
    expect(offline.save.items.research_stamp_bug).toBe(0);
    expect(offline.save.research).toMatchObject({ invitations: {}, typeStacks: { bug: 1 }, active: null });
    expect(offline.units.find((u) => u.speciesId === 'k010')!.atk).toBeCloseTo(attack * (1 + B.RESEARCH_STAT_BONUS));
    expect(toSave(offline, B.TICK_MS)).toEqual(toSave(online, B.TICK_MS));
    const reopened = world(parseSave(toSave(offline, B.TICK_MS)), 3);
    expect(applyOffline(reopened, B.TICK_MS).researchResults).toBeUndefined();
    expect(reopened.save.research?.typeStacks).toEqual({ bug: 1 });
  });

  it('마을에서 13시간을 방치하면 첫 12시간의 파견을 모두 합산하고 다음 의뢰는 남은 시간부터 이어 간다', () => {
    const save = threeOwned();
    save.locationId = 'pallet_town';
    save.owned.k013 = { level: 1, xp: 0, itemId: null };
    const w = world(save);
    const board = w.save.research!;
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: null }, 0);
    advanceResearch(w, B.RESEARCH_DURATION_MS / 2);
    const report = applyOffline(w, 13 * 60 * 60_000);
    expect(report.battles).toBe(0);
    expect(report.researchResults).toHaveLength(48);
    expect(totalStamps(w.save.items)).toBe(48);
    const counts: Record<string, number> = {};
    for (const result of report.researchResults!) {
      expect(result.stampType).toBe(result.targetType);
      const id = `research_stamp_${result.targetType}`;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(Object.keys(counts).length).toBeGreaterThan(1);
    expect(w.save.items).toMatchObject(counts);
    expect(board.clockMs - board.active!.startedAt).toBe(B.RESEARCH_DURATION_MS / 2);
    const reopened = world(parseSave(toSave(w, w.now)));
    expect(applyOffline(reopened, w.now).researchResults).toBeUndefined();
    advanceResearch(reopened, B.RESEARCH_DURATION_MS / 2 - 1);
    expect(totalStamps(reopened.save.items)).toBe(48);
    advanceResearch(reopened, 1);
    expect(totalStamps(reopened.save.items)).toBe(49);
  });

  it('이전 가방의 타입별 보유량부터 수집 기록을 이어가며, 방치 중 50번째 도장을 벌어 즉시 써도 기록은 남는다', () => {
    const save = threeOwned();
    save.owned.k013 = { level: 1, xp: 0, itemId: null };
    save.visitedLocations.push('route1');
    save.items.research_stamp_bug = 49;
    save.items.research_stamp_common = 4;
    const snap = toSave(world(save), 0);
    const migrated = parseSave({ ...snap, research: { ...snap.research, stampsEarned: undefined, allowStampExchange: undefined } })!;
    expect(migrated.research?.stampsEarned).toEqual({ bug: 49 });
    expect(migrated.research?.allowStampExchange).toBe(false);
    const w = world(migrated);
    apply(w, { type: 'setResearchAuto', enabled: true, specialType: 'bug', allowStampExchange: true }, 0);
    expect(w.save.research?.active?.kind).toBe('regular');
    // 한 번의 일반 의뢰에서 특별 관찰권을 발견하지 않는 경우.
    stubRng(w, [0.5]);
    const report = applyOffline(w, B.RESEARCH_DURATION_MS);
    expect(report.researchResults).toMatchObject([{ kind: 'regular', invitation: false }]);
    expect(w.save.research?.active).toMatchObject({ kind: 'special', targetType: 'bug' });
    expect(w.save.items.research_stamp_bug).toBe(0);
    const restored = world(parseSave(toSave(w, w.now)));
    expect(restored.save.research).toMatchObject({ stampsEarned: { bug: 50 }, allowStampExchange: true });
    expect(applyOffline(restored, w.now).researchResults).toBeUndefined();
    applyOffline(restored, w.now + B.RESEARCH_DURATION_MS);
    expect(restored.save.research?.stampsEarned).toEqual({ bug: 50 });
    expect(restored.save.research?.typeStacks).toEqual({ bug: 1 });
  });

  it('수락한 즉시 미저장 상태를 표시하고 수동 저장 후 파견을 복원한다', async () => {
    const initial = threeOwned();
    initial.lastSeen = Date.now();
    initial.owned.k013 = { level: 1, xp: 0, itemId: null };
    initial.dex.push('k013');
    const ctl = new Controller(kanto, initial, 42);
    const session = new Session();
    session.store = { ...localStore, put: async () => ({ ok: true, revision: 1, savedAt: Date.now() }) };
    expect((await session.save(ctl)).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(false);
    const offer = ctl.world.save.research!.offers[0]!;
    expect(ctl.command({ type: 'startResearch', offerId: offer.id, members: ['k010'] }).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(true);
    expect((await session.save(ctl)).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(false);
    const restored = world(parseSave(ctl.snapshot()));
    expect(restored.save.research?.active).toMatchObject({ members: ['k010'], startedAt: ctl.world.save.research!.active!.startedAt });
  });
});
