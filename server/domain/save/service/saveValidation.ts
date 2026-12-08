import { BALANCE } from '../../../../src/config/balance';
import { STAMP_TYPES, stampItemId } from '../../../../src/core/researchStamps';
import { parseSave, saveV2Schema } from '../../../../src/core/save';
import { ENCOUNTER_ITEMS, type SaveData } from '../../../../src/core/types';
import { loadPack } from '../../../../tools/load-packs';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';

function indexSaveReferences(id: SaveData['pack']) {
  const pack = loadPack(id);
  const itemIds = new Set(pack.items.map((item) => item.id));
  return {
    species: new Map(pack.species.map((sp) => [sp.id, sp])),
    moves: new Map(pack.moves.map((move) => [move.id, move])),
    modifiers: pack.moves.flatMap((move) => (move.modifier ? [move.modifier] : [])),
    locations: new Map(pack.journey.locations.map((location) => [location.id, location])),
    items: itemIds,
    bag: new Set([...itemIds, ...ENCOUNTER_ITEMS, ...STAMP_TYPES.map(stampItemId)]),
  };
}

const references = { kanto: indexSaveReferences('kanto'), placeholder: indexSaveReferences('placeholder') };

function invalid(path: string): never {
  throw new BusinessException(ErrorCode.INVALID_SAVE, { message: `저장 데이터 오류 · ${path}` });
}

function checkNumberRange(value: unknown): void {
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) {
    invalid('수치 범위');
  }
  if (value && typeof value === 'object') Object.values(value).forEach(checkNumberRange);
}

/** 사용자가 보내는 게스트 원본의 크기를 검사한 뒤 v2로 이관한다. */
export function normalizeImportedSave(raw: unknown, now: number): SaveData {
  if (Buffer.byteLength(JSON.stringify(raw ?? null), 'utf8') > 64 * 1024) {
    throw new BusinessException(ErrorCode.TOO_LARGE, { message: '세이브가 너무 커요' });
  }
  const parsed = saveV2Schema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error.issues.map((issue) => issue.path.join('.') || 'save').join(', '));
  const save = parsed.data as SaveData;
  const run = save.research?.active;
  if (
    run?.kind === 'regular' &&
    run.xp !== BALANCE.RESEARCH_XP &&
    run.xp !== BALANCE.RESEARCH_XP + BALANCE.RESEARCH_BONUS_XP
  ) {
    invalid('research.active.xp');
  }
  return checkPlayableSave(save, now);
}

/** 영속된 v1/v2는 기기 업로드 크기나 현재 밸런스 이전에 확정된 경험치에 구애받지 않는다. */
export function normalizeLegacySave(raw: unknown, now: number): SaveData {
  const save = parseSave(raw);
  if (!save) invalid('save');
  const ref = references[save.pack];
  // 현재 팩에서 사라진 기술·효과만 해제한다. 종, 장비, 전투, 현재 유닛 및 난수 상태는 이어간다.
  for (const [id, owned] of Object.entries(save.owned)) {
    const species = ref.species.get(id);
    if (species && owned.allowedMoves)
      owned.allowedMoves = owned.allowedMoves.filter((move) => species.moves.includes(move));
    for (const [form, moves] of Object.entries(owned.formMoves ?? {})) {
      const available = ref.species.get(form)?.moves;
      if (available) owned.formMoves![form] = moves.filter((move) => available.includes(move));
      else delete owned.formMoves![form];
    }
  }
  for (const unit of save.field?.units ?? []) {
    for (const timers of [unit.moveCooldowns, unit.moveEnergy]) {
      if (timers) for (const id of Object.keys(timers)) if (!ref.moves.has(id)) delete timers[id];
    }
    if (unit.bind?.moveId && !ref.moves.has(unit.bind.moveId)) unit.bind = null;
    if (unit.burrowMoveId && !ref.moves.has(unit.burrowMoveId)) {
      delete unit.burrowMoveId;
      unit.burrowTargetUid = null;
      unit.burrowMs = 0;
    }
    if (unit.modifiers)
      unit.modifiers = unit.modifiers.filter((mod) =>
        ref.modifiers.some((known) => known.stat === mod.stat && known.multiplier === mod.multiplier),
      );
  }
  return checkPlayableSave(save, now);
}

