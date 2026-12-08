import { BALANCE as B } from '../config/balance';
import type { PackIndex } from './pack';
import type { BallKind, Habitat, Move, SaveData, Species, Zone } from './types';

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
export function researchStatMultiplier(save: SaveData, sp: Species): number {
  const stacks = save.research?.typeStacks;
  if (!stacks) return 1;
  const [first, second] = sp.types;
  const count = (stacks[first] ?? 0) + (second && second !== first ? stacks[second] ?? 0 : 0);
  return 1 + count * B.RESEARCH_STAT_BONUS;
}
export function allyMaxHp(L: number, sp: Species, multiplier = 1): number {
  return Math.round((sp.base.hp + B.HP_BASE_ADD) * B.ALLY_HP_GROWTH ** L * multiplier);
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
/** 기술의 기준 재사용 시간을 시전자의 행동 속도와 전투 틱에 맞춘다. */
export function moveDurationMs(move: Move, intervalMs: number): number {
  const ms = move.cooldownMs * intervalMs / B.ATK_INTERVAL_BASE_MS;
  return Math.max(1, Math.round(ms / B.TICK_MS)) * B.TICK_MS;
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
  ball: BallKind,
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
export function xpToNextLevel(level: number): number {
  return level * B.XP_PER_LEVEL;
}

/** 전투 직전의 레벨 차이를 기준으로 출전과 포획 경험치를 각각 계산한다. */
export function encounterXp(baseXp: number, recipientLevel: number, opponentLevel: number): number {
  if (baseXp === 0 || recipientLevel >= B.MAX_LEVEL) return 0;
  const excessLevels = Math.max(0, recipientLevel - opponentLevel - B.XP_FULL_REWARD_GAP);
  return Math.max(1, baseXp - Math.ceil(excessLevels / B.XP_LEVELS_PER_PENALTY));
}

/** 현재 레벨에서 시작해 남은 경험치를 다음 레벨로 이월한다. */
export function applyExperience(owned: { level: number; xp: number }, amount: number): void {
  owned.xp += amount;
  while (owned.level < B.MAX_LEVEL && owned.xp >= xpToNextLevel(owned.level)) {
    owned.xp -= xpToNextLevel(owned.level);
    owned.level++;
  }
  if (owned.level >= B.MAX_LEVEL) owned.xp = 0;
}
