// 7.1 헤드리스 밸런스 시뮬레이터. npm run sim -- --minutes 120 --seed 1 [--pack kanto]
import { BALANCE as B } from '../src/config/balance';
import { canChallenge } from '../src/core/boss';
import { effectiveSlots, environmentAt, totalWeight } from '../src/core/environment';
import { bossLocation, currentLocation, leagueId, nextHopTo, nextJourneyStop } from '../src/core/journey';
import { moveUnlock, selectedMoves } from '../src/core/moveset';
import { levelCap, levelUpCost, zoneOf } from '../src/core/formulas';
import { allyBasicDps } from '../src/core/offline';
import { getSpecies } from '../src/core/pack';
import { nextBall } from '../src/core/progression';
import type { SaveData } from '../src/core/types';
import { apply, applyOffline, createWorld, drainEvents, tick, toSave, type World } from '../src/core/world';
import { loadPack } from './load-packs';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? def) : def;
}
const minutes = Number(arg('minutes', '120'));
const seed = Number(arg('seed', '1'));
const packId = arg('pack', 'kanto') as 'kanto' | 'placeholder';
const quiet = process.argv.includes('--quiet');
const pack = loadPack(packId);

const w = createWorld(pack, 'k001', seed, 0);
let now = 0;

/** 현재 환경의 온라인 전체 슬롯 평균 DPS */
function fieldScore(world: World, id: string): number {
  const h = currentLocation(world);
  const env = environmentAt(world.save.worldStartedAt, now);
  const slots = effectiveSlots(world.px, h, env);
  const tot = totalWeight(slots);
  let s = 0;
  for (const sl of slots) s += (sl.weight / tot) * allyBasicDps(world.px, world.save, id, getSpecies(world.px, sl.speciesId));
  return s;
}
function bossScore(world: World, id: string): number {
  const z = zoneOf(world.px, world.save.stage);
  return allyBasicDps(world.px, world.save, id, getSpecies(world.px, z.bossSpeciesId));
}
function chooseParty(world: World, score: (wd: World, id: string) => number): string[] {
  const owned = Object.keys(world.save.owned);
  const ranked = owned
    .map((id) => ({ id, s: score(world, id), no: getSpecies(world.px, id).dexNo }))
    .sort((a, b) => b.s - a.s || a.no - b.no);
  const pick = ranked.slice(0, 3).map((r) => r.id);
  const healer = owned.find((id) => {
    const sp = getSpecies(world.px, id);
    const o = world.save.owned[id];
    return o && selectedMoves(sp, o).includes('moonlight') && o.level >= moveUnlock(sp, 'moonlight');
  });
  if (healer && !pick.includes(healer)) pick[Math.min(2, pick.length)] = healer;
  return pick;
}
function setParty(world: World, ids: string[]): void {
  for (let i = 0; i < 3; i++) {
    const want = ids[i] ?? null;
    if (world.save.party[i] === want) continue;
    // 다른 슬롯에 있으면 먼저 비운다
    const j = world.save.party.indexOf(want);
    if (want && j >= 0) apply(world, { type: 'setParty', slot: j as 0 | 1 | 2, speciesId: null }, now);
    apply(world, { type: 'setParty', slot: i as 0 | 1 | 2, speciesId: want }, now);
  }
}

function bot(world: World): void {
  const s = world.save;
  if (world.boss || world.completed) return;
  let destination: string;
  if (s.bosses.b3.caught) destination = leagueId;
  else if (s.stage < 5) destination = 'route1';
  else if (s.stage <= 10) destination = 'viridian_forest';
  else if (s.stage < 14) destination = 'mt_moon_1f';
  else if (s.stage <= 20) destination = 'mt_moon_b2f';
  else if (s.stage < 30 || s.stageCaptures < B.STAGE_CAPTURES) destination = 'rock_tunnel_1f';
  else destination = bossLocation(world).id;
  if (s.locationId !== destination) {
    const itinerary = world.px.pack.journey.itinerary;
    const ahead = itinerary.indexOf(destination, s.itineraryIndex + 1) !== -1;
    const step = (ahead ? nextJourneyStop(world) : nextHopTo(world, destination)) ?? nextJourneyStop(world);
    if (step) apply(world, { type: 'travel', locationId: step.id }, now);
  }
  if (canChallenge(world).ok) {
    setParty(world, chooseParty(world, bossScore));
    const r = apply(world, { type: 'challengeBoss' }, now);
    if (r.ok) {
      bossTries[zoneOf(world.px, s.stage).bossId]++;
      return;
    }
  }
  const nb = nextBall(s);
  let reserve = 0;
  if (nb?.unlocked) {
    if (s.coins >= nb.cost) {
      apply(world, { type: 'upgradeBall' }, now);
      if (!ballAt[nb.ball]) ballAt[nb.ball] = now;
    } else reserve = nb.cost;
  }
  // 진화할 수 있으면 바로 진화(진화형 능력치가 같거나 높다)
  for (const id of Object.keys(s.owned)) apply(world, { type: 'evolve', speciesId: id }, now);
  if (currentLocation(world).slots.length) setParty(world, chooseParty(world, fieldScore));
  for (;;) {
    const cands = s.party
      .filter((p): p is string => !!p && !!s.owned[p])
      .filter((p) => {
        const o = s.owned[p];
        return o !== undefined && o.level < levelCap(o.stars);
      })
      .sort((a, b) => levelUpCost(s.owned[a]?.level ?? 0) - levelUpCost(s.owned[b]?.level ?? 0));
    const c = cands[0];
    if (!c) break;
    const cost = levelUpCost(s.owned[c]?.level ?? 0);
    if (s.coins - cost < reserve) break;
    if (!apply(world, { type: 'levelUp', speciesId: c }, now).ok) break;
  }
  for (const p of s.party) {
    if (!p || s.owned[p]?.itemId) continue;
    for (const it of Object.keys(s.items)) if (apply(world, { type: 'equipItem', speciesId: p, itemId: it }, now).ok) break;
  }
  if (s.bosses.b1.caught && !s.autoSkill) apply(world, { type: 'toggleAutoSkill' }, now);
}

