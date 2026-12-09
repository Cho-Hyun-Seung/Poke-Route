import { BALANCE as B } from '../config/balance';
import { LAYOUT } from '../config/layout';
import { recordEncounter } from './discovery';
import { keepOutsideCenter } from './fieldMovement';
import { effectiveSlots, environmentAt, lureTypesAt, pickWeighted, totalWeight } from './environment';
import { currentLocation } from './journey';
import { makeWild, type World } from './state';

/** 6.2 스폰 타이머 진행. 대장 모드에서는 호출하지 않는다. */
export function spawnTick(w: World, dt: number): void {
  if (!currentLocation(w).slots.length) return;
  let wilds = 0;
  for (const u of w.units) if (u.side === 'wild') wilds++;
  while (wilds + w.spawnTimers.length < B.WILD_TARGET_COUNT) {
    w.spawnTimers.push(Math.round(w.rng.range(B.SPAWN_DELAY_MS[0], B.SPAWN_DELAY_MS[1])));
  }
  for (let i = w.spawnTimers.length - 1; i >= 0; i--) {
    const t = (w.spawnTimers[i] ?? 0) - dt;
    if (t <= 0) {
      w.spawnTimers.splice(i, 1);
      spawnOne(w);
    } else w.spawnTimers[i] = t;
  }
}

export function spawnOne(w: World): void {
  const h = currentLocation(w);
  const env = environmentAt(w.save.worldStartedAt, w.now);
  const lure = w.save.lure;
  const applyLure = lure && lureTypesAt(w.px, h).includes(lure.type);
  const boosts = w.save.encounterBoosts;
  const rareWeight = (boosts?.rare_incense ?? 0) > w.now ? B.RARE_WEIGHT_MULT : 1;
  const slots = effectiveSlots(w.px, h, env, applyLure ? lure.type : undefined, rareWeight);
  const total = totalWeight(slots);
  if (total <= 0) return;
  const slot = pickWeighted(slots, w.rng.next() * total);
  const g = LAYOUT.GRASS[w.rng.int(LAYOUT.GRASS.length)] ?? LAYOUT.GRASS[0];
  const point = { x: g.x + w.rng.next() * g.w, y: g.y + w.rng.next() * g.h };
  keepOutsideCenter(point);
  const u = makeWild(w, slot.speciesId, slot.level, w.save.stage, point.x, point.y);
  u.timerMs = Math.round(w.rng.range(B.WANDER_PAUSE_MS[0], B.WANDER_PAUSE_MS[1]));
  const shinyChance = (boosts?.shiny_incense ?? 0) > w.now ? B.SHINY_CHANCE_MULT : 1;
  if (w.rng.int(B.SHINY_ODDS) < shinyChance) u.shiny = true;
  w.units.push(u);
  if (applyLure) {
    lure.remaining--;
    if (lure.remaining === 0) delete w.save.lure;
  }
  w.events.push({ t: 'spawn', uid: u.uid, ...(u.shiny && { shinySpecies: u.speciesId }) });
  recordEncounter(w, u.speciesId);
}
