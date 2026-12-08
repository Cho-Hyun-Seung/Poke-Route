import { BALANCE as B } from '../config/balance';
import { allyOffense, attackIntervalMs, defMult, moveDurationMs, researchStatMultiplier } from './formulas';
import { getMove, getSpecies, type PackIndex } from './pack';
import { zoneBonus } from './progression';
import type { GameEvent, OfflineReport, SaveData, Species } from './types';
import { isSpecialType, typeMult } from './typechart';

/** 시뮬레이터의 파티 선택용 지속 기본기 DPS(편차 1, 명중 확률 반영). */
export function allyBasicDps(px: PackIndex, save: SaveData, allyId: string, target: Species, stage = save.stage): number {
  const sp = getSpecies(px, allyId);
  const o = save.owned[allyId];
  if (!o || (o.allowedMoves && !o.allowedMoves.includes(sp.moves[0]))) return 0;
  const m = getMove(px, sp.moves[0]);
  const special = isSpecialType(m.type);
  const multiplier = researchStatMultiplier(save, sp);
  const offense = allyOffense(o.level, special ? sp.base.spAtk : sp.base.atk) * multiplier;
  const defStat = special ? target.base.spDef : target.base.def;
  const eff = o.itemId ? px.items.get(o.itemId)?.effect : undefined;
  const itemMult = eff?.kind === 'basicDamage' ? eff.mult : 1;
  const speedMult = (eff?.kind === 'speed' ? eff.mult : 1) * multiplier;
  const raw =
    ((offense * m.power) / B.POWER_DIVISOR) *
    defMult(defStat) *
    typeMult(m.type, target.types) *
    itemMult *
    zoneBonus(save, px, stage);
  const perHit = Math.max(1, Math.round(raw));
  const acc = m.source.accuracy;
  const hitP = acc === null || acc >= 100 ? 1 : acc / 100;
  return (perHit * hitP) / (moveDurationMs(m, attackIntervalMs(sp, speedMult)) / 1000);
}

export function emptyReport(save: SaveData, elapsedMs: number, capped: boolean, awayMs: number): OfflineReport {
  return {
    locationId: save.locationId,
    elapsedMs,
    capped,
    battles: 0,
    captured: {},
    newSpecies: [],
    newSightings: [],
    fled: 0,
    coins: 0,
    stageFrom: save.stage,
    stageTo: save.stage,
    awayMs,
    levelUps: {},
    itemDrops: {},
  };
}

export function countOfflineEvents(report: OfflineReport, events: GameEvent[], px: PackIndex): void {
  for (const event of events) {
    if (event.t === 'captureEnd') {
      report.battles++;
      if (event.success) {
        if (event.shiny) {
          const shiny = report.shinyCaptures ??= {};
          shiny[event.speciesId] = (shiny[event.speciesId] ?? 0) + 1;
        }
        report.captured[event.speciesId] = (report.captured[event.speciesId] ?? 0) + 1;
      } else {
        report.fled++;
      }
    } else if (event.t === 'discovery') {
      report.newSightings.push(event.speciesId);
    } else if (event.t === 'itemDrop') {
      report.itemDrops[event.itemId] = (report.itemDrops[event.itemId] ?? 0) + 1;
    } else if (event.t === 'levelUp') {
      report.levelUps[event.speciesId] = event.level;
    } else if (event.t === 'researchComplete') {
      (report.researchResults ??= []).push(event.result);
    } else if (event.t === 'gymEnd') {
      report.gymResult = { locationId: event.locationId, won: event.won, badgeEarned: event.badgeEarned };
    } else if (event.t === 'bossEnd') {
      report.battles++;
      if (event.caught) {
        const zone = px.zones.find((z) => z.bossId === event.bossId);
        if (zone) report.captured[zone.bossSpeciesId] = (report.captured[zone.bossSpeciesId] ?? 0) + 1;
      }
    }
  }
}
