import { describe, expect, it } from 'vitest';
import { allyTick } from '../src/core/ai';
import { castMove } from '../src/core/combat';
import { getMove } from '../src/core/pack';
import { makeAlly } from '../src/core/state';
import { addWild, px, stubRng, world } from './helpers';

function allyOf(w: ReturnType<typeof world>, id: string, level = 10) {
  w.save.owned[id] = { level, xp: 0, itemId: null };
  const a = makeAlly(w, 2, id, true);
  w.units.push(a);
  return a;
}

describe('combat', () => {
  it('초음파 0.54 성공 / 0.55 실패, 실패 시 혼란·피해 없음, PP 1 소모', () => {
    for (const [r, hit] of [
      [0.54, true],
      [0.55, false],
    ] as const) {
      const w = world();
      const a = allyOf(w, 'k041');
      const t = addWild(w, 'k016', 3, a.x + 5, a.y);
      const hp = t.hp;
      stubRng(w, [r]);
      castMove(w, a, getMove(px, 'supersonic'), t, true);
      expect(t.statuses.some((s) => s.kind === 'confuse')).toBe(hit);
      expect(t.hp).toBe(hp);
      expect(a.pp).toBe(2);
    }
  });
  it('달빛은 명중 난수를 쓰지 않고, 야외 비 35/100 · 동굴 50/100', () => {
    // 1번도로(야외), 비 = 구간 2 (30~45분)
    const w = world(null, 1, 0);
    const c = allyOf(w, 'k035');
    const a = w.units.find((u) => u.side === 'ally' && u.speciesId === 'k016')!;
    a.maxHp = 100;
    a.hp = 20;
    w.now = 30 * 60_000;
    let used = 0;
    const orig = w.rng.next;
    w.rng.next = () => (used++, orig());
    castMove(w, c, getMove(px, 'moonlight'), null, true);
    expect(a.hp).toBe(35);
    expect(used).toBe(0);
    w.save.locationId = 'mt_moon_1f';
    a.hp = 20;
    castMove(w, c, getMove(px, 'moonlight'), null, true);
    expect(a.hp).toBe(50);
  });
  it('쿨다운이 끝나는 정각에 자동 회복하면 새 날씨 적용', () => {
    const w = world(null, 1, 0);
    const c = allyOf(w, 'k035');
    const a = w.units.find((u) => u.side === 'ally' && u.speciesId === 'k016')!;
    a.maxHp = 100;
    a.hp = 20;
    w.now = 30 * 60_000 - 1; // 흐림
    c.moveCooldowns = { moonlight: { remainingMs: 1, durationMs: 1000 } };
    w.now = 30 * 60_000; // 비
    allyTick(w, c, 1);
    expect(a.hp).toBe(35);
  });
  it('조이기: 최초 1회만 명중 판정', () => {
    const w = world();
    const a = allyOf(w, 'k095');
    const t = addWild(w, 'k016', 3, a.x + 5, a.y);
    t.maxHp = t.hp = 10000;
    let used = 0;
    const orig = w.rng.next;
    stubRng(w, [0.1]);
    const after = w.rng.next;
    w.rng.next = () => (used++, after());
    castMove(w, a, getMove(px, 'bind'), t, true);
    expect(used).toBe(1);
    w.rng.next = orig;
    expect(a.bind?.left).toBe(4);
  });
});
