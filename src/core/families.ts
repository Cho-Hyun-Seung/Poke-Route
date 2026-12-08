import type { PackIndex } from './pack';
import type { SaveData, Species } from './types';

export function ownedFamilyMember(px: PackIndex, save: SaveData, id: string): string | undefined {
  return px.family.get(id)?.find((member) => save.owned[member]);
}

/** 여러 돌로 갈라지는 계열은 기본형과 이미 해금한 모습 사이를 오갈 수 있다. */
export function formRoot(px: PackIndex, id: string): Species | undefined {
  const root = px.species.get(px.family.get(id)?.[0] ?? id);
  return (root?.stoneEvolutions?.length ?? 0) > 1 ? root : undefined;
}

export function hasShiny(px: PackIndex, save: SaveData, id: string): boolean {
  return !!px.family.get(id)?.some((member) => save.shinyDex?.includes(member));
}

/** 기존 저장에서 동시에 보유하던 계열을 정리한다. 조사 중인 모습, 출전 모습 순으로 유지한다. */
export function consolidateFamilies(px: PackIndex, save: SaveData): void {
  const active = save.research?.active;
  for (const family of new Set(px.family.values())) {
    const ids = family.filter((id) => save.owned[id]);
    if (!ids.length) continue;
    const root = formRoot(px, ids[0]!);
    if (root) {
      for (const id of [root.id, ...ids]) if (!save.dex.includes(id)) save.dex.push(id);
    }
    if (ids.length < 2) continue;
    const strongest = ids.reduce((best, id) => {
      const a = save.owned[best]!, b = save.owned[id]!;
      return b.level > a.level || (a.level === b.level && b.xp > a.xp) ? id : best;
    });
    const keep = active?.members.find((id) => ids.includes(id))
      ?? save.party.find((id) => id !== null && ids.includes(id)) ?? strongest;
    const owned = save.owned[keep]!;
    owned.level = save.owned[strongest]!.level;
    owned.xp = save.owned[strongest]!.xp;
    for (const id of ids) {
      if (!save.dex.includes(id)) save.dex.push(id);
      if (id === keep) continue;
      owned.itemId ??= save.owned[id]!.itemId;
      const other = save.owned[id]!;
      if (other.researchExcluded) owned.researchExcluded = true;
      if (other.researchFullAt !== undefined) owned.researchFullAt = Math.max(owned.researchFullAt ?? 0, other.researchFullAt);
      if (root && other.allowedMoves) (owned.formMoves ??= {})[id] = [...other.allowedMoves];
      if (other.shiny) owned.shiny = true;
      delete save.owned[id];
      const slot = save.party.indexOf(id);
      if (slot >= 0) save.party[slot] = null;
    }
    if (active) active.members = [...new Set(active.members.map((id) => ids.includes(id) ? keep : id))];
  }
}
