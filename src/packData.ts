import journey from '@pack/journey.json';
import items from '@pack/items.json';
import moves from '@pack/moves.json';
import species from '@pack/species.json';
import zones from '@pack/zones.json';
import { parsePack } from './core/pack';
import type { Pack } from './core/types';

export function loadActivePack(): Pack {
  return parsePack({ id: __PACK_ID__, species, moves, zones, items, journey });
}
