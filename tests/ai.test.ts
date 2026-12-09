import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { LAYOUT } from '../src/config/layout';
import { chooseMove } from '../src/core/ai';
import { startCapture } from '../src/core/capture';
import { exhaust } from '../src/core/combat';
import { applyCommand } from '../src/core/commands';
import { makeAlly } from '../src/core/state';
import { tick } from '../src/core/world';
import { addWild, world } from './helpers';

const run = (w: ReturnType<typeof world>, ms: number) => {
  for (let t = 0; t < ms; t += 100) tick(w, 100, w.now + 100);
};

describe('ai', () => {
  it('야생은 맞기 전 공격하지 않는다', () => {
    const w = world();
    w.units = w.units.filter((u) => u.side !== 'ally');
    w.spawnTimers = [1e12];
    const wild = addWild(w, 'k019');
    run(w, 5000);
    expect(wild.aggroUid).toBeNull();
    expect(w.events.some((e) => e.t === 'hit')).toBe(false);
  });
  it('마지막 목표가 포획 중이면 그 자리에서 기다렸다가 새 야생을 추격한다', () => {
    const w = world();
    const ally = w.units[0]!;
    w.units = [ally];
    w.spawnTimers = Array(B.WILD_TARGET_COUNT).fill(60_000);
    Object.assign(ally, { x: 95, y: 140 });
    const first = addWild(w, 'k016', 3, 150, 60);
    run(w, B.TICK_MS);
    expect(ally).toMatchObject({ state: 'chase', targetUid: first.uid });
    const { x, y, faceX, faceY } = ally;

    startCapture(w, first, ally.uid);
    run(w, 1000);
    expect(ally).toMatchObject({ x, y, faceX, faceY, state: 'idle', targetUid: null });

    const next = addWild(w, 'k019', 3, 165, 140);
    run(w, B.TICK_MS);
    expect(ally).toMatchObject({ state: 'chase', targetUid: next.uid });
    expect(ally.x).toBeGreaterThan(x);
  });
  it('지시 목표 우선', () => {
    const w = world();
    const near = addWild(w, 'k016', 3, 40, 200);
    const far = addWild(w, 'k016', 3, 160, 60);
    w.spawnTimers = [1e12, 1e12, 1e12, 1e12];
    applyCommand(w, { type: 'focus', wildId: far.uid });
    run(w, 200);
    for (const a of w.units.filter((u) => u.side === 'ally')) expect(a.targetUid).toBe(far.uid);
    expect(near).toBeTruthy();
  });
  it('힐러는 대상이 없어도 회복, 전기자석파는 땅 타입에 자동 사용 안 함', () => {
    const w = world();
    w.save.owned.k035 = { level: 10, xp: 0, itemId: null };
    const c = makeAlly(w, 2, 'k035', true);
    w.units.push(c);
    const a = w.units.find((u) => u.speciesId === 'k016')!;
    a.hp = 1;
    expect(chooseMove(w, c, null)?.move.id).toBe('moonlight');

    w.save.owned.k025 = { level: 10, xp: 0, itemId: null };
    const p = makeAlly(w, 1, 'k025', true);
    const diglett = addWild(w, 'k050');
    const pidgey = addWild(w, 'k016');
    expect(chooseMove(w, p, diglett)?.move.id).toBe('thunder_shock');
    expect(chooseMove(w, p, pidgey)?.move.id).toBe('thunder_wave');
  });
  it('지친 아군은 15초 후 복귀', () => {
    const w = world();
    w.spawnTimers = Array(6).fill(1e12);
    const a = w.units.find((u) => u.side === 'ally')!;
    a.state = 'rest';
    a.restMs = B.REST_MS;
    a.hp = 0;
    run(w, B.REST_MS - 100);
    expect(a.state).toBe('rest');
    run(w, 200);
    expect(a.state).not.toBe('rest');
    expect(a.hp).toBe(a.maxHp);
  });
  it('지친 아군 둘이 센터 문 양쪽에서 동시에 들어가 회복한 뒤 다시 추격한다', () => {
    const w = world();
    const allies = w.units.slice();
    const door = LAYOUT.TRAINER;
    for (const [i, ally] of allies.entries()) {
      ally.x = door.x + (i === 0 ? -1 : 1) * B.SEPARATION_PX;
      ally.y = door.y;
      ally.moveSpeed = allies[0]!.moveSpeed;
      exhaust(w, ally);
    }

    run(w, 1000);
    for (const ally of allies) expect(ally.state).toBe('rest');

    run(w, B.REST_MS);
    const wild = addWild(w, 'k019', 3, 150, 60);
    run(w, B.TICK_MS);
    for (const ally of allies) {
      expect(ally.hp).toBe(ally.maxHp);
      expect(ally.state).toBe('chase');
      expect(ally.targetUid).toBe(wild.uid);
      expect(ally.y).toBeLessThan(ally.prevY);
    }
  });
});
