import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { parseSave } from '../src/core/save';
import type { SaveData } from '../src/core/types';
import { apply, applyOffline, drainEvents, tick, toSave, type World } from '../src/core/world';
import { world } from './helpers';

function atGym() {
  const w = world();
  w.save.stage = w.save.maxStage = 5;
  w.save.locationId = 'pewter_city';
  expect(apply(w, { type: 'travel', locationId: 'pewter_gym' }, w.now).ok).toBe(true);
  return w;
}
function challenge(w: World, party: SaveData['party'] = [...w.save.party]) {
  return apply(w, { type: 'challengeGym', locationId: 'pewter_gym', party }, w.now);
}
function defeatOpponent(w: World) {
  w.units.find((u) => u.side === 'trainer')!.hp = 0;
  tick(w, B.TICK_MS, w.now + B.TICK_MS);
}
const withdraw = { type: 'setParty', slot: 0, speciesId: null } as const;

describe('체육관 출전 확인과 파티 고정', () => {
  it('방문만으로 배틀이 시작되지 않으며 현재 장소와 확인한 명단이 모두 일치해야 한다', () => {
    const w = atGym();
    const original: SaveData['party'] = [...w.save.party];
    expect(w.gym).toBeNull();
    expect(apply(w, withdraw, w.now).ok).toBe(true);
    expect(challenge(w, original)).toEqual({ ok: false, reason: 'gymPartyChanged' });
    expect(apply(w, { type: 'setParty', slot: 1, speciesId: null }, w.now).ok).toBe(true);
    expect(challenge(w)).toEqual({ ok: false, reason: 'party' });
    expect(w.units).toHaveLength(0);
    expect(apply(w, { type: 'travel', locationId: 'pewter_city' }, w.now).ok).toBe(true);
    expect(challenge(w)).toEqual({ ok: false, reason: 'gymLocation' });
    expect(apply(w, { type: 'travel', locationId: 'route3' }, w.now).ok).toBe(false);
  });

  it('관장의 두 포켓몬 사이와 저장 복귀 후에도 추가·해제·교체·출전 멤버 진화를 차단한다', () => {
    let w = atGym();
    w.save.owned.k016!.level = 18;
    w.save.owned.k025 = { level: 10, xp: 0, itemId: null };
    expect(challenge(w).ok).toBe(true);
    expect(challenge(w)).toEqual({ ok: false, reason: 'inGym' });
    for (const opponent of ['k074', 'k095']) {
      const snapshot = toSave(w, w.now);
      w = world(parseSave(snapshot));
      expect(toSave(w, w.now)).toEqual(snapshot);
      expect(w.units.find((u) => u.side === 'trainer')?.speciesId).toBe(opponent);
      for (const command of [withdraw, { type: 'setParty', slot: 0, speciesId: 'k025' },
        { type: 'setParty', slot: 2, speciesId: 'k025' }, { type: 'evolve', speciesId: 'k016' }] as const) {
        expect(apply(w, command, w.now)).toEqual({ ok: false, reason: 'gymPartyLocked' });
      }
      expect(apply(w, { type: 'travel', locationId: 'pewter_city' }, w.now).ok).toBe(false);
      expect(w.save.party).toEqual(['k016', 'k019', null]);
      defeatOpponent(w);
    }
    expect(w.save.gymBadges).toEqual(['pewter_gym']);
    expect(w.gym).toBeNull();
    expect(w.save.stats.captures).toBe(0);
    expect(drainEvents(w)).toContainEqual({ t: 'gymEnd', locationId: 'pewter_gym', won: true, badgeEarned: true });
    expect(apply(w, withdraw, w.now).ok).toBe(true);
    expect(apply(w, { type: 'travel', locationId: 'route3' }, w.now).ok).toBe(false);
    expect(apply(w, { type: 'travel', locationId: 'pewter_city' }, w.now).ok).toBe(true);
  });

  it('오프라인에서 시간이 끝나도 같은 결과를 내고, 패배 후 다른 파티로 재도전한다', () => {
    const w = atGym();
    expect(challenge(w).ok).toBe(true);
    w.gym!.remainingMs = B.TICK_MS;
    const offline = world(parseSave(toSave(w, w.now)));
    tick(w, B.TICK_MS, B.TICK_MS);
    expect(applyOffline(offline, B.TICK_MS).gymResult).toEqual({ locationId: 'pewter_gym', won: false, badgeEarned: false });
    expect(toSave(w, w.now)).toEqual(toSave(offline, offline.now));
    expect(apply(w, withdraw, w.now).ok).toBe(true);
    expect(challenge(w).ok).toBe(true);
    expect(w.units.filter((u) => u.side === 'ally').map((u) => u.speciesId)).toEqual(['k019']);
    expect(w.save.gymBadges).toEqual([]);
  });

  it('오프라인 첫 승리만 배지를 지급하고 재도전 승리도 구분한다', () => {
    const w = atGym();
    for (const firstWin of [true, false]) {
      expect(challenge(w).ok).toBe(true);
      defeatOpponent(w);
      w.units.find((u) => u.side === 'trainer')!.hp = 0;
      expect(applyOffline(w, w.now + B.TICK_MS).gymResult).toEqual({ locationId: 'pewter_gym', won: true, badgeEarned: firstWin });
      expect(w.save.gymBadges).toEqual(['pewter_gym']);
    }
  });

  it('기존 저장의 체육관 배지를 복원하고 이미 방문한 고단계 도로에도 돌아갈 수 있다', () => {
    const old = toSave(atGym(), 0);
    old.visitedLocations.push('route3');
    delete old.gymBadges;
    const restored = world(parseSave(old));
    expect(restored.save.gymBadges).toContain('pewter_gym');
    for (const locationId of ['pewter_city', 'route3']) expect(apply(restored, { type: 'travel', locationId }, 0).ok).toBe(true);
  });
});
