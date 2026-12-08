import { BALANCE } from '../config/balance';
import { MAX_ALLOWED_MOVES } from './moveset';
import { newSave } from './state';
import type { Pack, SaveData } from './types';

export const STARTER_IDS = ['k001', 'k004', 'k007'] as const;
export type StarterId = (typeof STARTER_IDS)[number];
export const TRAINER_NAME_MAX_LENGTH = 16;
export interface StarterSelection {
  starterId: StarterId;
  trainerName: string;
}
export type AdventureStart = StarterId | StarterSelection;

export function newAdventure(pack: Pack, selection: AdventureStart, now: number): SaveData {
  const starterId = typeof selection === 'string' ? selection : selection.starterId;
  const species = pack.species.find((entry) => entry.id === starterId);
  if (!species) throw new Error(`팩에서 첫 파트너를 찾을 수 없습니다: ${starterId}`);

  const save = newSave(now, pack.id, pack.journey.start);
  if (typeof selection !== 'string') save.trainerName = selection.trainerName;
  save.starterId = starterId;
  save.party[0] = starterId;
  save.owned[starterId] = {
    level: BALANCE.START_LEVEL, xp: 0, itemId: null,
    allowedMoves: species.moves.slice(0, MAX_ALLOWED_MOVES),
  };
  save.dex.push(starterId);
  return save;
}
