import { BALANCE as B } from '../config/balance';
import { moveToward } from './fieldMovement';
import { removeUnit } from './capture';
import { dist, exhaust, statFactor } from './combat';
import { recordEncounter } from './discovery';
import { getSpecies } from './pack';
import { bossAtk, bossMaxHp, catchCoinsRaw, researchStatMultiplier, zoneOf } from './formulas';
import { awardEncounterXp, registerCapture } from './progression';
import { refreshResearch } from './research';
import { bossLocation } from './journey';
import { findUnit, isExhausted, isTargetable, makeBossUnit, type World } from './state';

export type BossCheck = { ok: true } | { ok: false; reason: string };

/** 6.8-1 */
export function canChallenge(w: World): BossCheck {
  const s = w.save;
  if (w.gym) return { ok: false, reason: 'inGym' };
  if (w.boss) return { ok: false, reason: 'inBoss' };
  if (s.stage % 10 !== 0) return { ok: false, reason: 'stage' };
  if (s.stageCaptures < B.STAGE_CAPTURES) return { ok: false, reason: 'captures' };
  const z = zoneOf(w.px, s.stage);
  const rec = s.bosses[z.bossId];
  if (rec.caught) return { ok: false, reason: 'caught' };
  if (s.locationId !== bossLocation(w).id) return { ok: false, reason: 'bossLocation' };
  if (w.now < rec.nextTryAt) return { ok: false, reason: 'cooldown' };
  if (!w.units.some((u) => u.side === 'ally')) return { ok: false, reason: 'party' };
  return { ok: true };
}

export function startBoss(w: World): BossCheck {
  const c = canChallenge(w);
  if (!c.ok) return c;
  const z = zoneOf(w.px, w.save.stage);
  for (let i = w.units.length - 1; i >= 0; i--) if (w.units[i]?.side === 'wild') w.units.splice(i, 1);
  w.spawnTimers.length = 0;
  w.focus = null;
  const maxHp = bossMaxHp(w.save.stage);
  const rec = w.save.bosses[z.bossId];
  const u = makeBossUnit(w, z.bossSpeciesId, z.bossLevel, maxHp, rec.hpLeft ?? maxHp);
  w.units.push(u);
  w.boss = { bossId: z.bossId, uid: u.uid, stage: w.save.stage, remainingMs: B.BOSS_DURATION_MS, attackMs: B.BOSS_ATTACK_MS };
  for (const a of w.units) if (a.side === 'ally') a.targetUid = null;
  w.events.push({ t: 'bossStart', bossId: z.bossId });
  recordEncounter(w, u.speciesId);
  return { ok: true };
}

export function bossTick(w: World, dt: number): void {
  const run = w.boss;
  if (!run) return;
  const b = findUnit(w, run.uid);
  if (!b) {
    w.boss = null;
    return;
  }
  if (b.hp <= 0) return endBoss(w, true);
  run.remainingMs -= dt;
  // 이동
  let near = null as typeof b | null;
  let nd = Infinity;
  for (const a of w.units) {
    if (a.side !== 'ally' || !isTargetable(a)) continue;
    const d = dist(a, b);
    if (d < nd) {
      nd = d;
      near = a;
    }
  }
  if (near) moveToward(b, near.x, near.y, B.BOSS_SPEED * statFactor(b, 'speed'), dt, 6);
  // 범위 공격
  run.attackMs -= dt * statFactor(b, 'speed');
  if (run.attackMs <= 0) {
    run.attackMs += B.BOSS_ATTACK_MS;
    b.actSeq = (b.actSeq ?? 0) + 1;
    const moveId = getSpecies(w.px, b.speciesId).moves[0];
    w.events.push({ t: 'cast', src: b.uid, moveId, dst: null });
    const attack = bossAtk(run.stage) * statFactor(b, 'attack');
    const accuracy = statFactor(b, 'accuracy');
    for (const a of w.units) {
      if (a.side !== 'ally' || !isTargetable(a) || dist(a, b) > B.BOSS_RADIUS_PX) continue;
      if (accuracy < 1 && w.rng.next() >= accuracy) {
        w.events.push({ t: 'miss', src: b.uid, dst: a.uid, moveId });
        continue;
      }
      const defense = statFactor(a, 'defense') * researchStatMultiplier(w.save, getSpecies(w.px, a.speciesId));
      const dmg = Math.max(1, Math.round(attack / defense));
      const dealt = Math.min(a.hp, dmg);
      a.hp -= dealt;
      w.events.push({ t: 'hit', src: b.uid, dst: a.uid, moveId, dmg, mult: 1 });
      if (a.hp <= 0) exhaust(w, a);
    }
  }
  const allies = w.units.filter((a) => a.side === 'ally');
  if (allies.length === 0 || allies.every(isExhausted)) return endBoss(w, false);
  if (run.remainingMs <= 0) return endBoss(w, false);
}

/** 6.8-5 */
export function endBoss(w: World, caught: boolean): void {
  const run = w.boss;
  if (!run) return;
  const b = findUnit(w, run.uid);
  const s = w.save;
  const z = zoneOf(w.px, run.stage);
  const rec = s.bosses[run.bossId];
  if (caught) {
    const dexBefore = s.dex.length;
    const opponent = b ?? { speciesId: z.bossSpeciesId, level: z.bossLevel };
    const gain = registerCapture(w, opponent, B.CAPTURE_XP);
    awardEncounterXp(w, opponent.level, gain);
    refreshResearch(w);
    s.coins += Math.round(catchCoinsRaw(run.stage, dexBefore) * B.BOSS_COIN_MULT);
    s.items[z.bossItemId] = (s.items[z.bossItemId] ?? 0) + 1;
    w.events.push({ t: 'itemDrop', itemId: z.bossItemId });
    rec.caught = true;
    rec.hpLeft = null;
    const prevStage = s.stage;
    s.stage = Math.min(30, s.stage + 1);
    s.maxStage = Math.max(s.maxStage, s.stage);
    s.stageCaptures = 0;
    if (s.stage !== prevStage) w.events.push({ t: 'stageUp', stage: s.stage });
    if (run.bossId === 'b1') s.stats.boss1AtPlayMs = s.stats.playMs;
    if (b) removeUnit(w, b);
    w.boss = null;
    w.events.push({ t: 'bossEnd', bossId: run.bossId, caught: true });
  } else {
    rec.hpLeft = b ? b.hp : rec.hpLeft;
    rec.nextTryAt = w.now + B.BOSS_COOLDOWN_MS;
    if (b) removeUnit(w, b);
    w.boss = null;
    w.events.push({ t: 'bossEnd', bossId: run.bossId, caught: false });
  }
  for (const a of w.units) if (a.side === 'ally') a.targetUid = null;
}