function checkPlayableSave(save: SaveData, now: number): SaveData {
  checkNumberRange(save);
  const ref = references[save.pack];
  const party = save.party.filter((id): id is string => id !== null);
  if (new Set(party).size !== party.length || party.some((id) => !Object.hasOwn(save.owned, id)))
    invalid('party');
  if (save.stage > save.maxStage) invalid('stage');
  for (const ids of [party, save.dex, save.shinyDex ?? [], Object.keys(save.pity)]) {
    for (const id of ids) if (!ref.species.has(id)) invalid(`종 ID ${id}`);
  }
  for (const [id, entry] of Object.entries(save.owned)) {
    const species = ref.species.get(id);
    if (!species) invalid(`owned.${id}`);
    if (entry.itemId !== null && !ref.items.has(entry.itemId)) invalid(`owned.${id}.itemId`);
    if (entry.allowedMoves?.some((move) => !species.moves.includes(move)))
      invalid(`owned.${id}.allowedMoves`);
    for (const [form, moves] of Object.entries(entry.formMoves ?? {})) {
      const formSpecies = ref.species.get(form);
      if (
        !formSpecies ||
        new Set(moves).size !== moves.length ||
        moves.some((move) => !formSpecies.moves.includes(move))
      ) {
        invalid(`owned.${id}.formMoves.${form}`);
      }
    }
  }
  for (const id of Object.keys(save.items)) if (!ref.bag.has(id)) invalid(`items.${id}`);
  if (save.locationId && !ref.locations.has(save.locationId)) invalid('locationId');
  for (const id of save.visitedLocations) if (!ref.locations.has(id)) invalid('visitedLocations');
  for (const [location, species] of Object.entries(save.encounteredAt)) {
    if (!ref.locations.has(location) || species.some((id) => !ref.species.has(id)))
      invalid(`encounteredAt.${location}`);
  }
  if (save.gymBadges?.some((id) => !ref.locations.get(id)?.gym)) invalid('gymBadges');
  if (save.lastSeen > now + 300_000) throw new BusinessException(ErrorCode.CLOCK_SKEW);
  if (save.stats.playMs > now + 300_000) invalid('stats.playMs');
  normalizeResearch(save, now, ref);
  validateField(save, ref);
  return save;
}

type SaveReferences = ReturnType<typeof indexSaveReferences>;

function normalizeResearch(save: SaveData, now: number, ref: SaveReferences): void {
  const board = save.research;
  if (!board) return;
  if (board.clockMs > now + 300_000) invalid('research.clockMs');
  // 구형 게시 시각이 시계보다 뒤처진 경우 다음 1개 주기로 옮겨 보고되지 않은 의뢰를 소급 생성하지 않는다.
  if (
    board.nextOfferAt <= board.clockMs ||
    board.nextOfferAt > board.clockMs + BALANCE.RESEARCH_INTERVAL_MS
  ) {
    board.nextOfferAt = board.clockMs + BALANCE.RESEARCH_INTERVAL_MS;
  }
  const run = board.active;
  if (run) {
    if (run.members.some((id) => !Object.hasOwn(save.owned, id))) invalid('research.active.members');
    if (
      run.kind === 'special' &&
      (!run.locationId || !ref.locations.get(run.locationId)?.slots.length || run.xp !== 0)
    ) {
      invalid('research.active');
    }
    if (run.baseOnly?.some((id) => !run.members.includes(id))) invalid('research.active.baseOnly');
    run.startedAt = Math.max(
      board.clockMs - BALANCE.RESEARCH_DURATION_MS,
      Math.min(run.startedAt, board.clockMs),
    );
  }
  if (
    board.observations.some((note) => !ref.species.has(note.member) || !ref.locations.has(note.locationId))
  ) {
    invalid('research.observations');
  }
  if (new Set(board.offers.map((offer) => offer.id)).size !== board.offers.length) invalid('research.offers');
}

function validateField(save: SaveData, ref: SaveReferences): void {
  const field = save.field;
  if (!field) return;
  // 정상 필드는 파티와 야생 6마리 또는 대장·체육관 상대 한 마리만 유지한다.
  if (
    field.units.length > 3 + BALANCE.WILD_TARGET_COUNT ||
    field.spawnTimers.length > BALANCE.WILD_TARGET_COUNT
  )
    invalid('field');
  if (new Set(field.units.map((unit) => unit.uid)).size !== field.units.length) invalid('field.units.uid');
  if (field.units.some((unit) => unit.uid >= field.nextUid)) invalid('field.nextUid');
  if (field.boss && (!Number.isInteger(field.boss.stage) || field.boss.stage < 1 || field.boss.stage > 30))
    invalid('field.boss.stage');
  for (const unit of field.units) {
    const species = ref.species.get(unit.speciesId);
    if (!species) invalid(`field.units.${unit.uid}.speciesId`);
    if (unit.itemId != null && !ref.items.has(unit.itemId)) invalid(`field.units.${unit.uid}.itemId`);
    if (new Set(unit.statuses.map((status) => status.kind)).size !== unit.statuses.length)
      invalid('field.units.statuses');
    const modifiers = unit.modifiers ?? [];
    if (
      new Set(modifiers.map((mod) => mod.stat + String(mod.multiplier > 1))).size !== modifiers.length ||
      modifiers.some(
        (mod) =>
          !ref.modifiers.some((known) => known.stat === mod.stat && known.multiplier === mod.multiplier),
      )
    ) {
      invalid('field.units.modifiers');
    }
    const moveIds = [...Object.keys(unit.moveCooldowns ?? {}), ...Object.keys(unit.moveEnergy ?? {})];
    if (unit.bind?.moveId) moveIds.push(unit.bind.moveId);
    if (unit.burrowMoveId) moveIds.push(unit.burrowMoveId);
    if (moveIds.some((id) => !ref.moves.has(id))) invalid('field.units.moves');
    if (!Number.isInteger(unit.level) || unit.level < 1 || unit.level > 100) invalid('field.units.level');
    if (
      unit.spawnStage !== undefined &&
      (!Number.isInteger(unit.spawnStage) || unit.spawnStage < 1 || unit.spawnStage > 30)
    )
      invalid('field.units.spawnStage');
  }
}
