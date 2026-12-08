// 진화: 사용자가 진화 버튼을 눌렀을 때만 일어난다(자동 진화 없음).
import { BALANCE as B } from '../config/balance';
import { formRoot } from './families';
import { applyExperience } from './formulas';
import { cancelUnavailable, selectedMoves } from './moveset';
import type { PackIndex } from './pack';
import { refreshResearch, isResearchMember } from './research';
import { applyAllyStats, refreshAllyStats, type World } from './state';
import type { CommandResult, SaveData, Species } from './types';

export type EvolveCheck =
  | { ok: true; from: Species; to: Species }
  | { ok: false; reason: 'notOwned' | 'noEvolution' | 'level' | 'inBoss' | 'gymPartyLocked' | 'onResearch' | 'stoneRequired' | 'wrongStone' | 'noStock' | 'formUnlocked'; level?: number };

export function evolutionOf(px: PackIndex, speciesId: string): { to: Species; level: number } | null {
  const sp = px.species.get(speciesId);
  const e = sp?.evolution;
  const to = e ? px.species.get(e.to) : undefined;
  return e && to ? { to, level: e.level } : null;
}

/** 진화형까지 포함한 최초 형태(도감 묶음·표시용) */
export function baseFormOf(px: PackIndex, speciesId: string): string {
  return px.family.get(speciesId)?.[0] ?? speciesId;
}

export function canEvolve(px: PackIndex, save: SaveData, speciesId: string, inBoss = false, itemId?: string, inGym = false): EvolveCheck {
  if (inGym && save.party.includes(speciesId)) return { ok: false, reason: 'gymPartyLocked' };
  const o = save.owned[speciesId];
  const from = px.species.get(speciesId);
  if (!o || !from) return { ok: false, reason: 'notOwned' };
  if (isResearchMember(save, speciesId)) return { ok: false, reason: 'onResearch' };
  if (itemId !== undefined) {
    const root = formRoot(px, speciesId);
    const rule = (root ?? from).stoneEvolutions?.find((r) => r.itemId === itemId);
    const to = rule && px.species.get(rule.to);
    if (!to) return { ok: false, reason: 'wrongStone' };
    if (isResearchMember(save, to.id)) return { ok: false, reason: 'onResearch' };
    if (root && inGym) return { ok: false, reason: 'gymPartyLocked' };
    if (root && (save.dex.includes(to.id) || from.id === to.id)) return { ok: false, reason: 'formUnlocked' };
    if (inBoss) return { ok: false, reason: 'inBoss' };
    if ((save.items[itemId] ?? 0) < 1) return { ok: false, reason: 'noStock' };
    return { ok: true, from, to };
  }
  if (from.stoneEvolutions?.length && !from.evolution) return { ok: false, reason: 'stoneRequired' };
  const evo = evolutionOf(px, speciesId);
  if (!evo) return { ok: false, reason: 'noEvolution' };
  if (isResearchMember(save, evo.to.id)) return { ok: false, reason: 'onResearch' };
  if (o.level < evo.level) return { ok: false, reason: 'level', level: evo.level };
  if (inBoss) return { ok: false, reason: 'inBoss' };
  return { ok: true, from, to: evo.to };
}

export function evolve(w: World, speciesId: string, itemId?: string): CommandResult {
  const c = canEvolve(w.px, w.save, speciesId, w.boss !== null, itemId, !!w.gym);
  if (!c.ok) return { ok: false, reason: c.reason };
  return applyForm(w, c.from, c.to, itemId);
}

export function changeForm(w: World, speciesId: string, toId: string): CommandResult {
  const root = formRoot(w.px, speciesId);
  const from = w.px.species.get(speciesId);
  const to = w.px.species.get(toId);
  if (!from || !w.save.owned[speciesId]) return { ok: false, reason: 'notOwned' };
  if (!root || !to || formRoot(w.px, toId) !== root || (to !== root && !w.save.dex.includes(toId))) {
    return { ok: false, reason: 'formLocked' };
  }
  if (w.gym) return { ok: false, reason: 'gymPartyLocked' };
  if (w.boss) return { ok: false, reason: 'inBoss' };
  if (isResearchMember(w.save, speciesId)) return { ok: false, reason: 'onResearch' };
  return from === to ? { ok: true } : applyForm(w, from, to);
}

