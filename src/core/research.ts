import { availableLocation } from './journey';
import { BALANCE as B } from '../config/balance';
import { heldTypeStamps, observationPayment, stampCount, stampItemId } from './researchStamps';
import { grantExperience } from './progression';
import { refreshAllyStats, type World } from './state';
import type { CommandResult, ResearchOffer, ResearchResult, SaveData, TypeName } from './types';

export function isResearchMember(save: SaveData, id: string): boolean {
  return save.research?.active?.members.includes(id) ?? false;
}

function availableTeam(w: World) {
  const owned = Object.keys(w.save.owned);
  const bench = owned.filter((id) => !w.save.party.includes(id) && w.px.species.has(id));
  const maxMembers = Math.min(bench.length, owned.length - 1, 3);
  const types = [...new Set(bench.flatMap((id) => w.px.species.get(id)!.types))];
  return { maxMembers, types };
}

function makeOffer(team: ReturnType<typeof availableTeam>, at: number, first: boolean): ResearchOffer | null {
  if (team.maxMembers < 1) return null;
  const period = Math.floor(at / B.RESEARCH_INTERVAL_MS);
  const day = Math.floor(at / (24 * 60 * 60_000));
  const count = first ? 1 : 1 + period % team.maxMembers;
  // 15분 주기는 하루에 96회이므로, 매일 같은 시각에 열어도 다른 타입이 돌아오게 한다.
  const targetType = team.types[(period + day) % team.types.length]!;
  return { id: String(at), targetType, count, levelGoal: [5, 15, 30][count - 1]! };
}

export function researchCondition(save: SaveData, id: string): number {
  const board = save.research;
  if (!board) return B.RESEARCH_CONDITION_MAX;
  const now = board.active?.members.includes(id) ? board.active.startedAt : board.clockMs;
  const debt = Math.max(0, (save.owned[id]?.researchFullAt ?? now) - now);
  return Math.max(0, B.RESEARCH_CONDITION_MAX - Math.ceil(debt / B.RESEARCH_RECOVERY_MS));
}

/** 편성이나 보유 종이 바뀌었을 때 대기 중인 자동 파견도 다시 확인한다. */
export function refreshResearch(w: World): void {
  if (w.researchPaused) return;
  if (!w.save.research) {
    if (Object.keys(w.save.owned).length < B.RESEARCH_UNLOCK_SPECIES) return;
    const now = w.save.stats.playMs;
    const first = makeOffer(availableTeam(w), now, true);
    w.save.research = {
      clockMs: now, auto: false, specialType: null, allowStampExchange: false, stampsEarned: heldTypeStamps(w.save.items),
      offers: first ? [first] : [], nextOfferAt: now + B.RESEARCH_INTERVAL_MS,
      active: null, invitations: {}, typeStacks: {}, observations: [], lastResult: null,
    };
  }
  dispatchResearch(w);
}

function dispatchResearch(w: World): void {
  const board = w.save.research;
  if (!board?.auto || board.active || w.researchPaused) return;
  const bench = Object.keys(w.save.owned)
    .filter((id) => !w.save.party.includes(id) && !w.save.owned[id]!.researchExcluded && w.px.species.has(id))
    .sort((a, b) => researchCondition(w.save, b) - researchCondition(w.save, a)
      || w.save.owned[a]!.level - w.save.owned[b]!.level || a.localeCompare(b));
  if (!bench.length) return;
  const type = board.specialType;
  if (type && board.offers.length < B.RESEARCH_MAX_OFFERS
    && observationPayment(w.save.items, type, board.invitations[type] ?? 0, board.allowStampExchange)) {
    const habitats = w.save.visitedLocations.map((id) => w.px.locations.get(id)).filter((p) => p && p.slots.length);
    const place = habitats.find((p) => p && availableLocation(p, w.save).slots.some((slot) =>
      w.px.species.get(slot.speciesId)?.types.includes(type) && !w.save.encounteredAt[p.id]?.includes(slot.speciesId))) ?? habitats[0];
    if (place && startObservation(w, type, bench[0]!, place.id, board.allowStampExchange).ok) return;
  }
  for (const offer of board.offers) {
    if (offer.count > bench.length) continue;
    const matching = bench.find((id) => w.px.species.get(id)!.types.includes(offer.targetType));
    if (!matching) continue;
    const members = [matching, ...bench.filter((id) => id !== matching).slice(0, offer.count - 1)];
    if (startResearch(w, offer.id, members).ok) return;
  }
}

function validMembers(w: World, members: string[]): boolean {
  return new Set(members).size === members.length
    && members.every((id) => !!w.save.owned[id] && w.px.species.has(id) && !w.save.party.includes(id))
    && members.length < Object.keys(w.save.owned).length;
}

export function startResearch(w: World, offerId: string, members: string[]): CommandResult {
  const board = w.save.research;
  if (!board) return { ok: false, reason: 'researchLocked' };
  if (board.active) return { ok: false, reason: 'researchActive' };
  const index = board.offers.findIndex((offer) => offer.id === offerId);
  const offer = board.offers[index];
  if (!offer) return { ok: false, reason: 'researchOffer' };
  if (members.length !== offer.count || !validMembers(w, members)) return { ok: false, reason: 'researchMembers' };
  if (!members.some((id) => w.px.species.get(id)!.types.includes(offer.targetType))) return { ok: false, reason: 'researchType' };
  const levelSum = members.reduce((sum, id) => sum + w.save.owned[id]!.level, 0);
  const xp = B.RESEARCH_XP + (levelSum >= offer.levelGoal ? B.RESEARCH_BONUS_XP : 0);
  const baseOnly = xp > B.RESEARCH_XP ? members.filter((id) => researchCondition(w.save, id) === 0) : [];
  board.offers.splice(index, 1);
  board.active = { kind: 'regular', targetType: offer.targetType, members: [...members], startedAt: board.clockMs, xp,
    ...(baseOnly.length && { baseOnly }) };
  return { ok: true };
}

