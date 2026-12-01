import type { World } from './state';
import type { JourneyLocation, SaveData } from './types';

export function knownSpeciesIds(save: SaveData): Set<string> {
  return new Set([...save.dex, ...Object.keys(save.owned), ...Object.values(save.encounteredAt).flat()]);
}

/** 같은 종의 레벨별 출현 슬롯은 하나의 발견 칸을 공유한다. */
export function encounterChecklist(save: SaveData, location: JourneyLocation): (string | null)[] {
  const species = new Set(location.slots.map((slot) => slot.speciesId));
  const seen = save.encounteredAt[location.id] ?? [];
  return Array.from(species, (id) => seen.includes(id) ? id : null);
}

function addEncounter(save: SaveData, speciesId: string): boolean {
  const seen = save.encounteredAt[save.locationId] ??= [];
  if (seen.includes(speciesId)) return false;
  seen.push(speciesId);
  return true;
}

export function recordEncounter(w: World, speciesId: string): void {
  if (addEncounter(w.save, speciesId)) {
    w.events.push({ t: 'discovery', locationId: w.save.locationId, speciesId });
  }
}

/** 이전 저장도 현재 필드에 실제로 남아 있는 개체만 이 장소의 조우로 복원한다. */
export function restoreFieldSightings(w: World): void {
  const location = w.px.locations.get(w.save.locationId)!;
  for (const unit of w.units) {
    if (unit.side !== 'ally' && location.slots.some((slot) => slot.speciesId === unit.speciesId)) {
      addEncounter(w.save, unit.speciesId);
    }
  }
}
