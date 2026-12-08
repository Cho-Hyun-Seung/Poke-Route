import { BALANCE as B } from '../config/balance';
import { environmentAt } from './environment';
import { currentLocation, isIndoors } from './journey';
import { bossDef, defMult, moveDurationMs, researchStatMultiplier } from './formulas';
import { getMove, getSpecies } from './pack';
import { spendPp } from './moveset';
import { zoneBonus } from './progression';
import { startCapture } from './capture';
import { findUnit, hasStatus, isExhausted, isTargetable, itemEffect, type World } from './state';
import { isSpecialType, typeMult } from './typechart';
import type { ModifierStat, Move, StatusKind, Unit } from './types';

export function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isEnemy(a: Unit, b: Unit): boolean {
  return a.side === 'ally' ? b.side !== 'ally' : b.side === 'ally';
}

/** 6.5 명중 판정. 1~99에서만 난수를 소모한다. */
export function rollHit(w: World, m: Move, src?: Unit): boolean {
  if (m.source.accuracy === null) return true;
  const acc = m.source.accuracy * (src ? statFactor(src, 'accuracy') : 1);
  if (acc >= 100) return true;
  return w.rng.next() < acc / 100;
}

export function addStatus(u: Unit, kind: StatusKind, ms: number): void {
  for (const s of u.statuses) {
    if (s.kind === kind) {
      s.remainingMs = ms;
      return;
    }
  }
  u.statuses.push({ kind, remainingMs: ms });
}

export function casterArea(m: Move): boolean {
  return m.kind === 'debuff' || (m.kind === 'status' && m.status?.kind === 'slow' && m.radius !== undefined);
}

export function statFactor(u: Unit, stat: ModifierStat): number {
  let factor = 1;
  for (const mod of u.modifiers ?? []) if (mod.stat === stat) factor *= mod.multiplier;
  return factor;
}

export function needsModifier(u: Unit, m: Move): boolean {
  const effect = m.modifier;
  if (!effect) return false;
  return !u.modifiers?.some((mod) => mod.stat === effect.stat &&
    (effect.multiplier > 1 ? mod.multiplier >= effect.multiplier : mod.multiplier <= effect.multiplier));
}

function applyModifier(w: World, src: Unit, dst: Unit, m: Move): void {
  const effect = m.modifier;
  if (!effect) return;
  const list = (dst.modifiers ??= []);
  const entry = list.find((mod) => mod.stat === effect.stat && (mod.multiplier > 1) === (effect.multiplier > 1));
  if (entry) {
    if (entry.multiplier !== effect.multiplier && !needsModifier(dst, m)) return;
    entry.multiplier = effect.multiplier;
    entry.remainingMs = effect.durationSec * 1000;
  } else {
    list.push({ stat: effect.stat, multiplier: effect.multiplier, remainingMs: effect.durationSec * 1000 });
  }
  w.events.push({ t: 'modifier', src: src.uid, dst: dst.uid, moveId: m.id, stat: effect.stat });
}

export function tickStatuses(u: Unit, dt: number): void {
  if (u.modifiers) {
    for (let i = u.modifiers.length - 1; i >= 0; i--) {
      const mod = u.modifiers[i]!;
      mod.remainingMs -= dt;
      if (mod.remainingMs <= 0) u.modifiers.splice(i, 1);
    }
    if (!u.modifiers.length) delete u.modifiers;
  }
  for (let i = u.statuses.length - 1; i >= 0; i--) {
    const s = u.statuses[i];
    if (!s) continue;
    s.remainingMs -= dt;
    if (s.remainingMs <= 0) u.statuses.splice(i, 1);
  }
}

export function effectiveInterval(u: Unit): number {
  return u.attackIntervalMs / statFactor(u, 'speed') * (hasStatus(u, 'paralyze') ? B.PARALYZE_INTERVAL_MULT : 1);
}
export function speedFactor(u: Unit): number {
  if (hasStatus(u, 'rooted')) return 0;
  let f = statFactor(u, 'speed');
  if (hasStatus(u, 'paralyze')) f *= B.PARALYZE_SPEED_MULT;
  if (hasStatus(u, 'slow')) f *= B.SLOW_SPEED_MULT;
  return f;
}

/** 6.1 피해식. 난수 1회(편차) 소모. */
export function computeDamage(w: World, src: Unit, dst: Unit, m: Move): { dmg: number; mult: number } {
  const special = isSpecialType(m.type);
  const offense = special ? src.spAtk : src.atk * statFactor(src, 'attack');
  const tsp = getSpecies(w.px, dst.speciesId);
  const defenseBonus = dst.side === 'ally' ? researchStatMultiplier(w.save, tsp) : 1;
  const defStat = (special ? tsp.base.spDef : tsp.base.def * statFactor(dst, 'defense')) * defenseBonus;
  const mult = typeMult(m.type, tsp.types);
  let itemMult = 1;
  let zb = 1;
  if (src.side === 'ally') {
    const sp = getSpecies(w.px, src.speciesId);
    const e = itemEffect(w, src.itemId);
    if (e?.kind === 'basicDamage' && m.id === sp.moves[0]) itemMult = e.mult;
    zb = zoneBonus(w.save, w.px);
  }
  const jitter = w.rng.range(B.DAMAGE_JITTER[0], B.DAMAGE_JITTER[1]);
  const raw = ((offense * m.power) / B.POWER_DIVISOR) * defMult(defStat) * mult * itemMult * zb * jitter;
  const sub = dst.side === 'boss' && w.boss ? bossDef(w.boss.stage) : 0;
  return { dmg: Math.max(1, Math.round(raw - sub)), mult };
}

