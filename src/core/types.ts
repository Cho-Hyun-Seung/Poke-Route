import type { StarterId } from './starters';

// 개발 명세서 4장. 추가 필드는 DECISIONS.md에 기록했다.

// ---------- 콘텐츠 팩 ----------
export const TYPE_NAMES = [
  'normal', 'flying', 'bug', 'poison', 'grass', 'fire', 'water', 'electric', 'rock', 'ground', 'fighting',
] as const;
export type TypeName = (typeof TYPE_NAMES)[number];
export type Rarity = 'common' | 'uncommon' | 'rare';
export type BallKind = 'poke' | 'great' | 'ultra';
export const INCENSE_IDS = ['rare_incense', 'shiny_incense'] as const;
export type IncenseId = (typeof INCENSE_IDS)[number];
export const INCENSE_USE_QUANTITIES = [1, 10, 100] as const;
export const ENCOUNTER_ITEMS = [...INCENSE_IDS, 'type_lure'] as const;
export type EncounterItem = (typeof ENCOUNTER_ITEMS)[number];
export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night';
export type Weather = 'clear' | 'cloudy' | 'rain';
export type StatusKind = 'paralyze' | 'confuse' | 'slow' | 'rooted';

export interface Species {
  id: string;
  name: string;
  types: [TypeName] | [TypeName, TypeName];
  rarity: Rarity;
  base: { hp: number; atk: number; def: number; spAtk: number; spDef: number; spd: number };
  catchRate: number;
  encounterFactors?: {
    time?: Partial<Record<TimeOfDay, number>>;
    weather?: Partial<Record<Weather, number>>;
  };
  learnLevels: [number, number, ...number[]];
  moves: [basicMoveId: string, skillMoveId: string, ...string[]];
  /** 에셋 매니페스트 키(도감 번호). 추가 필드 */
  dexNo: number;
  /** 진화(사용자가 버튼을 눌러 진행). 추가 필드 */
  evolution?: { to: string; level: number };
  stoneEvolutions?: { itemId: string; to: string }[];
}

export type MoveKind = 'attack' | 'area' | 'status' | 'heal' | 'drain' | 'burrow' | 'bind' | 'buff' | 'debuff';
export type ModifierStat = 'attack' | 'defense' | 'speed' | 'accuracy';

export interface Move {
  id: string;
  name: string;
  type: TypeName;
  kind: MoveKind;
  source: { power: number | 'weight'; accuracy: number | null; pp: number };
  power: number;
  cooldownMs: number;
  range?: number;
  radius?: number;
  maxPp: number;
  ppRegenSec: number;
  status?: { kind: StatusKind; durationSec: number };
  modifier?: { stat: ModifierStat; multiplier: number; durationSec: number };
  healPct?: number;
  rainHealMult?: number;
  drainPct?: number;
  ticks?: number;
  noEffectOn?: TypeName[];
}

export type ZoneId = 'zone1' | 'zone2' | 'zone3';
export type HabitatId =
  | 'route1'
  | 'viridian_forest'
  | 'mt_moon_1f'
  | 'mt_moon_b1f'
  | 'mt_moon_b2f'
  | 'digletts_cave_b1f'
  | 'rock_tunnel_1f'
  | 'rock_tunnel_b1f';
export interface Habitat {
  id: HabitatId;
  name: string;
  exposure: 'outdoor' | 'cave';
  stages: [from: number, to: number];
  slots: { speciesId: string; level: number; weight: number }[];
}
export interface JourneyLocation {
  id: string;
  name: string;
  unlockStage: number;
  kind: 'town' | 'route' | 'forest' | 'cave' | 'landmark' | 'sea';
  slots: Habitat['slots'];
  giftEncounters?: { requires: string; slots: Habitat['slots'] };
  gift?: { speciesId: string; level: number };
  gym?: { opponents: { speciesId: string; level: number }[]; badge: { spriteId: number } };
}

export interface Journey {
  start: string;
  locations: JourneyLocation[];
  connections: { from: string; to: string }[];
  itinerary: string[];
}

export type BossId = 'b1' | 'b2' | 'b3';
export interface Zone {
  id: ZoneId;
  name: string;
  stages: [from: number, to: number];
  bossId: BossId;
  bossSpeciesId: string;
  /** 보스 표시 레벨. 추가 필드 */
  bossLevel: number;
  /** 보스 포획 보상 물건. 추가 필드 */
  bossItemId: string;
  areas: Habitat[];
}

export type ItemEffect =
  | { kind: 'evolutionStone' }
  | { kind: 'hpRegen'; pctPerSec: number }
  | { kind: 'ppRegen'; mult: number }
  | { kind: 'recatch' }
  | { kind: 'basicDamage'; mult: number }
  | { kind: 'speed'; mult: number }
  | { kind: 'coinOnCatch'; mult: number };
export interface Item {
  id: string;
  name: string;
  desc: string;
  effect: ItemEffect;
}

export interface Pack {
  id: 'kanto' | 'placeholder';
  species: Species[];
  moves: Move[];
  zones: Zone[];
  journey: Journey;
  items: Item[];
}

