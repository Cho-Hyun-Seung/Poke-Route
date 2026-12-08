import { BALANCE as B } from '../config/balance';
import { baseChance, pCatch } from './formulas';
import { getSpecies } from './pack';
import { advanceAfterCapture, awardEncounterXp, captureCoins, fleeCoins, registerCapture } from './progression';
import { refreshResearch } from './research';
import { findUnit, hasStatus, itemEffect, type World } from './state';
import type { Unit } from './types';

/** 6.6-1 */
export function startCapture(w: World, u: Unit, lastHitUid: number | null): void {
  if (u.side !== 'wild' || u.state === 'capturing' || u.state === 'fleeing') return;
  const sp = getSpecies(w.px, u.speciesId);
  const s = w.save;
  let ball = s.ball;
  if (ball !== 'poke') {
    const stock = s.ballStock[ball];
    if (stock > 0) s.ballStock[ball]--;
    else ball = 'poke';
    if (stock <= 1) s.ball = 'poke';
  }
  u.hp = 0;
  u.state = 'capturing';
  u.aggroUid = null;
  u.targetUid = null;
  const base = baseChance(sp, ball, hasStatus(u, 'paralyze'), s.pity[sp.id] ?? 0);
  u.capture = { elapsedMs: 0, tapBonus: false, lastHitUid, baseChance: base, ball };
  w.events.push({ t: 'captureStart', uid: u.uid, p: u.shiny ? 1 : pCatch(base, false) });
}

export function tapInWindow(elapsedMs: number): boolean {
  return elapsedMs >= B.TAP_WINDOW_MS[0] && elapsedMs <= B.TAP_WINDOW_MS[1];
}

/** 6.6-2 */
export function captureTap(w: World, u: Unit): boolean {
  if (u.state !== 'capturing' || !u.capture || u.shiny || u.capture.tapBonus) return false;
  if (!tapInWindow(u.capture.elapsedMs)) return false;
  u.capture.tapBonus = true;
  return true;
}

/** 6.6-3~6 연출이 끝난 야생의 판정 */
export function resolveCapture(w: World, u: Unit): void {
  const c = u.capture;
  if (!c || u.state !== 'capturing') return;
  delete u.capture;
  const sp = getSpecies(w.px, u.speciesId);
  const p = u.shiny ? 1 : pCatch(c.baseChance, c.tapBonus);
  let success = w.rng.next() < p;
  const lastHit = findUnit(w, c.lastHitUid);
  if (!success && lastHit && itemEffect(w, lastHit.itemId)?.kind === 'recatch') success = w.rng.next() < p;
  const stage = u.spawnStage ?? w.save.stage;
  const dexBefore = w.save.dex.length;

  const gain = success ? registerCapture(w, u) : null;
  if (gain) {
    const lucky = itemEffect(w, lastHit?.itemId);
    const coins = captureCoins(stage, dexBefore, gain.wasMaxLevel, lucky?.kind === 'coinOnCatch' ? lucky.mult : 1);
    w.save.coins += coins;
    w.save.stats.captures += 1;
    w.events.push({ t: 'captureEnd', uid: u.uid, success: true, speciesId: sp.id, ...(u.shiny && { shiny: true, companion: gain.companion }), isNew: gain.isNew, coins, xp: gain.xp });
    if (w.rng.next() < B.ITEM_DROP_CHANCE && w.px.pack.items.length > 0) {
      const it = w.px.pack.items[w.rng.int(w.px.pack.items.length)];
      if (it) {
        w.save.items[it.id] = (w.save.items[it.id] ?? 0) + 1;
        w.events.push({ t: 'itemDrop', itemId: it.id });
      }
    }
    removeUnit(w, u);
    advanceAfterCapture(w.save, w.px, w.events);
  } else {
    const coins = fleeCoins(stage, dexBefore);
    w.save.coins += coins;
    w.save.stats.fled += 1;
    if (sp.rarity === 'rare') w.save.pity[sp.id] = (w.save.pity[sp.id] ?? 0) + B.PITY_STEP;
    u.state = 'fleeing';
    u.fadeMs = B.FLEE_FADE_MS;
    w.events.push({ t: 'captureEnd', uid: u.uid, success: false, speciesId: sp.id, isNew: false, coins, xp: 0 });
  }
  awardEncounterXp(w, u.level, gain);
  if (gain?.isNew || (!w.save.research && success)) refreshResearch(w);
}

export function removeUnit(w: World, u: Unit): void {
  const i = w.units.indexOf(u);
  if (i >= 0) w.units.splice(i, 1);
  if (w.focus?.wildId === u.uid) w.focus = null;
}
