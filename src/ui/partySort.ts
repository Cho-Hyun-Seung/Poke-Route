import type { SaveData, Species } from '../core/types';
import { h } from './dom';

const sortLabels = {
  deployed: '출전 우선',
  levelDesc: '높은 레벨순',
  levelAsc: '낮은 레벨순',
  name: '이름순 (가나다)',
  dex: '도감 번호순',
} as const;
type SortMode = keyof typeof sortLabels;
const storageKey = 'wildroute_party_sort';
const koreanNames = new Intl.Collator('ko', { numeric: true });

function isSortMode(value: string | null): value is SortMode {
  return value !== null && Object.hasOwn(sortLabels, value);
}

export function partySortControl(onChange: () => void) {
  let mode: SortMode = 'deployed';
  try {
    const stored = localStorage.getItem(storageKey);
    if (isSortMode(stored)) mode = stored;
  } catch { /* 저장소를 사용할 수 없으면 이번 화면에서만 정렬한다. */ }
  const select = h('select', { id: 'party-sort', class: 'btn', 'data-party-sort': '' },
    ...Object.entries(sortLabels).map(([value, label]) => h('option', { value }, label)));
  select.value = mode;
  select.addEventListener('change', () => {
    if (!isSortMode(select.value)) return;
    mode = select.value;
    try { localStorage.setItem(storageKey, mode); } catch { /* 현재 선택은 유지한다. */ }
    onChange();
  });
  const element = h('label', { class: 'party-sort' }, '목록 정렬', select);
  return { element, get mode() { return mode; } };
}

export function sortedPartySpecies(species: readonly Species[], save: SaveData, mode: SortMode): Species[] {
  return species.filter((sp) => save.owned[sp.id]).sort((a, b) => {
    const dexOrder = a.dexNo - b.dexNo;
    switch (mode) {
      case 'deployed':
        return Number(save.party.includes(b.id)) - Number(save.party.includes(a.id)) || dexOrder;
      case 'levelDesc':
        return save.owned[b.id]!.level - save.owned[a.id]!.level || dexOrder;
      case 'levelAsc':
        return save.owned[a.id]!.level - save.owned[b.id]!.level || dexOrder;
      case 'name':
        return koreanNames.compare(a.name, b.name) || dexOrder;
      case 'dex':
        return dexOrder;
    }
  });
}