// ---------- 런타임 ----------
export type UnitState =
  | 'wander'
  | 'chase'
  | 'attack'
  | 'retreat'
  | 'rest'
  | 'idle'
  | 'capturing'
  | 'fleeing';

export interface Unit {
  uid: number;
  side: 'wild' | 'ally' | 'boss' | 'trainer';
  speciesId: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  level: number;
  hp: number;
  maxHp: number;
  atk: number;
  spAtk: number;
  attackIntervalMs: number;
  moveSpeed: number;
  state: UnitState;
  targetUid: number | null;
  attackCooldownMs: number;
  statuses: { kind: StatusKind; remainingMs: number }[];
  modifiers?: { stat: ModifierStat; multiplier: number; remainingMs: number }[];
  // ally 전용
  slot?: 0 | 1 | 2;
  pp?: number;
  ppTimerMs?: number;
  /** 이전 저장의 공용 타이머를 읽을 때만 사용한다. */
  cooldownDurationMs?: number;
  moveCooldowns?: Record<string, { remainingMs: number; durationMs: number }>;
  lastSkillId?: string;
  moveEnergy?: Record<string, { pp: number; timerMs: number }>;
  restMs?: number;
  itemId?: string | null;
  burrowMs?: number;
  // wild 전용
  shiny?: boolean;
  rarity?: Rarity;
  spawnStage?: number;
  aggroUid?: number | null;
  wanderTo?: { x: number; y: number };
  capture?: { elapsedMs: number; tapBonus: boolean; lastHitUid: number | null; baseChance: number; ball?: BallKind };
  // 추가 필드(DECISIONS.md)
  /** 목표 재탐색까지 남은 ms(ally) / 배회 정지 남은 ms(wild) */
  timerMs?: number;
  /** 도망 페이드 남은 ms */
  fadeMs?: number;
  /** 구멍파기 목표 */
  burrowMoveId?: string;
  burrowTargetUid?: number | null;
  /** 조이기 진행: 대상, 남은 타격 수, 다음 타격까지 ms */
  bind?: { moveId?: string; dstUid: number; left: number; nextMs: number } | null;
  /** 마지막 이동 방향(렌더용) */
  faceX?: number;
  faceY?: number;
  /** 행동(공격 모션) 일련번호, 렌더가 변화를 감지 */
  actSeq?: number;
}

export interface OwnedEntry {
  researchFullAt?: number;
  researchExcluded?: boolean;
  formMoves?: Record<string, string[]>;
  shiny?: boolean;
  allowedMoves?: string[];
  level: number;
  xp: number;
  itemId: string | null;
}

export interface BossRecord {
  caught: boolean;
  hpLeft: number | null;
  nextTryAt: number;
}

export interface BossRun {
  bossId: BossId;
  uid: number;
  stage: number;
  remainingMs: number;
  attackMs: number;
}

export interface GymRun {
  opponentIndex: number;
  remainingMs: number;
}

export interface GymResult {
  locationId: string;
  won: boolean;
  badgeEarned: boolean;
}

export interface FieldSnapshot {
  gym?: GymRun;
  units: Unit[];
  nextUid: number;
  spawnTimers: number[];
  focus: { wildId: number; remainingMs: number } | null;
  boss: BossRun | null;
  rngState: number;
  tickRemainderMs: number;
}

export interface ResearchOffer {
  id: string;
  targetType: TypeName;
  count: number;
  levelGoal: number;
}

export interface ResearchRun {
  kind: 'regular' | 'special';
  targetType: TypeName;
  members: string[];
  locationId?: string;
  startedAt: number;
  baseOnly?: string[];
  xp: number;
}

export interface ResearchResult {
  kind: ResearchRun['kind'];
  /** 타입별 도장 도입 이전에 받은 보상에는 타입 기록이 없다. */
  stampType?: TypeName;
  baseOnly?: string[];
  targetType: TypeName;
  members: string[];
  locationId?: string;
  xp: number;
  invitation: boolean;
  clueType?: TypeName;
}

export interface ResearchState {
  offers: ResearchOffer[];
  /** 한 번의 오프라인 구간에서 최대 12시간만 흐르는 의뢰 시계. */
  clockMs: number;
  auto: boolean;
  specialType: TypeName | null;
  allowStampExchange: boolean;
  stampsEarned: Partial<Record<TypeName, number>>;
  nextOfferAt: number;
  active: ResearchRun | null;
  invitations: Partial<Record<TypeName, number>>;
  typeStacks: Partial<Record<TypeName, number>>;
  observations: { member: string; locationId: string; targetType: TypeName; count: number; clueType?: TypeName }[];
  lastResult: ResearchResult | null;
}

