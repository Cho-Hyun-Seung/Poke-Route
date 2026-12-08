import { BALANCE as B } from '../config/balance';
import { hasShiny, ownedFamilyMember } from './families';
import { applyExperience, catchCoinsRaw, encounterXp, zoneOf } from './formulas';
import { stageHunt } from './journey';
import type { PackIndex } from './pack';
import { refreshAllyStats, type World } from './state';
import type { GameEvent, SaveData, Unit } from './types';

interface CaptureGain {
  companion: string;
  isNew: boolean;
  xp: number;
  wasMaxLevel: boolean;
}

export function grantExperience(w: World, speciesId: string, amount: number): void {
  const owned = w.save.owned[speciesId];
  if (!owned || owned.level >= B.MAX_LEVEL || amount === 0) return;
  const previousLevel = owned.level;
  applyExperience(owned, amount);
  if (owned.level === previousLevel) return;
  for (const u of w.units) {
    if (u.side === 'ally' && u.speciesId === speciesId) refreshAllyStats(w, u);
  }
  w.events.push({ t: 'levelUp', speciesId, level: owned.level });
}

/** 같은 전투의 출전·재포획 경험치는 레벨이 오르기 전에 계산해 한 번에 지급한다. */
export function awardEncounterXp(w: World, opponentLevel: number, capture: CaptureGain | null): void {
  const { party, owned } = w.save;
  const recipients = new Set(party);
  if (capture) recipients.add(capture.companion);
  for (const id of recipients) {
    if (id === null || !owned[id]) continue;
    const battleXp = party.includes(id) ? encounterXp(B.BATTLE_XP, owned[id].level, opponentLevel) : 0;
    const captureXp = capture?.companion === id ? capture.xp : 0;
    grantExperience(w, id, battleXp + captureXp);
  }
}

/** 포획을 등록하고, 계열의 현재 모습이 받을 포획 경험치를 계산한다. */
export function registerCapture(w: World, opponent: Pick<Unit, 'speciesId' | 'level' | 'shiny'>, bonusXp = 0): CaptureGain {
  const { save, px } = w;
  const { speciesId, level, shiny } = opponent;
  const companion = ownedFamilyMember(px, save, speciesId) ?? speciesId;
  const existing = save.owned[companion];
  const owned = existing ?? (save.owned[speciesId] = { level: 1, xp: 0, itemId: null });
  const isNew = !save.dex.includes(speciesId);
  if (isNew) save.dex.push(speciesId);
  const wasMaxLevel = owned.level >= B.MAX_LEVEL;
  const xp = encounterXp(bonusXp, owned.level, level) + (existing ? encounterXp(B.CAPTURE_XP, owned.level, level) : 0);
  if (shiny) {
    if (!hasShiny(px, save, speciesId)) owned.shiny = true;
    const dex = save.shinyDex ??= [];
    if (!dex.includes(speciesId)) dex.push(speciesId);
  }
  if (px.species.get(speciesId)?.rarity === 'rare') save.pity[speciesId] = 0;
  return { companion, isNew, xp, wasMaxLevel };
}

/** 일반 포획 코인(최종 반올림). dexBefore는 포획 직전 도감 수. */
export function captureCoins(stage: number, dexBefore: number, wasMaxLevel: boolean, luckyMult: number): number {
  return Math.round(catchCoinsRaw(stage, dexBefore) * (wasMaxLevel ? B.OVERFLOW_COIN_MULT : 1) * luckyMult);
}
export function fleeCoins(stage: number, dexBefore: number): number {
  return Math.round(catchCoinsRaw(stage, dexBefore) * B.FLEE_COIN_RATIO);
}

export function bossGateOpen(save: SaveData, px: PackIndex): boolean {
  if (save.stage % 10 !== 0) return false;
  const z = zoneOf(px, save.stage);
  return !save.bosses[z.bossId].caught;
}

/**
 * 6.7 일반 포획 성공 후 단계 진행.
 * events가 null이면(오프라인) 이벤트를 쌓지 않는다.
 */
export function advanceAfterCapture(save: SaveData, px: PackIndex, events: GameEvent[] | null): void {
  if (px.locations.get(save.locationId)!.unlockStage < stageHunt(px, save.stage).unlockStage) return;
  save.stageCaptures = Math.min(B.STAGE_CAPTURES, save.stageCaptures + 1);
  if (save.stageCaptures < B.STAGE_CAPTURES) return;
  if (bossGateOpen(save, px)) return;
  if (save.repeatStage) {
    save.stageCaptures = 0;
    return;
  }
  if (save.stage >= 30) {
    save.stageCaptures = 0;
    return;
  }
  save.stage += 1;
  save.stageCaptures = 0;
  save.maxStage = Math.max(save.maxStage, save.stage);
  events?.push({ t: 'stageUp', stage: save.stage });
}

/** 현재 구간 모든 서식지 종이 도감에 있으면 1.1 */
export function zoneBonus(save: SaveData, px: PackIndex, stage = save.stage): number {
  const z = zoneOf(px, stage);
  for (const a of z.areas) for (const s of a.slots) if (!save.dex.includes(s.speciesId)) return 1;
  return B.ZONE_COMPLETE_DMG;
}

export function equippedCount(save: SaveData, itemId: string): number {
  let n = 0;
  for (const o of Object.values(save.owned)) if (o.itemId === itemId) n++;
  return n;
}
