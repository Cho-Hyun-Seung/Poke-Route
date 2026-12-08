import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { resolveCapture } from '../src/core/capture';
import { canChallenge } from '../src/core/boss';
import { applyCommand } from '../src/core/commands';
import { catchCoinsRaw } from '../src/core/formulas';
import { capturingWild, legacySave, stubRng, world } from './helpers';

function catchN(w: ReturnType<typeof world>, n: number, id = 'k016') {
  for (let i = 0; i < n; i++) {
    stubRng(w, [0, 0.9]);
    resolveCapture(w, capturingWild(w, id));
  }
}

describe('progression', () => {
  it('10마리 포획 → 단계 +1', () => {
    const w = world();
    catchN(w, 10);
    expect(w.save.stage).toBe(2);
    expect(w.save.stageCaptures).toBe(0);
  });
  it('반복 중에도 10단계 게이트는 10/10 고정, 추가 포획 뒤 도전 가능', () => {
    const w = world();
    w.save.stage = 10;
    w.save.locationId = 'viridian_forest';
    w.save.repeatStage = true;
    catchN(w, 11, 'k010');
    expect(w.save.stage).toBe(10);
    expect(w.save.stageCaptures).toBe(10);
    expect(canChallenge(w).ok).toBe(true);
  });
  it('일반 단계 반복 토글 시 유지', () => {
    const w = world();
    applyCommand(w, { type: 'toggleRepeat' });
    catchN(w, 10);
    expect(w.save.stage).toBe(1);
    expect(w.save.stageCaptures).toBe(0);
  });
  it('출전 파티는 성공과 도망 모두 경험치를 받고, 대기 중인 종은 재포획으로도 자란다', () => {
    const w = world();
    catchN(w, 1, 'k010');
    expect(w.save.owned.k010).toMatchObject({ level: 1, xp: 0 });
    catchN(w, 1, 'k010');
    expect(w.save.owned.k010).toMatchObject({ level: 2, xp: 0 });
    catchN(w, 1, 'k010');
    expect(w.save.owned.k010).toMatchObject({ level: 2, xp: 10 });
    stubRng(w, [0.99]);
    resolveCapture(w, capturingWild(w, 'k010'));
    expect(w.save.owned.k010).toMatchObject({ level: 2, xp: 10 });
    for (const id of ['k016', 'k019']) expect(w.save.owned[id]).toMatchObject({ level: 4, xp: 10 });
  });
  it('출전한 종을 다시 잡으면 두 경험치가 합산되고 능력치와 HP 비율이 갱신된다', () => {
    const w = world();
    const ally = w.units.find((u) => u.side === 'ally' && u.speciesId === 'k016')!;
    ally.hp = Math.round(ally.maxHp / 2);
    const before = { ratio: ally.hp / ally.maxHp, atk: ally.atk, maxHp: ally.maxHp, coins: w.save.coins };
    catchN(w, 2);
    expect(w.save.owned.k016).toMatchObject({ level: 4, xp: 10 });
    expect(w.save.owned.k019).toMatchObject({ level: 3, xp: 20 });
    expect(ally.level).toBe(4);
    expect(ally.atk).toBeGreaterThan(before.atk);
    expect(ally.maxHp).toBeGreaterThan(before.maxHp);
    expect(ally.hp).toBe(Math.round(before.ratio * ally.maxHp));
    expect(w.save.coins - before.coins).toBe(2 * Math.round(catchCoinsRaw(1, w.save.dex.length)));
    expect(w.events.filter((e) => e.t === 'levelUp')).toEqual([{ t: 'levelUp', speciesId: 'k016', level: 4 }]);
  });
  it('한 종이 두 칸에 있는 저장 기록도 전투 경험치를 한 번 받고 양쪽에 레벨이 반영된다', () => {
    const save = legacySave();
    save.party = ['k016', 'k016', null];
    save.owned.k016!.xp = 20;
    const w = world(save);
    catchN(w, 1, 'k010');
    expect(w.save.owned.k016).toMatchObject({ level: 4, xp: 0 });
    expect(w.units.filter((u) => u.side === 'ally').map((u) => u.level)).toEqual([4, 4]);
    expect(w.events.filter((e) => e.t === 'levelUp')).toHaveLength(1);
  });
  it('같은 상대라도 파티원별로 보정하고, 재포획과 출전 보상 모두 전투 정산 전 레벨을 쓴다', () => {
    const save = legacySave();
    Object.assign(save.owned.k016!, { level: 15, xp: 146 });
    const w = world(save);
    catchN(w, 1, 'k016'); // Lv.3 구구. Lv.15 파티원은 5+5, Lv.3 파티원은 10.
    expect(w.save.owned.k016).toMatchObject({ level: 16, xp: 6 });
    expect(w.save.owned.k019!.xp).toBe(10);
    expect(w.events.find((e) => e.t === 'captureEnd')).toMatchObject({ success: true, xp: 5 });
    stubRng(w, [0.99]);
    resolveCapture(w, capturingWild(w, 'k016'));
    expect(w.save.owned.k016!.xp).toBe(10);
    expect(w.save.owned.k019!.xp).toBe(20);
  });
  it('최고 레벨 달성 시점에는 기본 코인을 받고 다음 재포획부터 코인 ×3', () => {
    const w = world();
    Object.assign(w.save.owned.k016!, { level: 49, xp: 488 });
    const before = w.save.coins;
    const dex = w.save.dex.length;
    catchN(w, 1);
    expect(w.save.owned.k016).toMatchObject({ level: 50, xp: 0 });
    expect(w.save.coins - before).toBe(Math.round(catchCoinsRaw(1, dex)));
    const after = w.save.coins;
    catchN(w, 1);
    expect(w.save.owned.k016).toMatchObject({ level: 50, xp: 0 });
    expect(w.save.coins - after).toBe(Math.round(catchCoinsRaw(1, dex) * 3));
  });
  it('첫 보스 전에도 슈퍼볼·하이퍼볼을 1개 또는 10개씩 사고 보유한 볼만 선택한다', () => {
    const w = world();
    w.save.coins = B.BALL_COST.great + 10 * B.BALL_COST.ultra;
    expect(applyCommand(w, { type: 'selectBall', ball: 'great' })).toEqual({ ok: false, reason: 'noStock' });
    expect(applyCommand(w, { type: 'buyBall', ball: 'great', quantity: 1 })).toEqual({ ok: true });
    expect(w.save.ball).toBe('poke');
    expect(applyCommand(w, { type: 'selectBall', ball: 'great' })).toEqual({ ok: true });
    expect(applyCommand(w, { type: 'buyBall', ball: 'ultra', quantity: 10 })).toEqual({ ok: true });
    expect(w.save.ball).toBe('great');
    expect(applyCommand(w, { type: 'buyBall', ball: 'great', quantity: 1 })).toEqual({ ok: false, reason: 'coins' });
    expect(applyCommand(w, { type: 'selectBall', ball: 'poke' })).toEqual({ ok: true });
    expect(w.save).toMatchObject({ coins: 0, ballStock: { great: 1, ultra: 10 }, ball: 'poke' });
  });
});
