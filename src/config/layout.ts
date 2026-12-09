// 개발 명세서 8.2. 코어는 180×320 논리 px, 렌더는 RENDER_SCALE배(UI/UX 설계서 2.3).
export interface Rect { x: number; y: number; w: number; h: number }

export const LOGICAL = { w: 180, h: 320 } as const;
export const RENDER_SCALE = 2;
/** 회복센터 텍스처 크기와 문 위치(렌더 px). 문 아래를 TRAINER에 맞춘다. */
export const CENTER = { w: 64, h: 60, doorX: 32, doorY: 58 } as const;

export const LAYOUT = {
  HUD: { x: 0, y: 0, w: 180, h: 24 },
  PROGRESS: { x: 0, y: 24, w: 180, h: 16 },
  FIELD: { x: 0, y: 40, w: 180, h: 184 },
  GRASS: [
    { x: 12, y: 54, w: 60, h: 34 },
    { x: 104, y: 64, w: 64, h: 40 },
    { x: 30, y: 152, w: 76, h: 44 },
  ],
  TRAINER: { x: 20, y: 208 },
  ALLY_IDLE: [
    { x: 48, y: 212 },
    { x: 60, y: 204 },
    { x: 72, y: 212 },
  ],
  BOSS_SPAWN: { x: 90, y: 120 },
  PARTY_BAR: { x: 0, y: 224, w: 180, h: 52 },
  PANEL: { x: 0, y: 276, w: 180, h: 44 },
} as const;
