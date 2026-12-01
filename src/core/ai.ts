import { BALANCE as B } from '../config/balance';
import { LAYOUT } from '../config/layout';
import { casterArea, castMove, dist, needsModifier, resolveBurrow, speedFactor, tickBind } from './combat';
import { wildChaseSpeed } from './formulas';
import { getMove, getSpecies } from './pack';
import { findUnit, hasStatus, isExhausted, isTargetable, itemEffect, type World } from './state';
import { movePp, moveUnlock, queuedMove, regenPp, selectedMoves } from './moveset';
import { typeMult } from './typechart';
import type { Move, Unit } from './types';

const F = LAYOUT.FIELD;

export function clampToField(u: Unit): void {
  if (u.x < F.x) u.x = F.x;
  if (u.x > F.x + F.w) u.x = F.x + F.w;
  if (u.y < F.y) u.y = F.y;
  if (u.y > F.y + F.h) u.y = F.y + F.h;
}

/** 목표 지점으로 이동. 도착하면 true. */
export function moveToward(u: Unit, tx: number, ty: number, speed: number, dt: number, stopAt = 0): boolean {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= stopAt + B.ARRIVE_PX * 0.5) return true;
  const step = (speed * dt) / 1000;
  if (step <= 0) return false;
  u.faceX = dx;
  u.faceY = dy;
  if (step >= d - stopAt) {
    const k = (d - stopAt) / d;
    u.x += dx * k;
    u.y += dy * k;
    return true;
  }
  u.x += (dx / d) * step;
  u.y += (dy / d) * step;
  return false;
}

// ---------- 아군 ----------

function someoneHurt(w: World): boolean {
  for (const a of w.units)
    if (a.side === 'ally' && !isExhausted(a) && a.hp < a.maxHp * B.HEAL_THRESHOLD) return true;
  return false;
}

function shouldAutoCast(w: World, u: Unit, move: Move, target: Unit | null): boolean {
  // 회복 담당은 기존처럼 팀원이 다치면 자동 회복한다.
  if (move.kind === 'heal') return someoneHurt(w);
  if (!target || !w.save.autoSkill) return false;
  if (move.kind === 'buff') return w.units.some((a) => a.side === 'ally' && !isExhausted(a) && needsModifier(a, move));
  if (move.kind === 'debuff') {
    return needsModifier(target, move) || w.units.some((a) => a.side !== 'ally' && isTargetable(a) &&
      dist(u, a) <= (move.radius ?? 0) && needsModifier(a, move));
  }
  if (move.kind === 'status') {
    const susceptible = (t: Unit) => t.side !== 'boss' && !!move.status && !hasStatus(t, move.status.kind) &&
      !getSpecies(w.px, t.speciesId).types.some((type) => move.noEffectOn?.includes(type));
    const center = casterArea(move) ? u : target;
    return susceptible(target) || (!!move.radius && w.units.some((a) => a.side === 'wild' && isTargetable(a) &&
      dist(center, a) <= move.radius! && susceptible(a)));
  }
  return true;
}

export function chooseMove(w: World, u: Unit, target: Unit | null): { move: Move; skill: boolean } | null {
  const sp = getSpecies(w.px, u.speciesId);
  const allowed = selectedMoves(sp, w.save.owned[u.speciesId]);
  const queued = queuedMove(sp, u);
  if (queued && allowed.includes(queued) && u.level >= moveUnlock(sp, queued)) {
    const move = getMove(w.px, queued);
    if (movePp(sp, u, move) > 0 && (target || move.kind === 'heal' || move.kind === 'buff')) {
      return { move, skill: queued !== sp.moves[0] };
    }
  }
  // 유효한 특수 기술들을 순서대로 순환시킨다. 조건에 안 맞는 기술은 건너뛴다.
  const start = u.lastSkillId ? allowed.indexOf(u.lastSkillId) + 1 : 0;
  for (let i = 0; i < allowed.length; i++) {
    const id = allowed[(start + i) % allowed.length]!;
    if (id === sp.moves[0] || u.level < moveUnlock(sp, id)) continue;
    const move = getMove(w.px, id);
    if (movePp(sp, u, move) > 0 && shouldAutoCast(w, u, move, target)) return { move, skill: true };
  }
  return allowed.includes(sp.moves[0]) ? { move: getMove(w.px, sp.moves[0]), skill: false } : null;
}