function applyForm(w: World, source: Species, target: Species, itemId?: string): CommandResult {
  const s = w.save;
  const speciesId = source.id;
  const from = s.owned[speciesId];
  if (!from) return { ok: false, reason: 'notOwned' };
  const toId = target.id;
  const existing = s.owned[toId];
  const merged = !!existing;
  if (existing) {
    existing.level = Math.max(existing.level, from.level);
    applyExperience(existing, from.xp + B.CAPTURE_XP);
    if (from.researchExcluded) existing.researchExcluded = true;
    if (from.researchFullAt !== undefined) existing.researchFullAt = Math.max(existing.researchFullAt ?? 0, from.researchFullAt);
    existing.itemId ??= from.itemId;
  } else {
    s.owned[toId] = { ...from };
    const next = s.owned[toId];
    if (formRoot(w.px, speciesId)) {
      if (from.allowedMoves) (next.formMoves ??= {})[speciesId] = [...from.allowedMoves];
      const remembered = next.formMoves?.[toId];
      const moves = remembered ?? (!s.dex.includes(toId) ? from.allowedMoves : undefined);
      if (moves) next.allowedMoves = moves.filter((id) => target.moves.includes(id));
      else delete next.allowedMoves;
      if (!s.dex.includes(speciesId)) s.dex.push(speciesId);
    } else if (from.allowedMoves) next.allowedMoves = from.allowedMoves.filter((id) => target.moves.includes(id));
  }
  if (itemId !== undefined) s.items[itemId] = s.items[itemId]! - 1;
  delete s.owned[speciesId];
  if (!s.dex.includes(toId)) s.dex.push(toId);

  // 파티·필드 유닛 교체
  const fromSlot = s.party.indexOf(speciesId);
  const toSlot = s.party.indexOf(toId);
  let uid: number | null = null;
  if (fromSlot >= 0) {
    if (toSlot >= 0) {
      s.party[fromSlot] = null;
      const i = w.units.findIndex((u) => u.side === 'ally' && u.slot === fromSlot);
      const gone = w.units[i];
      if (i >= 0) w.units.splice(i, 1);
      if (gone) for (const o of w.units) if (o.aggroUid === gone.uid) o.aggroUid = null;
    } else {
      s.party[fromSlot] = toId;
      const u = w.units.find((x) => x.side === 'ally' && x.slot === fromSlot);
      if (u) {
        const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
        // 이행 전 저장에 남은 지속 기술도 원래 기술 ID를 기준으로 취소한다.
        if (u.burrowMs) u.burrowMoveId ??= source.moves[1];
        if (u.bind) u.bind.moveId ??= source.moves[1];
        if (source.moves[1] !== target.moves[1]) {
          const pp = w.px.moves.get(target.moves[1])!.maxPp;
          u.pp = Math.min(u.pp ?? pp, pp);
          const timer = u.moveCooldowns?.[source.moves[1]];
          if (timer && timer.remainingMs > (u.moveCooldowns?.[target.moves[1]]?.remainingMs ?? 0)) {
            u.moveCooldowns![target.moves[1]] = { ...timer };
          }
        }
        u.speciesId = toId;
        cancelUnavailable(target, u, selectedMoves(target, s.owned[toId]));
        applyAllyStats(w, u);
        u.hp = u.state === 'rest' || u.state === 'retreat' ? u.hp : Math.max(1, Math.round(u.maxHp * ratio));
        uid = u.uid;
      }
    }
  }
  if (toSlot >= 0) {
    const keep = w.units.find((u) => u.side === 'ally' && u.slot === toSlot);
    if (keep) {
      refreshAllyStats(w, keep);
      uid = keep.uid;
    }
  }
  w.events.push({ t: 'evolve', from: speciesId, to: toId, uid, merged });
  refreshResearch(w);
  return { ok: true };
}