/** 피해 적용. 실제 깎은 HP를 돌려준다. */
export function applyDamage(w: World, src: Unit, dst: Unit, m: Move): number {
  const { dmg, mult } = computeDamage(w, src, dst, m);
  const dealt = Math.min(dst.hp, dmg);
  dst.hp -= dealt;
  w.events.push({ t: 'hit', src: src.uid, dst: dst.uid, moveId: m.id, dmg, mult });
  onDamaged(w, src, dst);
  return dealt;
}

export function onDamaged(w: World, src: Unit, dst: Unit): void {
  if (dst.side === 'wild') {
    if (dst.hp <= 0) {
      startCapture(w, dst, src.side === 'ally' ? src.uid : null);
      return;
    }
    if (src.side === 'ally' && dst.aggroUid == null) {
      dst.aggroUid = src.uid;
      dst.state = 'chase';
      dst.wanderTo = undefined;
    }
  } else if (dst.side === 'ally' && dst.hp <= 0) {
    exhaust(w, dst);
  }
}

export function exhaust(w: World, u: Unit): void {
  if (isExhausted(u)) return;
  u.hp = 0;
  u.state = 'retreat';
  u.targetUid = null;
  u.bind = null;
  u.burrowMs = 0;
  u.burrowTargetUid = null;
  w.events.push({ t: 'exhausted', uid: u.uid });
  // 이 아군을 노리던 야생은 배회로 돌아간다(6.3-3)
  for (const o of w.units) {
    if (o.side === 'wild' && o.aggroUid === u.uid) {
      o.aggroUid = null;
      o.state = 'wander';
    }
  }
}

function statusBlocked(w: World, m: Move, dst: Unit): boolean {
  if (dst.side === 'boss') return true;
  if (!m.noEffectOn) return false;
  const tsp = getSpecies(w.px, dst.speciesId);
  return tsp.types.some((t) => m.noEffectOn?.includes(t));
}

/** 반경 안 적 유효 대상(중심 포함) */
function areaTargets(w: World, src: Unit, cx: number, cy: number, r: number, out: Unit[]): Unit[] {
  out.length = 0;
  for (const o of w.units) if (isEnemy(src, o) && isTargetable(o) && Math.hypot(o.x - cx, o.y - cy) <= r) out.push(o);
  return out;
}
const scratch: Unit[] = [];

