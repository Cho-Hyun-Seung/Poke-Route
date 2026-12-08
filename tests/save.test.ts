import { describe, expect, it } from 'vitest';
import { loadOrNew, parseSave } from '../src/core/save';
import { newSave } from '../src/core/state';
import { toSave } from '../src/core/world';
import { world } from './helpers';

describe('save', () => {
  it('왕복', () => {
    const s = newSave(1000, 'kanto');
    expect(parseSave(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('v1 이관', () => {
    const s = newSave(1000, 'kanto') as unknown as Record<string, unknown>;
    const { worldStartedAt: _w, ...rest } = s;
    const v1 = { ...rest, version: 1, lastSeen: 5000 };
    const p = parseSave(v1);
    expect(p?.version).toBe(2);
    expect(p?.worldStartedAt).toBe(5000);
  });
  it.each([1, 2])('v%s의 영구 볼을 한 번만 재고로 환산한다', (version) => {
    const { ballStock: _stock, ...legacy } = newSave(1_000, 'kanto');
    for (const [ball, great, ultra] of [['poke', 0, 0], ['great', 40, 0], ['ultra', 40, 60]] as const) {
      const migrated = parseSave({ ...legacy, version, ball });
      expect(migrated).toMatchObject({ ball, ballStock: { great, ultra } });
      expect(parseSave(migrated)).toEqual(migrated);
    }
    const empty = parseSave({ ...legacy, ball: 'ultra', ballStock: { great: 0, ultra: 0 } });
    expect(empty).toMatchObject({ ball: 'poke', ballStock: { great: 0, ultra: 0 } });
  });
  it.each([1, 2])('v%s의 중복 기록을 한 번만 경험치로 바꾸고 출전 중인 아군을 갱신한다', (version) => {
    const w = world();
    const snapshot = toSave(w, 0);
    const owned = { ...snapshot.owned, k016: { level: 3, stars: 4, dupes: 8, itemId: null, allowedMoves: [] } };
    const migrated = parseSave({ ...snapshot, version, owned })!;
    expect(migrated.owned.k016).toEqual({ level: 5, xp: 10, itemId: null, allowedMoves: [] });
    const restored = world(migrated);
    expect(restored.units.find((u) => u.side === 'ally' && u.speciesId === 'k016')?.level).toBe(5);
    const saved = toSave(restored, 0);
    expect(parseSave(saved)).toEqual(saved);
  });
  it('본 키 손상 → 백업, 둘 다 손상 → 새 게임', () => {
    const good = JSON.stringify(newSave(1000, 'kanto'));
    expect(loadOrNew('{bad', good, 9, 'kanto').source).toBe('backup');
    const r = loadOrNew('{bad', 'nope', 9, 'kanto');
    expect(r.source).toBe('new');
    expect(r.corrupt).toBe(true);
  });
  it('시계 역행: lastSeen은 줄지 않는다', () => {
    const w = world(null, 1, 10_000);
    const a = toSave(w, 50_000);
    w.save.lastSeen = a.lastSeen;
    const b = toSave(w, 20_000);
    expect(b.lastSeen).toBe(50_000);
  });
});
