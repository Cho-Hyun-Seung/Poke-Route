import type { Rarity, TimeOfDay, TypeName, Weather } from '../core/types';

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

export const stampName = (type: TypeName | 'common'): string => `${type === 'common' ? '공용' : TYPE_KO[type]} 연구 도장`;

export const typeNames = (types: readonly TypeName[]): string => types.map((type) => TYPE_KO[type]).join(', ');
export const RARITY_LABEL: Record<Rarity, string> = { common: '흔함', uncommon: '드묾', rare: '희귀' };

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
  water_stone: '💧',
  thunder_stone: '⚡',
  fire_stone: '🔥',
  moon_stone: '🌙',
};
export const BALL_LABEL = { poke: '기본 볼', great: '슈퍼볼', ultra: '하이퍼볼' } as const;
export const REASON: Record<string, string> = {
  onResearch: '조사를 마치면 출전하거나 진화할 수 있어요',
  researchFull: '의뢰가 48건 쌓였어요. 일반 의뢰 한 건을 마치면 특별 관찰을 시작할 수 있어요',
  researchLocked: '포켓몬 네 마리를 모으면 조사 의뢰가 열려요',
  researchActive: '진행 중인 조사를 먼저 마쳐 주세요',
  researchOffer: '게시판에 있는 의뢰를 선택하세요',
  researchMembers: '필요한 수만큼 서로 다른 대기 포켓몬을 선택하세요',
  researchType: '의뢰에 표시된 타입을 가진 포켓몬이 필요해요',
  researchInvitation: '이 타입의 특별 관찰 의뢰를 먼저 발견하세요',
  researchStamps: '이 타입의 연구 도장이 부족해요',
  researchLocation: '방문한 적 있는 야생 서식지를 선택하세요',
  coins: '코인이 부족해요',
  lureActive: '사용 중인 미끼가 있어요',
  lureHabitat: '이곳에서는 그 미끼의 효과가 없어요',
  locked: '아직 잠겨 있어요',
  moveLimit: '사용할 기술은 세 개까지 선택할 수 있어요',
  autoOnly: '포켓몬이 기술을 자동으로 사용해요',
  noMoves: '상세 보기에서 사용할 기술을 선택하세요',
  moveBanned: '사용이 금지된 기술이에요',
  invalidMove: '이 포켓몬이 배울 수 없는 기술이에요',
  notOwned: '아직 보유하지 않은 포켓몬이에요',
  busy: '복귀 정산이 끝나면 다시 선택하세요',
  network: '계정 서버에 연결할 수 없어요. 연결 후 다시 선택하세요',
  server: '계정에서 처리 결과를 확인하지 못했어요. 잠시 후 다시 선택하세요',
  conflict: '다른 기기에서 진행했어요. 계정 기록을 다시 불러오세요',
  account_save_changed: '계정의 모험이 변경되었어요. 다시 불러오세요',
  auth: '로그인 후 다시 선택하세요',
  rate_limited: '요청이 많아요. 잠시 후 다시 선택하세요',
  pp: 'PP가 부족해요',
  tired: '지쳐서 쉬는 중이에요',
  noPp: 'PP가 없어요',
  exhausted: '지쳐서 쉬는 중이에요',
  inGym: '체육관 도전이 끝나면 이용할 수 있어요',
  gymPartyLocked: '체육관 도전이 끝나면 출전 파티를 바꿀 수 있어요',
  shinyLocked: '이 계열의 이로치를 포획하면 색상이 열려요',
  formLocked: '해당 진화의 돌을 사용해 모습을 먼저 열어 주세요',
  formUnlocked: '이미 열린 모습이에요. 상세 화면에서 무료로 바꿀 수 있어요',
  gymPartyChanged: '파티가 바뀌었어요. 출전 명단을 다시 확인해 주세요',
  gymLocation: '체육관에서 도전해 주세요',
  inBoss: '보스전 중에는 할 수 없어요',
  invalidDestination: '현재 위치와 다른 목적지를 선택하세요',
  routeLocked: '지역의 개방 단계를 지도에서 확인해 주세요',
  bossLocation: '보스 위치 보기에서 도전 장소를 확인하세요',
  duplicate: '이미 출전 중이에요',
  stoneRequired: '진화에 사용할 돌을 선택하세요',
  wrongStone: '이 포켓몬에게 사용할 수 없는 돌이에요',
  cannotEquipStone: '진화의 돌은 가방에서 사용할 수 있어요',
  noStock: '보유 수량이 부족해요',
  invalidQuantity: '수량을 다시 선택하세요',
  cooldown: '아직 재도전할 수 없어요',
  party: '출전한 포켓몬이 없어요',
  captures: '이 단계에서 10마리를 잡아야 해요',
  emptySlot: '빈 슬롯이에요',
};
