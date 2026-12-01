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
