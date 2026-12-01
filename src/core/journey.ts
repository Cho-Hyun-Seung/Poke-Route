import { habitatOf, zoneOf } from './formulas';
import type { PackIndex } from './pack';
import type { World } from './state';
import type { BossId, CommandResult, JourneyLocation, SaveData } from './types';

export const challengeSites: Record<BossId, string> = {
  b1: 'viridian_forest', b2: 'mt_moon_b2f', b3: 'victory_road_3f',
};
// 두 해안 도시와 체육관은 어느 합법적인 경로로 도착해도 같은 여정 이정표다.
const easternCoast = new Set(['route12_north', 'route12_south', 'route13', 'route14', 'route15']);
const branchDestinations = new Set(['fuchsia_city', 'cinnabar_island']);
export const leagueId = 'indigo_plateau';

export function currentLocation(w: World): JourneyLocation {
  return w.px.locations.get(w.save.locationId)!;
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
}

function exitsFrom(w: World, id: string) {
  return w.px.exits.get(id)!.map((edge) => ({
    location: w.px.locations.get(edge.to)!,
    missing: edge.requires.filter((required) => !w.save.visitedLocations.includes(required))
      .map((required) => w.px.locations.get(required)!),
    requiresBoss: edge.to === leagueId && !w.save.bosses.b3.caught,
  }));
}

export function travelOptions(w: World) {
  return exitsFrom(w, w.save.locationId);
}

type Step = { from: string; to: string; requires: string[] };

/** 현재 이용 가능한 출구만 따라가며 각 장소의 최단 경로를 기록한다. */
function reachableFromHere(w: World, visited: Set<string>) {
  const start = w.save.locationId;
  const parents = new Map<string, Step | null>([[start, null]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]!;
    for (const edge of w.px.exits.get(from)!) {
      if (parents.has(edge.to) || (edge.to === leagueId && !w.save.bosses.b3.caught)) continue;
      if (edge.requires.some((id) => !visited.has(id))) continue;
      parents.set(edge.to, { from, ...edge });
      queue.push(edge.to);
    }
  }
  return parents;
}

function pathTo(parents: Map<string, Step | null>, destination: string) {
  const path: Step[] = [];
  for (let step = parents.get(destination); step; step = parents.get(step.from)) path.push(step);
  return path.reverse();
}

export function nextHopTo(w: World, destination: string): JourneyLocation | null {
  const parents = reachableFromHere(w, new Set(w.save.visitedLocations));
  const first = pathTo(parents, destination)[0];
  return first ? w.px.locations.get(first.to)! : null;
}

/** 지름길로 빠뜨린 선행 방문지도 반영해, 지금 걸어갈 수 있는 한 구간만 안내한다. */
function nextStepIncludingPrerequisites(w: World, destination: string): JourneyLocation | null {
  let visited = new Set(w.save.visitedLocations);
  const layers = [];
  for (;;) {
    const parents = reachableFromHere(w, visited);
    layers.push({ visited, parents });
    if (parents.has(destination)) break;
    const unlocked = new Set([...visited, ...parents.keys()]);
    if (unlocked.size === visited.size) return null;
    visited = unlocked;
  }

  // 가정한 방문지를 거꾸로 풀어 실제로 먼저 방문할 수 있는 장소를 찾는다.
  let target = destination;
  for (let i = layers.length - 1; i > 0; i--) {
    const previous = layers[i - 1]!;
    if (previous.parents.has(target)) continue;
    const path = pathTo(layers[i]!.parents, target);
    for (const edge of path) {
      const missing = edge.requires.find((id) => !previous.visited.has(id));
      if (missing) {
        target = missing;
        break;
      }
    }
  }
  const first = pathTo(layers[0]!.parents, target)[0];
  return first ? w.px.locations.get(first.to)! : null;
}

export function nextJourneyStop(w: World): JourneyLocation | null {
  const { locationId, visitedLocations, itineraryIndex } = w.save;
  const next = w.px.pack.journey.itinerary[itineraryIndex + 1];
  if (!next) return null;
  if (easternCoast.has(locationId) && visitedLocations.includes('fuji_house') && !visitedLocations.includes('fuchsia_city')) {
    return nextHopTo(w, 'fuchsia_city');
  }
  if (locationId === 'route21' && !visitedLocations.includes('cinnabar_island')) return nextHopTo(w, 'cinnabar_island');
  const target = next === leagueId && !w.save.bosses.b3.caught ? bossLocation(w).id : next;
  return nextStepIncludingPrerequisites(w, target);
}

export function travel(w: World, id: string): CommandResult {
  if (w.boss) return { ok: false, reason: 'inBoss' };
  const option = travelOptions(w).find(({ location }) => location.id === id);
  if (!option) return { ok: false, reason: 'notAdjacent' };
  if (option.missing.length || option.requiresBoss) return { ok: false, reason: 'routeLocked' };
  const s = w.save;
  s.locationId = id;
  if (!s.visitedLocations.includes(id)) s.visitedLocations.push(id);
  const { itinerary } = w.px.pack.journey;
  if (itinerary[s.itineraryIndex + 1] === id) {
    s.itineraryIndex++;
  } else if (branchDestinations.has(id) || id.endsWith('_gym')) {
    s.itineraryIndex = Math.max(s.itineraryIndex, itinerary.indexOf(id));
  }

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
  if (id === leagueId) {
    s.itineraryIndex = w.px.pack.journey.itinerary.length - 1;
    if (!w.completed) w.events.push({ t: 'complete' });
    w.completed = true;
  }
  return { ok: true };
}
