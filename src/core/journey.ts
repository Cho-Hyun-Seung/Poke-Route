import { BALANCE } from '../config/balance';
import { habitatOf, zoneOf } from './formulas';
import type { PackIndex } from './pack';
import type { World } from './state';
import type { BossId, CommandResult, JourneyLocation, SaveData } from './types';

export const challengeSites: Record<BossId, string> = {
  b1: 'viridian_forest', b2: 'mt_moon_b2f', b3: 'victory_road_3f',
};
export const leagueId = 'indigo_plateau';

export function availableLocation(location: JourneyLocation, save: SaveData): JourneyLocation {
  const bonus = location.giftEncounters;
  return bonus && save.dex.includes(bonus.requires)
    ? { ...location, giftEncounters: undefined, slots: [...location.slots, ...bonus.slots] } : location;
}

export function currentLocation(w: World): JourneyLocation {
  return availableLocation(w.px.locations.get(w.save.locationId)!, w.save);
}

export function bossLocation(w: World, bossId = zoneOf(w.px, w.save.stage).bossId): JourneyLocation {
  return w.px.locations.get(challengeSites[bossId])!;
}

export function isIndoors(l: JourneyLocation): boolean {
  return l.kind === 'landmark' || l.kind === 'cave';
}

/** 기존 세이브는 마지막 사냥터를 보존하고 그곳까지의 진행 경로를 복원한다. */
export function restoreJourney(px: PackIndex, s: SaveData): void {
  const { itinerary, start } = px.pack.journey;
  if (!px.locations.has(s.locationId)) {
    const id = habitatOf(px, s.stage).id;
    s.locationId = px.locations.has(id) ? id : start;
    s.itineraryIndex = Math.max(0, itinerary.indexOf(s.locationId));
    s.visitedLocations = itinerary.slice(0, s.itineraryIndex + 1);
    if (s.bosses.b3.caught) s.visitedLocations.push(leagueId);
  }
  s.itineraryIndex = Math.min(itinerary.length - 1, s.itineraryIndex);
  s.visitedLocations = [...new Set([...s.visitedLocations, start, s.locationId].filter((id) => px.locations.has(id)))];
  // 체육관 배지 필드가 생기기 전의 승리 기록을 복원한다.
  s.gymBadges ??= s.visitedLocations.filter((id) => px.locations.get(id)?.gym);
}

/** 현재 단계 포획이 진행되는 지역 묶음의 대표 사냥터. */
export function stageHunt(px: PackIndex, stage: number): JourneyLocation {
  return px.stageHunts.find((place) => place.unlockStage <= stage)!;
}

/** 구버전에서 단계보다 멀리 여행한 경우에도 이전 지역을 다시 잠그지 않는다. */
function unlockedMapStage(w: World): number {
  const s = w.save;
  let highest = Math.max(s.stage, s.maxStage, w.px.locations.get(s.locationId)!.unlockStage);
  for (const id of s.visitedLocations) highest = Math.max(highest, w.px.locations.get(id)?.unlockStage ?? 1);
  return highest;
}

function travelOption(w: World, location: JourneyLocation, unlockedStage: number) {
  const requiresBoss = location.id === leagueId && !w.save.bosses.b3.caught;
  const stageLocked = location.unlockStage > unlockedStage;
  return { location, requiresBoss, stageLocked, reachable: !stageLocked && !requiresBoss };
}

export function travelOptions(w: World) {
  const unlocked = unlockedMapStage(w);
  return w.px.pack.journey.locations.filter((place) => place.id !== w.save.locationId)
    .map((place) => travelOption(w, place, unlocked));
}
export type TravelOption = ReturnType<typeof travelOptions>[number];

export function nextJourneyStop(w: World): JourneyLocation | null {
  const s = w.save;
  if (w.completed) return null;
  if (s.bosses.b3.caught) return w.px.locations.get(leagueId)!;
  const here = currentLocation(w);
  if (s.stage % 10 === 0 && s.stageCaptures === BALANCE.STAGE_CAPTURES) {
    const { bossId } = zoneOf(w.px, s.stage);
    if (!s.bosses[bossId].caught) {
      const site = bossLocation(w, bossId);
      return site.id === here.id ? null : site;
    }
  }
  const hunt = stageHunt(w.px, s.stage);
  return here.slots.length && here.unlockStage >= hunt.unlockStage ? null : hunt;
}

export function travel(w: World, id: string): CommandResult {
  if (w.boss) return { ok: false, reason: 'inBoss' };
  if (w.gym) return { ok: false, reason: 'inGym' };
  const s = w.save;
  const destination = w.px.locations.get(id);
  if (!destination || id === s.locationId) return { ok: false, reason: 'invalidDestination' };
  if (!travelOption(w, destination, unlockedMapStage(w)).reachable) return { ok: false, reason: 'routeLocked' };
  s.locationId = id;
  if (!s.visitedLocations.includes(id)) s.visitedLocations.push(id);
  s.itineraryIndex = Math.max(s.itineraryIndex, w.px.pack.journey.itinerary.indexOf(id));

  w.units = w.units.filter((u) => u.side === 'ally');
  for (const u of w.units) {
    u.targetUid = null;
    u.burrowTargetUid = null;
    u.burrowMs = 0;
    u.bind = null;
    if (u.state !== 'rest' && u.state !== 'retreat') u.state = 'idle';
  }
  w.focus = null;
  w.spawnTimers.length = 0;
  w.events.push({ t: 'habitatChange', habitatId: id });
  const gift = destination.gift;
  if (gift && !s.dex.includes(gift.speciesId) && !s.owned[gift.speciesId]) {
    s.owned[gift.speciesId] = { level: gift.level, xp: 0, itemId: null };
    s.dex.push(gift.speciesId);
    w.events.push({ t: 'gift', ...gift });
  }
  if (id === leagueId) {
    s.itineraryIndex = w.px.pack.journey.itinerary.length - 1;
    if (!w.completed) w.events.push({ t: 'complete' });
    w.completed = true;
  }
  return { ok: true };
}