const bossTries = { b1: 0, b2: 0, b3: 0 };
const bossLeft: Record<string, number[]> = { b1: [], b2: [], b3: [] };
const ballAt: Record<string, number> = {};
const milestones: Record<string, number> = {};
const stageAt: Record<number, number> = { 1: 0 };
let stage15: SaveData | null = null;
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

if (!quiet) console.log('분\t환경\t단계\t코인\t파티 Lv\t도감\t포획\t도망');
const end = minutes * 60_000;
for (let t = 0; t < end; t += B.TICK_MS) {
  now = t + B.TICK_MS;
  tick(w, B.TICK_MS, now);
  for (const e of drainEvents(w)) {
    if (e.t === 'stageUp') {
      stageAt[e.stage] = now;
      if (e.stage === 5 || e.stage === 10) milestones[`stage ${e.stage}`] ??= now;
      if (e.stage === 15 && !stage15) stage15 = toSave(w, now);
    }
    if (e.t === 'complete') milestones['리그 도착'] ??= now;
    if (e.t === 'bossEnd') {
      if (e.caught) milestones[`${e.bossId} 포획`] ??= now;
      else bossLeft[e.bossId]?.push(w.save.bosses[e.bossId as 'b1'].hpLeft ?? 0);
    }
  }
  if (now % 1000 === 0) bot(w);
  if (!quiet && now % 60_000 === 0) {
    const env = environmentAt(0, now);
    const s = w.save;
    const lv = s.party.map((p) => (p ? `${getSpecies(w.px, p).name}${s.owned[p]?.level}` : '-')).join(',');
    console.log(`${now / 60000}\t${env.time}/${env.weather}\t${s.stage}\t${Math.round(s.coins)}\t${lv}\t${s.dex.length}\t${s.stats.captures}\t${s.stats.fled}`);
  }
}

const s = w.save;
console.log('\n== 마일스톤 ==');
for (const [k, v] of Object.entries(milestones)) console.log(`${k}: ${fmt(v)}`);
console.log(`볼 구입: ${Object.entries(ballAt).map(([k, v]) => `${k} ${fmt(v)}`).join(', ') || '없음'}`);
console.log(`보스 도전 횟수: b1 ${bossTries.b1} · b2 ${bossTries.b2} · b3 ${bossTries.b3}`);
console.log(`보스 실패 시 남은 HP: ${JSON.stringify(bossLeft)}`);
const total = s.stats.captures + s.stats.fled;
console.log(`도망 비율: ${total ? ((s.stats.fled / total) * 100).toFixed(1) : 0}% (${s.stats.fled}/${total})`);
const durations: string[] = [];
let maxStageMs = 0;
for (let st = 1; st < 30; st++) {
  const a = stageAt[st];
  const b = stageAt[st + 1];
  if (a !== undefined && b !== undefined) {
    durations.push(`${st}:${fmt(b - a)}`);
    if (st % 10 !== 0) maxStageMs = Math.max(maxStageMs, b - a);
  }
}
console.log(`단계별 소요: ${durations.join(' ')}`);
console.log(`보스 제외 한 단계 최대 소요: ${fmt(maxStageMs)}`);
if (stageAt[24] !== undefined && stageAt[25] !== undefined) console.log(`24→25 소요: ${fmt(stageAt[25] - stageAt[24])}`);
const snap = stage15 as SaveData | null;
if (snap) {
  const ow = createWorld(pack, snap, seed, snap.lastSeen);
  const rep = applyOffline(ow, snap.lastSeen + 3_600_000);
  console.log(`\n== 오프라인 1시간(stage 15) ==\n${JSON.stringify(rep)}`);
}
console.log(
  `\nJSON ${JSON.stringify({ seed, milestones, bossTries, fleeRate: total ? s.stats.fled / total : 0, maxStageMs, stage: s.stage, location: s.locationId, visited: s.visitedLocations.length, completed: w.completed })}`,
);
