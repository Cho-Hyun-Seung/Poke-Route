import { BALANCE } from '../config/balance';
import { consolidateFamilies } from './families';
import { wildTick } from './ai';
import { currentLocation } from './journey';
import { isExhausted, makeTrainerPokemon, resetField, type World } from './state';
import type { CommandResult, SaveData, Unit } from './types';

function sendOpponent(w: World): void {
  const opponent = currentLocation(w).gym!.opponents[w.gym!.opponentIndex]!;
  w.units.push(makeTrainerPokemon(w, opponent.speciesId, opponent.level));
}

export function startGym(w: World, locationId: string, confirmed: SaveData['party']): CommandResult {
  if (w.gym) return { ok: false, reason: 'inGym' };
  if (w.boss) return { ok: false, reason: 'inBoss' };
  if (w.save.locationId !== locationId || !currentLocation(w).gym) return { ok: false, reason: 'gymLocation' };
  const party = w.save.party;
  if (!party.some(Boolean)) return { ok: false, reason: 'party' };
  if (party.some((id, i) => id !== confirmed[i])) return { ok: false, reason: 'gymPartyChanged' };
  resetField(w);
  w.gym = { opponentIndex: 0, remainingMs: BALANCE.GYM_DURATION_MS };
  sendOpponent(w);
  return { ok: true };
}

export function trainerTick(w: World, opponent: Unit, dt: number): void {
  if (opponent.hp <= 0) return;
  const target = w.units.find((u) => u.side === 'ally' && !isExhausted(u));
  if (!target) return;
  opponent.aggroUid = target.uid;
  wildTick(w, opponent, dt);
}

export function advanceGym(w: World, dt: number): void {
  const run = w.gym!;
  const place = currentLocation(w);
  const opponent = w.units.find((u) => u.side === 'trainer')!;
  run.remainingMs -= dt;
  const defeated = opponent.hp <= 0;
  const won = defeated && run.opponentIndex + 1 === place.gym!.opponents.length;
  if (won || run.remainingMs <= 0 || !w.units.some((u) => u.side === 'ally' && !isExhausted(u))) {
    const badgeEarned = won && !w.save.gymBadges!.includes(place.id);
    if (badgeEarned) w.save.gymBadges!.push(place.id);
    consolidateFamilies(w.px, w.save);
    resetField(w);
    w.events.push({ t: 'gymEnd', locationId: place.id, won, badgeEarned });
  } else if (defeated) {
    w.units.splice(w.units.indexOf(opponent), 1);
    run.opponentIndex++;
    sendOpponent(w);
  }
}
