// 진화: 사용자가 진화 버튼을 눌렀을 때만 일어난다(자동 진화 없음).
import { BALANCE as B } from '../config/balance';
import { starsFor } from './formulas';
import { cancelUnavailable, selectedMoves } from './moveset';
import type { PackIndex } from './pack';
import { applyAllyStats, type World } from './state';
import type { CommandResult, SaveData, Species } from './types';

export type EvolveCheck =
  | { ok: true; from: Species; to: Species }
  | { ok: false; reason: 'notOwned' | 'noEvolution' | 'level' | 'inBoss'; level?: number };

export function evolutionOf(px: PackIndex, speciesId: string): { to: Species; level: number } | null {
  const sp = px.species.get(speciesId);
  const e = sp?.evolution;
  const to = e ? px.species.get(e.to) : undefined;
  return e && to ? { to, level: e.level } : null;
}

/** 진화형까지 포함한 최초 형태(도감 묶음·표시용) */
export function baseFormOf(px: PackIndex, speciesId: string): string {
  for (const s of px.pack.species) if (s.evolution?.to === speciesId) return baseFormOf(px, s.id);
  return speciesId;
}

export function canEvolve(px: PackIndex, save: SaveData, speciesId: string, inBoss = false): EvolveCheck {
  const o = save.owned[speciesId];
  const from = px.species.get(speciesId);
  if (!o || !from) return { ok: false, reason: 'notOwned' };
  const evo = evolutionOf(px, speciesId);
  if (!evo) return { ok: false, reason: 'noEvolution' };
  if (o.level < evo.level) return { ok: false, reason: 'level', level: evo.level };
  if (inBoss) return { ok: false, reason: 'inBoss' };
  return { ok: true, from, to: evo.to };
}

export function evolve(w: World, speciesId: string): CommandResult {
  const s = w.save;
  const c = canEvolve(w.px, s, speciesId, w.boss !== null);
  if (!c.ok) return { ok: false, reason: c.reason };
  const from = s.owned[speciesId];
  if (!from) return { ok: false, reason: 'notOwned' };
  const toId = c.to.id;
  const existing = s.owned[toId];
  const merged = !!existing;
  if (existing) {
    // 이미 진화형을 가지고 있으면 하나로 합친다: 중복 수를 더하고 별·레벨은 큰 쪽
    existing.dupes += from.dupes + 1;
    existing.stars = Math.min(B.MAX_STARS, Math.max(existing.stars, from.stars, starsFor(existing.dupes)));
    existing.level = Math.max(existing.level, from.level);
    existing.itemId ??= from.itemId;
  } else {
    s.owned[toId] = { ...from };
    if (from.allowedMoves) s.owned[toId].allowedMoves = from.allowedMoves.filter((id) => c.to.moves.includes(id));
  }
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
      const keep = w.units.find((u) => u.side === 'ally' && u.slot === toSlot);
      if (keep) {
        const ratio = keep.maxHp > 0 ? keep.hp / keep.maxHp : 1;
        applyAllyStats(w, keep);
        keep.hp = Math.round(keep.maxHp * ratio);
        uid = keep.uid;
      }
    } else {
      s.party[fromSlot] = toId;
      const u = w.units.find((x) => x.side === 'ally' && x.slot === fromSlot);
      if (u) {
        const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
        // 이행 전 저장에 남은 예약·지속 기술도 원래 기술 ID를 기준으로 취소한다.
        if (u.queuedSkill) u.queuedMoveId ??= c.from.moves[1];
        if (u.burrowMs) u.burrowMoveId ??= c.from.moves[1];
        if (u.bind) u.bind.moveId ??= c.from.moves[1];
        u.speciesId = toId;
        cancelUnavailable(c.to, u, selectedMoves(c.to, s.owned[toId]));
        applyAllyStats(w, u);
        u.hp = u.state === 'rest' || u.state === 'retreat' ? u.hp : Math.max(1, Math.round(u.maxHp * ratio));
        uid = u.uid;
      }
    }
  }
  w.events.push({ t: 'evolve', from: speciesId, to: toId, uid, merged });
  return { ok: true };
}
