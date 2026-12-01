import { BALANCE } from '../config/balance';
import type { TypeName } from './types';

// 5.4 행 = 공격 타입, 열 = 방어 타입. 표에 없는 조합은 1.
const T: Partial<Record<TypeName, Partial<Record<TypeName, number>>>> = {
  normal: { rock: 0.5 },
  flying: { bug: 2, grass: 2, electric: 0.5, rock: 0.5, fighting: 2 },
  fighting: { normal: 2, flying: 0.5, bug: 0.5, poison: 0.5, rock: 2 },
  poison: { poison: 0.5, grass: 2, rock: 0.5, ground: 0.5 },
  electric: { flying: 2, grass: 0.5, electric: 0.5, ground: 0 },
  bug: { flying: 0.5, poison: 0.5, grass: 2, fighting: 0.5 },
  rock: { flying: 2, bug: 2, ground: 0.5, fighting: 0.5 },
  grass: { ground: 2, rock: 2, poison: 0.5, flying: 0.5, grass: 0.5, bug: 0.5 },
  ground: { flying: 0, bug: 0.5, poison: 2, grass: 0.5, electric: 2, rock: 2 },
};

/** 원작 배율 곱. 0이면 IMMUNE_FLOOR. */
export function typeMult(attack: TypeName, defense: readonly TypeName[]): number {
  let m = 1;
  for (const d of defense) m *= T[attack]?.[d] ?? 1;
  return m === 0 ? BALANCE.IMMUNE_FLOOR : m;
}
