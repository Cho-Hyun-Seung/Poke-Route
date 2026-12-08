import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { canChallenge, endBoss, startBoss } from '../src/core/boss';
import { applyOffline, tick, toSave, createWorld } from '../src/core/world';
import { bossLocation } from '../src/core/journey';
import { kanto, world } from './helpers';

function gate(stage: number) {
  const w = world(null, 1, 1_000_000);
  w.save.stage = stage;
  w.save.stageCaptures = 10;
  w.save.locationId = bossLocation(w).id;
  if (stage > 10) w.save.bosses.b1.caught = true;
  if (stage > 20) w.save.bosses.b2.caught = true;
  return w;
}

describe('boss', () => {
  it('도전 조건', () => {
    expect(canChallenge(gate(10)).ok).toBe(true);
    const w = gate(10);
    w.save.stageCaptures = 9;
    expect(canChallenge(w).ok).toBe(false);
    const c = gate(10);
    c.save.bosses.b1.nextTryAt = c.now + 1;
    expect(canChallenge(c)).toEqual({ ok: false, reason: 'cooldown' });
    const p = gate(10);
    p.units = [];
    expect(canChallenge(p).ok).toBe(false);
  });
  it('실패 시 hpLeft·nextTryAt 저장', () => {
    const w = gate(10);
    startBoss(w);
    const b = w.units.find((u) => u.side === 'boss')!;
    expect(b.maxHp).toBe(3328);
    b.hp = 1234;
    endBoss(w, false);
    expect(w.save.owned.k016!.xp).toBe(0);
    expect(w.save.bosses.b1.hpLeft).toBe(1234);
    expect(w.save.bosses.b1.nextTryAt).toBe(w.now + B.BOSS_COOLDOWN_MS);
  });
  it('b1 성공: 단계 +1, 보너스 경험치, 보상 물건', () => {
    const w = gate(10);
    startBoss(w);
    endBoss(w, true);
    endBoss(w, true);
    expect(w.save.stage).toBe(11);
    expect(w.save.owned.k016!.xp).toBe(B.BATTLE_XP);
    expect(w.save.owned.k019!.xp).toBe(B.BATTLE_XP);
    expect(w.save.owned.k025).toMatchObject({ level: 2, xp: 0 });
    expect(w.save.items.hp_regen).toBe(1);
  });
  it('b3 성공: 30 고정', () => {
    const w = gate(30);
    startBoss(w);
    endBoss(w, true);
    expect(w.save.stage).toBe(30);
    expect(w.save.bosses.b3.caught).toBe(true);
    expect(w.completed).toBe(false);
  });
  it('낮은 레벨의 보스는 출전 경험치와 해당 계열의 포획 보너스에 각각 보정을 적용한다', () => {
    const w = gate(10);
    w.save.owned.k016!.level = 20;
    w.save.owned.k025 = { level: 30, xp: 0, itemId: null };
    startBoss(w);
    endBoss(w, true); // Lv.5 피카츄
    expect(w.save.owned.k016!.xp).toBe(3);
    expect(w.save.owned.k019!.xp).toBe(10);
    expect(w.save.owned.k025!.xp).toBe(2);
  });
  it('전원 지침 시 즉시 실패', () => {
    const w = gate(10);
    startBoss(w);
    for (const a of w.units) if (a.side === 'ally') a.state = 'rest';
    tick(w, 100, w.now + 100);
    expect(w.boss).toBeNull();
    expect(w.save.bosses.b1.caught).toBe(false);
  });
  it('창을 닫기 전에 도전한 보스가 쓰러지면 일반 전투와 동일한 보상을 1회 지급', () => {
    const w = gate(10);
    w.save.ball = 'ultra';
    w.save.ballStock.ultra = 1;
    startBoss(w);
    w.units.find((u) => u.side === 'boss')!.hp = 0;
    const snap = toSave(w, w.now);
    const restored = createWorld(kanto, snap, 2, snap.lastSeen);
    const rep = applyOffline(restored, snap.lastSeen + 100);
    expect(restored.boss).toBeNull();
    expect(restored.save.bosses.b1.caught).toBe(true);
    expect(rep.captured.k025).toBe(1);
    expect(restored.save.ballStock.ultra).toBe(1);
    expect(rep.levelUps.k025).toBe(2);
    expect(rep.itemDrops.hp_regen).toBe(1);
    expect(rep.stageTo).toBe(11);
    expect(rep.newSpecies).toContain('k025');
    expect(rep.coins).toBe(restored.save.coins - snap.coins);
    expect(applyOffline(restored, restored.now).battles).toBe(0);
  });
});
