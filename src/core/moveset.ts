import { skillUnlock } from './formulas';
import { getMove, type PackIndex } from './pack';
import type { Move, OwnedEntry, Species, Unit } from './types';

export const MAX_ALLOWED_MOVES = 3;

export function selectedMoves(sp: Species, owned?: OwnedEntry): string[] {
  return owned?.allowedMoves ?? sp.moves.slice(0, 2);
}

export function moveUnlock(sp: Species, moveId: string): number {
  const index = sp.moves.indexOf(moveId);
  if (index === 0) return 1;
  if (index === 1) return skillUnlock(sp);
  return sp.learnLevels[index] ?? Infinity;
}

export function learnedMoves(sp: Species, level: number, ids: readonly string[] = sp.moves): string[] {
  return ids.filter((id) => moveUnlock(sp, id) <= level);
}

export function movePp(sp: Species, u: Unit | undefined, m: Move): number {
  if (m.id === sp.moves[0]) return Infinity;
  if (m.id === sp.moves[1]) return u?.pp ?? m.maxPp;
  return u?.moveEnergy?.[m.id]?.pp ?? m.maxPp;
}

export function cancelUnavailable(sp: Species, u: Unit, allowed: string[]): void {
  if (u.bind && !allowed.includes(u.bind.moveId ?? sp.moves[1])) u.bind = null;
  if (u.burrowMs && !allowed.includes(u.burrowMoveId ?? sp.moves[1])) {
    u.burrowMs = 0;
    u.burrowTargetUid = null;
    delete u.burrowMoveId;
  }
}

export function spendPp(sp: Species, u: Unit, m: Move): void {
  const pp = movePp(sp, u, m);
  if (!Number.isFinite(pp)) return;
  if (m.id === sp.moves[1]) {
    u.pp = Math.max(0, pp - 1);
  } else {
    const energy = (u.moveEnergy ??= {});
    energy[m.id] = { pp: Math.max(0, pp - 1), timerMs: energy[m.id]?.timerMs ?? 0 };
  }
}

/** 이미 금지한 기술도 남은 시간은 계속 흐른다. */
export function tickMoveCooldowns(u: Unit, elapsed: number): void {
  if (!u.moveCooldowns) return;
  for (const [id, timer] of Object.entries(u.moveCooldowns)) {
    timer.remainingMs -= elapsed;
    if (timer.remainingMs <= 0) delete u.moveCooldowns[id];
  }
}

export function ppRechargeInterval(move: Move, multiplier: number): number {
  return move.ppRegenSec * 1000 * multiplier;
}

export function regenPp(px: PackIndex, sp: Species, u: Unit, elapsed: number, multiplier: number): void {
  const primary = getMove(px, sp.moves[1]);
  if ((u.pp ?? primary.maxPp) < primary.maxPp) {
    const interval = ppRechargeInterval(primary, multiplier);
    const timer = (u.ppTimerMs ?? 0) + elapsed;
    u.pp = Math.min(primary.maxPp, (u.pp ?? 0) + Math.floor(timer / interval));
    u.ppTimerMs = u.pp === primary.maxPp ? 0 : timer % interval;
  }
  if (!u.moveEnergy) return;
  for (const [id, energy] of Object.entries(u.moveEnergy)) {
    const move = px.moves.get(id);
    if (!move || !sp.moves.includes(id)) {
      delete u.moveEnergy[id];
      continue;
    }
    const interval = ppRechargeInterval(move, multiplier);
    const timer = energy.timerMs + elapsed;
    energy.pp = Math.min(move.maxPp, energy.pp + Math.floor(timer / interval));
    energy.timerMs = timer % interval;
    if (energy.pp >= move.maxPp) delete u.moveEnergy[id];
  }
}
