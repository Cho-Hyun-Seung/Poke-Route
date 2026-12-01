import { BALANCE } from '../config/balance';
import { MAX_ALLOWED_MOVES } from './moveset';
import { newSave } from './state';
import type { Pack, SaveData } from './types';

export const STARTER_IDS = ['k001', 'k004', 'k007'] as const;
export type StarterId = (typeof STARTER_IDS)[number];

export function newAdventure(pack: Pack, starterId: StarterId, now: number): SaveData {
  const species = pack.species.find((entry) => entry.id === starterId);
  if (!species) throw new Error(`팩에서 첫 파트너를 찾을 수 없습니다: ${starterId}`);

  const save = newSave(now, pack.id, pack.journey.start);
  save.starterId = starterId;
  save.party[0] = starterId;
  // 선물로만 받는 파트너도 별 승급용 재포획 없이 최종 진화할 수 있다.
  save.owned[starterId] = {
    level: BALANCE.START_LEVEL, stars: BALANCE.START_STARS, dupes: 0, itemId: null,
    allowedMoves: species.moves.slice(0, MAX_ALLOWED_MOVES),
  };
  save.dex.push(starterId);
  return save;
}
