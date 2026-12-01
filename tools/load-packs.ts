import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parsePack } from '../src/core/pack';
import type { Pack } from '../src/core/types';

export function readPackRaw(id: 'kanto' | 'placeholder'): unknown {
  const dir = resolve(import.meta.dirname, '..', 'packs', id);
  const j = (f: string) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as unknown;
  return { id, species: j('species.json'), moves: j('moves.json'), zones: j('zones.json'), journey: j('journey.json'), items: j('items.json') };
}
export function loadPack(id: 'kanto' | 'placeholder'): Pack {
  return parsePack(readPackRaw(id));
}
