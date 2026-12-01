import type { Species, TimeOfDay, TypeName, Weather } from '../core/types';

export const TYPE_KO: Record<TypeName, string> = {
  normal: '노말',
  flying: '비행',
  bug: '벌레',
  poison: '독',
  grass: '풀',
  fire: '불꽃',
  water: '물',
  electric: '전기',
  rock: '바위',
  ground: '땅',
  fighting: '격투',
};

export const typeNames = (sp: Species): string => sp.types.map((type) => TYPE_KO[type]).join('·');

export const TIME_LABEL: Record<TimeOfDay, string> = { morning: '🌅 아침', day: '☀️ 낮', evening: '🌇 저녁', night: '🌙 밤' };
export const TIME_WORD: Record<TimeOfDay, string> = { morning: '아침', day: '낮', evening: '저녁', night: '밤' };
export const TIME_COLOR: Record<TimeOfDay, string> = { morning: '#f4b27a', day: '#8fcf74', evening: '#c9744f', night: '#2b3466' };
export const WEATHER_LABEL: Record<Weather, string> = { clear: '☀️ 맑음', cloudy: '☁️ 흐림', rain: '🌧️ 비' };
export const ITEM_ICON: Record<string, string> = {
  hp_regen: '🔔',
  pp_regen: '🔮',
  recatch: '🎯',
  power_band: '🎗️',
  quick_feather: '🪶',
  lucky_coin: '🪙',
};
export const BALL_LABEL = { poke: '기본 볼', great: '상급 볼', ultra: '특급 볼' } as const;
export const REASON: Record<string, string> = {
  coins: '코인이 부족해요',
  levelCap: '별을 올려야 더 키울 수 있어요',
  locked: '아직 잠겨 있어요',
  moveLimit: '사용할 기술은 세 개까지 선택할 수 있어요',
  noMoves: '상세 보기에서 사용할 기술을 선택하세요',
  moveBanned: '사용이 금지된 기술이에요',
  invalidMove: '이 포켓몬이 배울 수 없는 기술이에요',
  notOwned: '아직 보유하지 않은 포켓몬이에요',
  busy: '복귀 정산이 끝나면 다시 선택하세요',
  pp: 'PP가 부족해요',
  tired: '지쳐서 쉬는 중이에요',
  noPp: 'PP가 없어요',
  exhausted: '지쳐서 쉬는 중이에요',
  inBoss: '보스전 중에는 할 수 없어요',
  notAdjacent: '현재 위치에서 이어지는 길을 선택하세요',
  routeLocked: '앞선 경로를 방문한 뒤 이동할 수 있어요',
  bossLocation: '보스 위치 보기에서 도전 장소를 확인하세요',
  duplicate: '이미 출전 중이에요',
  noStock: '남은 물건이 없어요',
  cooldown: '아직 재도전할 수 없어요',
  party: '출전한 포켓몬이 없어요',
  captures: '이 단계에서 10마리를 잡아야 해요',
  emptySlot: '빈 슬롯이에요',
};