export interface SaveData {
  version: 2;
  trainerName?: string;
  /** 오박사에게 받은 파트너. 도입부 추가 이전 저장에는 없다. */
  starterId?: StarterId;
  pack: Pack['id'];
  worldStartedAt: number;
  locationId: string;
  visitedLocations: string[];
  gymBadges?: string[];
  /** 각 여행지에서 실제로 만난 종. 포획·진화 도감과 별도로 기록한다. */
  encounteredAt: Record<string, string[]>;
  itineraryIndex: number;
  lastSeen: number;
  stage: number;
  maxStage: number;
  repeatStage: boolean;
  stageCaptures: number;
  coins: number;
  ball: BallKind;
  ballStock: Record<Exclude<BallKind, 'poke'>, number>;
  /** 향로별 만료 시각(epoch ms). */
  encounterBoosts?: Partial<Record<IncenseId, number>>;
  lure?: { type: TypeName; remaining: number };
  research?: ResearchState;
  /** 기존 v2 저장 형식과 호환하기 위해 항상 true로 기록한다. */
  autoSkill: boolean;
  party: [string | null, string | null, string | null];
  owned: Record<string, OwnedEntry>;
  dex: string[];
  shinyDex?: string[];
  items: Record<string, number>;
  pity: Record<string, number>;
  bosses: Record<BossId, BossRecord>;
  stats: { captures: number; fled: number; playMs: number; boss1AtPlayMs: number | null };
  field?: FieldSnapshot;
}

export type GameEvent =
  | { t: 'researchComplete'; result: ResearchResult }
  | { t: 'spawn'; uid: number; shinySpecies?: string }
  | { t: 'discovery'; locationId: string; speciesId: string }
  | { t: 'hit'; src: number; dst: number; moveId: string; dmg: number; mult: number }
  | { t: 'miss'; src: number; dst: number; moveId: string }
  | { t: 'heal'; src: number; dst: number; amount: number }
  | { t: 'status'; dst: number; kind: StatusKind }
  | { t: 'modifier'; src: number; dst: number; moveId: string; stat: ModifierStat }
  | { t: 'noEffect'; src: number; dst: number }
  | { t: 'captureStart'; uid: number; p: number }
  | { t: 'captureEnd'; uid: number; success: boolean; speciesId: string; shiny?: boolean; companion?: string; isNew: boolean; coins: number; xp: number }
  | { t: 'exhausted'; uid: number }
  | { t: 'returned'; uid: number }
  | { t: 'stageUp'; stage: number }
  | { t: 'levelUp'; speciesId: string; level: number }
  | { t: 'gift'; speciesId: string; level: number }
  | { t: 'itemDrop'; itemId: string }
  | ({ t: 'gymEnd' } & GymResult)
  | { t: 'bossStart'; bossId: string }
  | { t: 'bossEnd'; bossId: string; caught: boolean }
  // 추가 이벤트(DECISIONS.md)
  | { t: 'cast'; src: number; moveId: string; dst: number | null }
  | { t: 'habitatChange'; habitatId: string }
  | { t: 'complete' }
  | { t: 'evolve'; from: string; to: string; uid: number | null; merged: boolean };

export type Command =
  | { type: 'focus'; wildId: number }
  | { type: 'useSkill'; slot: 0 | 1 | 2; moveId?: string }
  | { type: 'setAllowedMoves'; speciesId: string; moveIds: string[] }
  | { type: 'captureTap'; wildId: number }
  | { type: 'travel'; locationId: string }
  | { type: 'challengeBoss' }
  | { type: 'setResearchAuto'; enabled: boolean; specialType: TypeName | null; allowStampExchange?: boolean }
  | { type: 'setResearchExcluded'; speciesId: string; excluded: boolean }
  | { type: 'startResearch'; offerId: string; members: string[] }
  | { type: 'startObservation'; targetType: TypeName; member: string; locationId: string; allowStampExchange?: boolean }
  | { type: 'challengeGym'; locationId: string; party: SaveData['party'] }
  | { type: 'setParty'; slot: 0 | 1 | 2; speciesId: string | null }
  | { type: 'equipItem'; speciesId: string; itemId: string | null }
  | { type: 'buyBall'; ball: Exclude<BallKind, 'poke'>; quantity: 1 | 10 }
  | { type: 'selectBall'; ball: BallKind }
  | { type: 'buyEncounterItem'; item: EncounterItem }
  | { type: 'useEncounterItem'; item: IncenseId; quantity?: (typeof INCENSE_USE_QUANTITIES)[number] }
  | { type: 'useEncounterItem'; item: 'type_lure'; targetType?: TypeName; quantity?: 1 }
  | { type: 'toggleRepeat' }
  | { type: 'toggleAutoSkill' }
  | { type: 'setShiny'; speciesId: string; enabled: boolean }
  | { type: 'changeForm'; speciesId: string; to: string }
  | { type: 'evolve'; speciesId: string; itemId?: string };

export type CommandResult = { ok: true } | { ok: false; reason: string };

export interface OfflineReport {
  researchResults?: ResearchResult[];
  locationId: string;
  itemDrops: Record<string, number>;
  elapsedMs: number;
  capped: boolean;
  battles: number;
  captured: Record<string, number>;
  shinyCaptures?: Record<string, number>;
  newSpecies: string[];
  newSightings: string[];
  gymResult?: GymResult;
  fled: number;
  coins: number;
  stageFrom: number;
  stageTo: number;
  /** 추가: 상한 이전 실제 공백(ms) */
  awayMs: number;
  /** 전투·재포획 경험치로 레벨이 오른 종과 도달 레벨 */
  levelUps: Record<string, number>;
}