export function startObservation(w: World, targetType: TypeName, member: string, locationId: string, allowStampExchange = false): CommandResult {
  const board = w.save.research;
  if (!board) return { ok: false, reason: 'researchLocked' };
  if (board.active) return { ok: false, reason: 'researchActive' };
  if (board.offers.length >= B.RESEARCH_MAX_OFFERS) return { ok: false, reason: 'researchFull' };
  const available = board.invitations[targetType] ?? 0;
  if (!available && !allowStampExchange) return { ok: false, reason: 'researchInvitation' };
  const payment = observationPayment(w.save.items, targetType, available, allowStampExchange);
  if (!payment) return { ok: false, reason: 'researchStamps' };
  if (!validMembers(w, [member])) return { ok: false, reason: 'researchMembers' };
  if (!w.save.visitedLocations.includes(locationId) || !w.px.locations.get(locationId)?.slots.length) {
    return { ok: false, reason: 'researchLocation' };
  }
  w.save.items[stampItemId(payment.stamp)] = stampCount(w.save.items, payment.stamp) - payment.cost;
  if (payment.useInvitation) {
    if (available === 1) delete board.invitations[targetType];
    else board.invitations[targetType] = available - 1;
  }
  board.active = { kind: 'special', targetType, members: [member], locationId, startedAt: board.clockMs, xp: 0 };
  return { ok: true };
}

function completeObservation(w: World, targetType: TypeName, member: string, locationId: string): TypeName | undefined {
  const board = w.save.research!;
  board.typeStacks[targetType] = (board.typeStacks[targetType] ?? 0) + 1;
  for (const unit of w.units) {
    if (unit.side === 'ally' && w.px.species.get(unit.speciesId)?.types.includes(targetType)) refreshAllyStats(w, unit);
  }
  const seen = w.save.encounteredAt[locationId] ?? [];
  const place = w.px.locations.get(locationId);
  const unseen = (place ? availableLocation(place, w.save).slots : [])
    .filter((s) => !seen.includes(s.speciesId)).map((s) => w.px.species.get(s.speciesId)!);
  const clueType = unseen.some((sp) => sp.types.includes(targetType)) ? targetType : unseen[0]?.types[0];
  const entry = board.observations.find((note) => note.member === member && note.locationId === locationId && note.targetType === targetType);
  if (entry) {
    entry.count++;
    if (clueType) entry.clueType = clueType;
    else delete entry.clueType;
  } else {
    board.observations.push({ member, locationId, targetType, count: 1, ...(clueType && { clueType }) });
  }
  return clueType;
}

export function researchXp(result: Pick<ResearchResult, 'baseOnly' | 'xp'>, id: string): number {
  return result.baseOnly?.includes(id) ? B.RESEARCH_XP : result.xp;
}

function completeResearch(w: World): void {
  const board = w.save.research!;
  const { kind, targetType, members, xp, locationId, startedAt, baseOnly } = board.active!;
  for (const id of members) {
    const owned = w.save.owned[id]!;
    const debt = Math.max(0, (owned.researchFullAt ?? startedAt) - startedAt);
    owned.researchFullAt = board.clockMs + debt + (researchCondition(w.save, id) > 0 ? B.RESEARCH_RECOVERY_MS : 0);
  }
  board.active = null;
  const result: ResearchResult = { kind, targetType, members, xp, invitation: false, ...(baseOnly && { baseOnly }) };
  if (kind === 'regular') {
    for (const member of members) grantExperience(w, member, researchXp(result, member));
    w.save.items[stampItemId(targetType)] = stampCount(w.save.items, targetType) + 1;
    board.stampsEarned[targetType] = (board.stampsEarned[targetType] ?? 0) + 1;
    result.stampType = targetType;
    if (w.rng.next() < B.RESEARCH_SPECIAL_CHANCE) {
      board.invitations[targetType] = (board.invitations[targetType] ?? 0) + 1;
      result.invitation = true;
    }
  } else {
    result.locationId = locationId!;
    const clueType = completeObservation(w, targetType, members[0]!, locationId!);
    if (clueType) result.clueType = clueType;
  }
  board.lastResult = result;
  w.events.push({ t: 'researchComplete', result });
}

/** 도착과 게시가 겹치면 먼저 보상·귀환을 처리하고 다음 의뢰를 같은 시각에 출발시킨다. */
export function advanceResearch(w: World, elapsedMs: number): void {
  const board = w.save.research;
  if (!board || w.researchPaused || elapsedMs <= 0) return;
  const end = board.clockMs + elapsedMs;
  for (;;) {
    const finish = board.active ? board.active.startedAt + B.RESEARCH_DURATION_MS : Infinity;
    const next = Math.min(finish, board.nextOfferAt);
    if (next > end) break;
    board.clockMs = Math.max(board.clockMs, next);
    if (finish <= board.clockMs) {
      completeResearch(w);
      dispatchResearch(w);
    }
    if (board.nextOfferAt <= board.clockMs) {
      if (board.offers.length + Number(!!board.active) < B.RESEARCH_MAX_OFFERS) {
        const offer = makeOffer(availableTeam(w), board.nextOfferAt, false);
        if (offer) board.offers.push(offer);
      }
      board.nextOfferAt += B.RESEARCH_INTERVAL_MS;
      dispatchResearch(w);
    }
  }
  board.clockMs = end;
}
