import { BALANCE as B } from '../config/balance';
import { catchCoinsRaw, levelCap, levelUpCost, starsFor, zoneOf } from './formulas';
import type { PackIndex } from './pack';
import { applyAllyStats, type World } from './state';
import type { GameEvent, SaveData } from './types';

export interface CaptureGain {
  isNew: boolean;
  starUp: number | null;
  wasMaxStars: boolean;
}

/** 6.6-4: 도감·보유·별·천장 반영. 코인은 호출자가. */
export function addCapture(save: SaveData, px: PackIndex, speciesId: string): CaptureGain {
  const sp = px.species.get(speciesId);
  const o = save.owned[speciesId];
  let gain: CaptureGain;
  if (!o) {
    // 진화로 보유 목록에서 빠진 종을 다시 잡으면 새 개체지만 도감상 새 종은 아니다
    const isNew = !save.dex.includes(speciesId);
    if (isNew) save.dex.push(speciesId);
    save.owned[speciesId] = { level: 1, stars: 1, dupes: 0, itemId: null };
    gain = { isNew, starUp: null, wasMaxStars: false };
  } else {
    const wasMaxStars = o.stars >= B.MAX_STARS;
    o.dupes += 1;
    const s = starsFor(o.dupes);
    let starUp: number | null = null;
    if (s > o.stars) {
      o.stars = s;
      starUp = s;
    }
    gain = { isNew: false, starUp, wasMaxStars };
  }
  if (sp?.rarity === 'rare') save.pity[speciesId] = 0;
  return gain;
}

/** 일반 포획 코인(최종 반올림). dexBefore는 포획 직전 도감 수. */
export function captureCoins(stage: number, dexBefore: number, wasMaxStars: boolean, luckyMult: number): number {
  return Math.round(catchCoinsRaw(stage, dexBefore) * (wasMaxStars ? B.OVERFLOW_COIN_MULT : 1) * luckyMult);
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

export function canLevelUp(save: SaveData, speciesId: string): { ok: true; cost: number } | { ok: false; reason: string } {
  const o = save.owned[speciesId];
  if (!o) return { ok: false, reason: 'notOwned' };
  if (o.level >= levelCap(o.stars)) return { ok: false, reason: 'levelCap' };
  const cost = levelUpCost(o.level);
  if (save.coins < cost) return { ok: false, reason: 'coins' };
  return { ok: true, cost };
}

export function doLevelUp(w: World, speciesId: string): { ok: true } | { ok: false; reason: string } {
  const c = canLevelUp(w.save, speciesId);
  if (!c.ok) return c;
  const o = w.save.owned[speciesId];
  if (!o) return { ok: false, reason: 'notOwned' };
  w.save.coins -= c.cost;
  o.level += 1;
  for (const u of w.units) {
    if (u.side === 'ally' && u.speciesId === speciesId) {
      const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
      applyAllyStats(w, u);
      u.hp = Math.round(u.maxHp * ratio);
    }
  }
  return { ok: true };
}

export function nextBall(save: SaveData): { ball: 'great' | 'ultra'; cost: number; unlocked: boolean } | null {
  if (save.ball === 'poke') return { ball: 'great', cost: B.BALL_COST.great, unlocked: save.bosses.b1.caught };
  if (save.ball === 'great') return { ball: 'ultra', cost: B.BALL_COST.ultra, unlocked: save.bosses.b2.caught };
  return null;
}

export function equippedCount(save: SaveData, itemId: string): number {
  let n = 0;
  for (const o of Object.values(save.owned)) if (o.itemId === itemId) n++;
  return n;
}