function pickTarget(w: World, u: Unit): Unit | null {
  if (w.boss) {
    const b = findUnit(w, w.boss.uid);
    return b && isTargetable(b) ? b : null;
  }
  if (w.focus && w.focus.remainingMs > 0) {
    const f = findUnit(w, w.focus.wildId);
    if (f && isTargetable(f)) return f;
  }
  const sp = getSpecies(w.px, u.speciesId);
  const allowed = selectedMoves(sp, w.save.owned[u.speciesId]);
  let attack: Move | undefined;
  for (const id of allowed) {
    const move = getMove(w.px, id);
    if (move.power > 0 && u.level >= moveUnlock(sp, id)) {
      attack = move;
      break;
    }
  }
  let best: Unit | null = null;
  let bestMult = -1;
  let bestD = Infinity;
  let near: Unit | null = null;
  let nearD = Infinity;
  for (const o of w.units) {
    if (o.side !== 'wild' || !isTargetable(o)) continue;
    const d = dist(u, o);
    if (d < nearD) {
      nearD = d;
      near = o;
    }
    if (d <= B.TYPE_PREF_RADIUS) {
      const m = attack ? typeMult(attack.type, getSpecies(w.px, o.speciesId).types) : 1;
      if (m > bestMult || (m === bestMult && d < bestD)) {
        bestMult = m;
        bestD = d;
        best = o;
      }
    }
  }
  return best ?? near;
}

export function allyTick(w: World, u: Unit, dt: number): void {
  if (u.state === 'rest') {
    u.restMs = (u.restMs ?? 0) - dt;
    if (u.restMs <= 0) {
      u.restMs = 0;
      u.hp = u.maxHp;
      u.state = 'idle';
      u.timerMs = 0;
      w.events.push({ t: 'returned', uid: u.uid });
    }
    return;
  }
  if (u.state === 'retreat') {
    if (moveToward(u, LAYOUT.TRAINER.x, LAYOUT.TRAINER.y, u.moveSpeed, dt)) {
      u.state = 'rest';
      u.restMs = B.REST_MS;
    }
    return;
  }

  // PP·물건 회복
  const sp = getSpecies(w.px, u.speciesId);
  const he = itemEffect(w, u.itemId);
  regenPp(w.px, sp, u, dt, he?.kind === 'ppRegen' ? he.mult : 1);
  if (he?.kind === 'hpRegen' && u.hp < u.maxHp) {
    u.hp = Math.min(u.maxHp, u.hp + (u.maxHp * he.pctPerSec * dt) / 1000);
  }

  tickBind(w, u, dt);
  if (u.burrowMs && u.burrowMs > 0) {
    u.burrowMs -= dt;
    if (u.burrowMs <= 0) {
      u.burrowMs = 0;
      resolveBurrow(w, u);
    }
    return;
  }

  u.attackCooldownMs -= dt;
  u.timerMs = (u.timerMs ?? 0) - dt;
  let target = findUnit(w, u.targetUid) ?? null;
  if (target && !isTargetable(target)) target = null;
  const focusChanged = w.focus && w.focus.remainingMs > 0 && target?.uid !== w.focus.wildId;
  if (!target || (u.timerMs ?? 0) <= 0 || focusChanged) {
    target = pickTarget(w, u);
    u.targetUid = target?.uid ?? null;
    u.timerMs = B.TARGET_SCAN_MS;
  }

  const choice = chooseMove(w, u, target);
  if (!choice) {
    idleMove(u, dt);
    return;
  }
  const { move, skill } = choice;
  const canAct = u.attackCooldownMs <= 0 && !hasStatus(u, 'confuse');
  if (move.kind === 'heal' || move.kind === 'buff') {
    if (canAct) castMove(w, u, move, null, true);
    if (!target) idleMove(u, dt);
    else u.state = 'attack';
    return;
  }
  if (!target) {
    idleMove(u, dt);
    return;
  }
  const inRange = approach(w, u, target, move, dt);
  if (inRange && canAct) castMove(w, u, move, target, skill);
}

