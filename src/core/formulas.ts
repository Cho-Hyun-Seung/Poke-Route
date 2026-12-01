import { BALANCE as B } from '../config/balance';
import type { PackIndex } from './pack';
import type { Habitat, Species, Zone } from './types';

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function zoneOf(px: PackIndex, stage: number): Zone {
  const z = px.zones[Math.floor((stage - 1) / 10)];
  if (!z) throw new Error(`no zone for stage ${stage}`);
  return z;
}
export function habitatOf(px: PackIndex, stage: number): Habitat {
  const h = zoneOf(px, stage).areas.find((a) => a.stages[0] <= stage && stage <= a.stages[1]);
  if (!h) throw new Error(`no habitat for stage ${stage}`);
  return h;
}
export function skillUnlock(sp: Species): number {
  return clamp(sp.learnLevels[1], B.SKILL_UNLOCK_MIN, B.SKILL_UNLOCK_MAX);
}

export function wildMaxHp(s: number, L: number, sp: Species): number {
  return Math.round(
    B.WILD_HP_BASE *
      B.WILD_HP_GROWTH ** (s - 1) *
      ((sp.base.hp + B.HP_BASE_ADD) / B.HP_BASE_DIV) *
      (1 + B.WILD_HP_PER_LEVEL * (L - B.LEVEL_REF)),
  );
}
export function wildOffense(s: number, L: number, b: number): number {
  return (
    B.WILD_ATK_BASE * B.WILD_ATK_GROWTH ** (s - 1) * (b / B.ATK_BASE_DIV) * (1 + B.WILD_ATK_PER_LEVEL * (L - B.LEVEL_REF))
  );
}
export function allyMaxHp(L: number, sp: Species): number {
  return Math.round((sp.base.hp + B.HP_BASE_ADD) * B.ALLY_HP_GROWTH ** L);
}
export function allyOffense(L: number, b: number): number {
  return (b / B.ALLY_ATK_DIV) * B.ALLY_ATK_GROWTH ** L;
}
export function attackIntervalMs(sp: Species, speedMult = 1): number {
  return (
    clamp((B.ATK_INTERVAL_BASE_MS * B.SPD_REF) / sp.base.spd, B.ATK_INTERVAL_MIN_MS, B.ATK_INTERVAL_MAX_MS) /
    speedMult
  );
}
export function allyMoveSpeed(sp: Species, speedMult = 1): number {
  return (B.ALLY_SPEED_BASE + sp.base.spd * B.ALLY_SPEED_PER_SPD) * speedMult;
}
export function wildChaseSpeed(sp: Species): number {
  return B.WILD_CHASE_BASE + sp.base.spd * B.WILD_CHASE_PER_SPD;
}
export function defMult(defStat: number): number {
  return clamp((2 * B.DEF_REF) / (B.DEF_REF + defStat), B.DEF_MULT_MIN, B.DEF_MULT_MAX);
}

export function bossBaseHp(stage: number): number {
  return B.WILD_HP_BASE * B.WILD_HP_GROWTH ** (stage - 1);
}
export function bossMaxHp(stage: number): number {
  return Math.round(B.BOSS_HP_MULT * bossBaseHp(stage));
}
export function bossDef(stage: number): number {
  return B.BOSS_DEF_RATIO * bossBaseHp(stage);
}
export function bossAtk(stage: number): number {
  return B.BOSS_ATK_MULT * B.WILD_ATK_BASE * B.WILD_ATK_GROWTH ** (stage - 1);
}

export function baseChance(
  sp: Species,
  ball: 'poke' | 'great' | 'ultra',
  paralyzed: boolean,
  pity: number,
): number {
  const p0 = (B.CATCH_RATE_SCALE * sp.catchRate) / B.CATCH_RATE_MAX;
  return p0 * B.BALL_MULT[ball] * (paralyzed ? B.STATUS_CATCH_MULT : 1) + (sp.rarity === 'rare' ? pity : 0);
}
export function pCatch(base: number, tapBonus: boolean): number {
  return clamp(base + (tapBonus ? B.TAP_BONUS : 0), B.CATCH_CLAMP[0], B.CATCH_CLAMP[1]);
}

export function catchCoins(s: number, dexCount: number): number {
  return Math.round(B.COIN_BASE * B.COIN_GROWTH ** (s - 1) * (1 + B.DEX_COIN_BONUS * dexCount));
}
/** 반올림 전 값(보너스를 곱한 뒤 최종 반올림할 때 사용) */
export function catchCoinsRaw(s: number, dexCount: number): number {
  return B.COIN_BASE * B.COIN_GROWTH ** (s - 1) * (1 + B.DEX_COIN_BONUS * dexCount);
}
export function levelUpCost(L: number): number {
  return Math.round(B.LEVEL_COST_BASE * B.LEVEL_COST_GROWTH ** L);
}
export function levelCap(stars: number): number {
  return stars * B.LEVEL_CAP_PER_STAR;
}
export function starsFor(dupes: number): number {
  return B.STAR_DUPES.filter((t) => t <= dupes).length;
}
