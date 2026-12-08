import { z } from 'zod';
import { STARTER_IDS, TRAINER_NAME_MAX_LENGTH } from '../../../../src/core/starters';
import { ENCOUNTER_ITEMS, TYPE_NAMES, type Command } from '../../../../src/core/types';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';

const id = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => !(value in Object.prototype));
const slot = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const typeName = z.enum(TYPE_NAMES);
const wildId = z.number().int().positive();
const members = z.array(id).min(1).max(3);
const command = z
  .discriminatedUnion('type', [
    z.strictObject({ type: z.literal('focus'), wildId }),
    z.strictObject({ type: z.literal('captureTap'), wildId }),
    z.strictObject({ type: z.literal('useSkill'), slot, moveId: id.optional() }),
    z.strictObject({ type: z.literal('setAllowedMoves'), speciesId: id, moveIds: z.array(id).max(3) }),
    z.strictObject({ type: z.literal('travel'), locationId: id }),
    z.strictObject({ type: z.literal('challengeBoss') }),
    z.strictObject({
      type: z.literal('challengeGym'),
      locationId: id,
      party: z.tuple([id.nullable(), id.nullable(), id.nullable()]),
    }),
    z.strictObject({
      type: z.literal('setResearchAuto'),
      enabled: z.boolean(),
      specialType: typeName.nullable(),
      allowStampExchange: z.boolean().optional(),
    }),
    z.strictObject({ type: z.literal('setResearchExcluded'), speciesId: id, excluded: z.boolean() }),
    z.strictObject({ type: z.literal('startResearch'), offerId: id, members }),
    z.strictObject({
      type: z.literal('startObservation'),
      member: id,
      locationId: id,
      targetType: typeName,
      allowStampExchange: z.boolean().optional(),
    }),
    z.strictObject({ type: z.literal('setParty'), slot, speciesId: id.nullable() }),
    z.strictObject({ type: z.literal('equipItem'), speciesId: id, itemId: id.nullable() }),
    z.strictObject({
      type: z.literal('buyBall'),
      ball: z.enum(['great', 'ultra']),
      quantity: z.union([z.literal(1), z.literal(10)]),
    }),
    z.strictObject({ type: z.literal('selectBall'), ball: z.enum(['poke', 'great', 'ultra']) }),
    z.strictObject({ type: z.literal('buyEncounterItem'), item: z.enum(ENCOUNTER_ITEMS) }),
    z.strictObject({
      type: z.literal('useEncounterItem'),
      item: z.enum(ENCOUNTER_ITEMS),
      quantity: z.union([z.literal(1), z.literal(10), z.literal(100)]).optional(),
      targetType: typeName.optional(),
    }),
    z.strictObject({ type: z.literal('toggleRepeat') }),
    z.strictObject({ type: z.literal('toggleAutoSkill') }),
    z.strictObject({ type: z.literal('setShiny'), speciesId: id, enabled: z.boolean() }),
    z.strictObject({ type: z.literal('changeForm'), speciesId: id, to: id }),
    z.strictObject({ type: z.literal('evolve'), speciesId: id, itemId: id.optional() }),
  ])
  .transform((input, ctx): Command => {
    if (input.type !== 'useEncounterItem') return input;
    if (input.item === 'type_lure' && (input.quantity ?? 1) === 1) {
      return { type: input.type, item: input.item, quantity: 1, targetType: input.targetType };
    }
    if (input.item !== 'type_lure' && !input.targetType) {
      return { type: input.type, item: input.item, quantity: input.quantity };
    }
    ctx.addIssue({ code: 'custom', message: '물건과 사용 옵션이 일치하지 않습니다' });
    return z.NEVER;
  });

const requestId = z.uuid();
const version = { requestId, gameId: z.uuid(), baseRevision: z.number().int().positive() };
export const checkpointRequest = z.strictObject(version);
export const actionRequest = z.strictObject({ ...version, command });
export const startRequest = z.union([
  z.strictObject({ requestId, generation: z.uuid().optional(), importSave: z.object({}).passthrough() }),
  z.strictObject({
    requestId,
    generation: z.uuid().optional(),
    pack: z.enum(['kanto', 'placeholder']),
    starter: z.union([
      z.enum(STARTER_IDS),
      z.strictObject({
        starterId: z.enum(STARTER_IDS),
        trainerName: z.string().trim().min(1).max(TRAINER_NAME_MAX_LENGTH),
      }),
    ]),
  }),
]);

export function parseRequest<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new BusinessException(ErrorCode.BAD_REQUEST);
  return parsed.data;
}
