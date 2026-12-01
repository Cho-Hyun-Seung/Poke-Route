import { describe, expect, it } from 'vitest';
import { resolveCapture } from '../src/core/capture';
import { canChallenge } from '../src/core/boss';
import { applyCommand } from '../src/core/commands';
import { catchCoinsRaw } from '../src/core/formulas';
import { capturingWild, stubRng, world } from './helpers';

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
  it('상한 도달 시 levelUp 실패', () => {
    const w = world();
    w.save.coins = 1e9;
    w.save.owned.k016!.level = 10;
    expect(applyCommand(w, { type: 'levelUp', speciesId: 'k016' }).ok).toBe(false);
  });
  it('5성 초과 코인 ×3', () => {
    const w = world();
    w.save.owned.k016!.stars = 5;
    w.save.owned.k016!.dupes = 11;
    const before = w.save.coins;
    const dex = w.save.dex.length;
    stubRng(w, [0, 0.9]);
    resolveCapture(w, capturingWild(w, 'k016'));
    expect(w.save.coins - before).toBe(Math.round(catchCoinsRaw(1, dex) * 3));
  });
  it('볼 업그레이드 조건', () => {
    const w = world();
    w.save.coins = 100000;
    expect(applyCommand(w, { type: 'upgradeBall' }).ok).toBe(false);
    w.save.bosses.b1.caught = true;
    expect(applyCommand(w, { type: 'upgradeBall' }).ok).toBe(true);
    expect(w.save.ball).toBe('great');
    expect(applyCommand(w, { type: 'upgradeBall' }).ok).toBe(false);
    w.save.bosses.b2.caught = true;
    expect(applyCommand(w, { type: 'upgradeBall' }).ok).toBe(true);
    expect(w.save.coins).toBe(100000 - 17000);
  });
});
