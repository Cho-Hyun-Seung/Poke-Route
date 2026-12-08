import { BALANCE } from '../config/balance';
import { TYPE_NAMES, type SaveData, type TypeName } from './types';

export const STAMP_TYPES = [...TYPE_NAMES, 'common'] as const;
export type StampType = (typeof STAMP_TYPES)[number];

export function stampItemId(type: StampType): string {
  return `research_stamp_${type}`;
}

export function stampCount(items: SaveData['items'], type: StampType): number {
  return items[stampItemId(type)] ?? 0;
}

export function totalStamps(items: SaveData['items']): number {
  return STAMP_TYPES.reduce((sum, type) => sum + stampCount(items, type), 0);
}

export function heldTypeStamps(items: SaveData['items']): Partial<Record<TypeName, number>> {
  const counts: Partial<Record<TypeName, number>> = {};
  for (const type of TYPE_NAMES) {
    const count = stampCount(items, type);
    if (count > 0) counts[type] = count;
  }
  return counts;
}

export function observationPayment(items: SaveData['items'], type: TypeName, invitations: number, allowExchange: boolean):
  { stamp: StampType; cost: number; useInvitation: boolean } | undefined {
  const held = stampCount(items, type);
  if (invitations > 0) {
    const cost = BALANCE.RESEARCH_STAMP_COST;
    if (held >= cost) return { stamp: type, cost, useInvitation: true };
    if (stampCount(items, 'common') >= cost) return { stamp: 'common', cost, useInvitation: true };
  } else if (allowExchange && held >= BALANCE.RESEARCH_EXCHANGE_COST) {
    return { stamp: type, cost: BALANCE.RESEARCH_EXCHANGE_COST, useInvitation: false };
  }
}