function idleMove(u: Unit, dt: number): void {
  const p = LAYOUT.ALLY_IDLE[u.slot ?? 0];
  u.state = 'idle';
  moveToward(u, p.x, p.y, u.moveSpeed * speedFactor(u), dt);
}

/** 사거리까지 접근. 사거리 안이면 true. */
function approach(w: World, u: Unit, t: Unit, m: Move, dt: number): boolean {
  const range = casterArea(m) ? Math.min(m.range ?? 0, m.radius ?? 0) : (m.range ?? 0) + (t.side === 'boss' ? 6 : 0);
  if (dist(u, t) <= range) {
    u.state = 'attack';
    u.faceX = t.x - u.x;
    u.faceY = t.y - u.y;
    return true;
  }
  u.state = 'chase';
  moveToward(u, t.x, t.y, u.moveSpeed * speedFactor(u), dt, range * 0.8);
  return dist(u, t) <= range;
}

// ---------- 야생 ----------

export function wildTick(w: World, u: Unit, dt: number): void {
  if (u.state === 'capturing' || u.state === 'fleeing') return;
  u.attackCooldownMs -= dt;
  const sp = getSpecies(w.px, u.speciesId);
  if (u.aggroUid != null) {
    const t = findUnit(w, u.aggroUid);
    if (!t || isExhausted(t)) {
      u.aggroUid = null;
      u.state = 'wander';
    } else if (t.burrowMs && t.burrowMs > 0) {
      return; // 잠복 중에는 기다린다
    } else {
      u.state = 'chase';
      const basic = getMove(w.px, sp.moves[0]);
      const range = basic.range ?? 0;
      if (dist(u, t) > range) moveToward(u, t.x, t.y, wildChaseSpeed(sp) * speedFactor(u), dt, range * 0.8);
      if (dist(u, t) <= range && u.attackCooldownMs <= 0 && !hasStatus(u, 'confuse')) {
        castMove(w, u, basic, t, false);
      }
      return;
    }
  }
  // 배회
  if ((u.timerMs ?? 0) > 0) {
    u.timerMs = (u.timerMs ?? 0) - dt;
    return;
  }
  if (!u.wanderTo) {
    const m = B.FIELD_MARGIN_PX;
    u.wanderTo = { x: F.x + m + w.rng.next() * (F.w - 2 * m), y: F.y + m + w.rng.next() * (F.h - 2 * m) };
  }
  if (moveToward(u, u.wanderTo.x, u.wanderTo.y, u.moveSpeed * speedFactor(u), dt)) {
    u.wanderTo = undefined;
    u.timerMs = Math.round(w.rng.range(B.WANDER_PAUSE_MS[0], B.WANDER_PAUSE_MS[1]));
  }
}

/** 6.4-6 겹침 방지 */
export function separate(w: World): void {
  const us = w.units;
  const min = B.SEPARATION_PX;
  for (let i = 0; i < us.length; i++) {
    const a = us[i];
    if (!a || a.state === 'capturing' || a.state === 'fleeing' || a.state === 'rest') continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j];
      if (!b || b.state === 'capturing' || b.state === 'fleeing' || b.state === 'rest') continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) {
        dx = a.uid < b.uid ? 1 : -1;
        dy = 0;
        d = 1;
      }
      const push = (min - d) / 2;
      const nx = dx / d;
      const ny = dy / d;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
    }
  }
  for (const u of us) clampToField(u);
}

