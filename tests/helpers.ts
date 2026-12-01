import { loadPack } from '../tools/load-packs';
import { startCapture } from '../src/core/capture';
import { makeWild, newSave, type World } from '../src/core/state';
import { indexPack } from '../src/core/pack';
import { createWorld } from '../src/core/world';
import type { SaveData } from '../src/core/types';

export const kanto = loadPack('kanto');
export const placeholder = loadPack('placeholder');
export const px = indexPack(kanto);
export const sp = (id: string) => {
  const s = px.species.get(id);
  if (!s) throw new Error(id);
  return s;
};
/** 도입부 추가 전에 구구와 꼬렛으로 시작한 여행 기록. */
export function legacySave(now = 0): SaveData {
  const save = newSave(now, 'kanto');
  save.party = ['k016', 'k019', null];
  save.dex = ['k016', 'k019'];
  for (const id of save.dex) save.owned[id] = { level: 3, stars: 1, dupes: 0, itemId: null };
  return save;
}
export function world(save: SaveData | null = null, seed = 1, now = 0) {
  const w = createWorld(kanto, save ?? legacySave(now), seed, now);
  if (!save) w.rng.state = seed >>> 0;
  return w;
}

/** rng.next를 고정 수열로 바꾼다(소진되면 0.5). */
export function stubRng(w: World, seq: number[]): void {
  const q = [...seq];
  w.rng.next = () => (q.length ? (q.shift() as number) : 0.5);
}
export function addWild(w: World, id: string, level = 3, x = 90, y = 100) {
  const u = makeWild(w, id, level, w.save.stage, x, y);
  w.units.push(u);
  return u;
}
export function capturingWild(w: World, id: string, lastHitUid: number | null = null) {
  const u = addWild(w, id);
  startCapture(w, u, lastHitUid);
  return u;
}