/** 행동 시작(6.5). 쿨다운·PP는 여기서 소모한다. */
export function castMove(w: World, src: Unit, m: Move, target: Unit | null, isSkill: boolean): void {
  src.actSeq = (src.actSeq ?? 0) + 1;
  if (src.side === 'ally') {
    const durationMs = moveDurationMs(m, effectiveInterval(src));
    (src.moveCooldowns ??= {})[m.id] = { remainingMs: durationMs, durationMs };
    if (isSkill) {
      spendPp(getSpecies(w.px, src.speciesId), src, m);
      src.lastSkillId = m.id;
    }
  } else {
    src.attackCooldownMs = effectiveInterval(src);
  }
  if (target) {
    src.faceX = target.x - src.x;
    src.faceY = target.y - src.y;
  }
  const centered = m.kind === 'buff' || casterArea(m);
  w.events.push({ t: 'cast', src: src.uid, moveId: m.id, dst: centered ? null : target?.uid ?? null });

  switch (m.kind) {
    case 'buff':
      for (const ally of w.units) {
        if (ally.side === src.side && ally.hp > 0 && !isExhausted(ally)) applyModifier(w, src, ally, m);
      }
      return;
    case 'debuff': {
      const enemies = areaTargets(w, src, src.x, src.y, m.radius ?? 0, scratch);
      if (!enemies.length) return;
      if (!rollHit(w, m, src)) {
        w.events.push({ t: 'miss', src: src.uid, dst: enemies[0]!.uid, moveId: m.id });
        return;
      }
      for (const enemy of enemies) {
        applyModifier(w, src, enemy, m);
        if (enemy.side === 'wild' && src.side === 'ally' && enemy.aggroUid == null) {
          enemy.aggroUid = src.uid;
          enemy.state = 'chase';
        }
      }
      return;
    }
    case 'heal':
      castHeal(w, src, m);
      return;
    case 'attack':
    case 'drain': {
      if (!target) return;
      if (!rollHit(w, m, src)) {
        w.events.push({ t: 'miss', src: src.uid, dst: target.uid, moveId: m.id });
        return;
      }
      const dealt = applyDamage(w, src, target, m);
      if (m.kind === 'drain' && m.drainPct && !isExhausted(src)) {
        const amount = Math.min(src.maxHp - src.hp, Math.round(dealt * m.drainPct));
        if (amount > 0) {
          src.hp += amount;
          w.events.push({ t: 'heal', src: src.uid, dst: src.uid, amount });
        }
      }
      return;
    }
    case 'area': {
      if (!target) return;
      const list = areaTargets(w, src, target.x, target.y, m.radius ?? 0, scratch).slice();
      if (list.length === 0) return;
      if (!rollHit(w, m, src)) {
        w.events.push({ t: 'miss', src: src.uid, dst: target.uid, moveId: m.id });
        return;
      }
      for (const o of list) if (isTargetable(o)) applyDamage(w, src, o, m);
      return;
    }
    case 'status': {
      if (!target || !m.status) return;
      const center = casterArea(m) ? src : target;
      const cand = m.radius
        ? areaTargets(w, src, center.x, center.y, m.radius, scratch).slice()
        : isTargetable(target)
          ? [target]
          : [];
      const hits: Unit[] = [];
      for (const o of cand) {
        if (statusBlocked(w, m, o)) w.events.push({ t: 'noEffect', src: src.uid, dst: o.uid });
        else hits.push(o);
      }
      if (hits.length === 0) return;
      if (!rollHit(w, m, src)) {
        w.events.push({ t: 'miss', src: src.uid, dst: target.uid, moveId: m.id });
        return;
      }
      for (const o of hits) {
        addStatus(o, m.status.kind, m.status.durationSec * 1000);
        w.events.push({ t: 'status', dst: o.uid, kind: m.status.kind });
        // 상태기도 공격으로 보고 어그로를 만든다
        if (o.side === 'wild' && o.aggroUid == null && src.side === 'ally') {
          o.aggroUid = src.uid;
          o.state = 'chase';
        }
      }
      return;
    }
    case 'burrow':
      if (!target) return;
      src.burrowMoveId = m.id;
      src.burrowMs = B.BURROW_MS;
      src.burrowTargetUid = target.uid;
      return;
    case 'bind': {
      if (!target) return;
      if (!rollHit(w, m, src)) {
        w.events.push({ t: 'miss', src: src.uid, dst: target.uid, moveId: m.id });
        return;
      }
      if (m.status && target.side !== 'boss') {
        addStatus(target, m.status.kind, m.status.durationSec * 1000);
        w.events.push({ t: 'status', dst: target.uid, kind: m.status.kind });
      }
      src.bind = { moveId: m.id, dstUid: target.uid, left: m.ticks ?? 1, nextMs: B.BIND_TICK_MS };
      if (target.side === 'wild' && target.aggroUid == null) {
        target.aggroUid = src.uid;
        target.state = 'chase';
      }
      return;
    }
  }
}

function castHeal(w: World, src: Unit, m: Move): void {
  const h = currentLocation(w);
  const env = environmentAt(w.save.worldStartedAt, w.now);
  const pct = (m.healPct ?? 0) * (!isIndoors(h) && env.weather === 'rain' ? (m.rainHealMult ?? 1) : 1);
  for (const a of w.units) {
    if (a.side !== 'ally' || isExhausted(a)) continue;
    const amount = Math.min(a.maxHp - a.hp, Math.round(a.maxHp * pct));
    a.hp += amount;
    w.events.push({ t: 'heal', src: src.uid, dst: a.uid, amount });
  }
}

/** 구멍파기 종료 */
export function resolveBurrow(w: World, src: Unit): void {
  const t = findUnit(w, src.burrowTargetUid);
  src.burrowTargetUid = null;
  const sp = getSpecies(w.px, src.speciesId);
  const m = getMove(w.px, src.burrowMoveId ?? sp.moves[1]);
  delete src.burrowMoveId;
  if (!t || !isTargetable(t) || dist(src, t) > B.BURROW_HIT_PX) return;
  if (!rollHit(w, m, src)) {
    w.events.push({ t: 'miss', src: src.uid, dst: t.uid, moveId: m.id });
    return;
  }
  applyDamage(w, src, t, m);
}

/** 조이기 지속 피해 */
export function tickBind(w: World, src: Unit, dt: number): void {
  const b = src.bind;
  if (!b) return;
  const t = findUnit(w, b.dstUid);
  if (!t || !isTargetable(t) || isExhausted(src)) {
    src.bind = null;
    return;
  }
  b.nextMs -= dt;
  if (b.nextMs > 0) return;
  b.nextMs += B.BIND_TICK_MS;
  b.left -= 1;
  const sp = getSpecies(w.px, src.speciesId);
  applyDamage(w, src, t, getMove(w.px, b.moveId ?? sp.moves[1]));
  if (b.left <= 0) src.bind = null;
}
