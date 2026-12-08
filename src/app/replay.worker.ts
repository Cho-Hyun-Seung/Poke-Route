import './browserValidation';
import { applyOffline, createWorld, toSave } from '../core/world';
import type { Pack, SaveData } from '../core/types';

self.onmessage = (event: MessageEvent<{ pack: Pack; save: SaveData; until: number }>) => {
  const { pack, save, until } = event.data;
  const w = createWorld(pack, save, 0, save.lastSeen);
  const report = applyOffline(w, until);
  self.postMessage({ save: toSave(w, w.now), report });
};
