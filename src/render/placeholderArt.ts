// 8.4 플레이스홀더 텍스처. 시트를 못 불러온 종은 이 텍스처로 그린다.
import type Phaser from 'phaser';
import type { Pack, TypeName } from '../core/types';

export const TYPE_COLOR: Record<TypeName, number> = {
  normal: 0xa8a77a,
  flying: 0xa98ff3,
  bug: 0xa6b91a,
  poison: 0xa33ea1,
  grass: 0x7ac74c,
  fire: 0xee8130,
  water: 0x6390f0,
  electric: 0xf7d02c,
  rock: 0xb6a136,
  ground: 0xe2bf65,
  fighting: 0xc22e28,
};

function darker(c: number): number {
  const r = ((c >> 16) & 255) * 0.55;
  const g = ((c >> 8) & 255) * 0.55;
  const b = (c & 255) * 0.55;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

export function makePlaceholderTextures(scene: Phaser.Scene, pack: Pack): void {
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  for (const sp of pack.species) {
    for (const [prefix, s] of [
      ['sp', 1],
      ['boss', 2],
    ] as const) {
      const key = `${prefix}_${sp.id}`;
      if (scene.textures.exists(key)) continue;
      g.clear();
      const c = TYPE_COLOR[sp.types[0]];
      // 2배 렌더 기준으로 그린다
      const k = s * 2;
      if (sp.rarity === 'rare') {
        g.fillStyle(0xffe089);
        g.fillCircle(8 * k, 8 * k, 7.5 * k);
      }
      g.fillStyle(darker(c));
      g.fillCircle(8 * k, 8 * k, 7 * k);
      g.fillStyle(c);
      g.fillCircle(8 * k, 8 * k, 6 * k);
      const t2 = sp.types[1];
      if (t2) {
        g.fillStyle(TYPE_COLOR[t2]);
        g.fillRect(11 * k, 11 * k, 4 * k, 4 * k);
      }
      g.generateTexture(key, 16 * k, 16 * k);
    }
  }
  // 트레이너 10×16 + 머리
  g.clear();
  g.fillStyle(0x2a2a33);
  g.fillRect(4, 0, 12, 8);
  g.fillStyle(0xd9d9d9);
  g.fillRect(0, 8, 20, 24);
  g.fillStyle(0x6fb6ff);
  g.fillRect(0, 18, 20, 4);
  g.generateTexture('trainer', 20, 32);
  drawCenterTexture(g);
  for (const [kind, top] of [['poke', 0xe5544b], ['great', 0x3677cf], ['ultra', 0x333540]] as const) {
    g.clear();
    g.fillStyle(0x1b1b1f).fillCircle(6, 6, 6);
    g.fillStyle(0xf4f4f4).fillCircle(6, 6, 5);
    g.fillStyle(top).beginPath().slice(6, 6, 5, Math.PI, 0, false).fillPath();
    if (kind !== 'poke') {
      g.fillStyle(kind === 'great' ? 0xed5a51 : 0xffd856);
      g.fillRect(3, 2, 2, 3).fillRect(7, 2, 2, 3);
      if (kind === 'ultra') g.fillRect(5, 3, 2, 1);
    }
    g.fillStyle(0x1b1b1f).fillRect(1, 5, 10, 2).fillRect(4, 4, 4, 4);
    g.fillStyle(0xffffff).fillRect(5, 5, 2, 2);
    g.generateTexture(`ball_${kind}`, 12, 12);
  }
  // 2px 입자
  g.clear();
  g.fillStyle(0xffffff);
  g.fillRect(0, 0, 2, 2);
  g.generateTexture('px', 2, 2);
  g.destroy();
}

/** 회복 센터 64×60(렌더 px). 문 가운데 아래가 LAYOUT.TRAINER(지친 아군이 돌아오는 곳). */
export const CENTER = { w: 64, h: 60, doorX: 32, doorY: 58 } as const;
const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];

function drawCenterTexture(g: Phaser.GameObjects.Graphics): void {
  const { w, h } = CENTER;
  g.clear();
  // 벽
  g.fillStyle(0x4a4a58).fillRect(3, 17, w - 6, h - 17);
  g.fillStyle(0xf3f0e6).fillRect(4, 18, w - 8, h - 21);
  g.fillStyle(0xd9d4c6).fillRect(4, h - 7, w - 8, 4);
  // 지붕(빨강, 처마)
  g.fillStyle(0x6e1c22).fillRect(0, 6, w, 13);
  g.fillStyle(0xd0433b).fillRect(1, 7, w - 2, 10);
  g.fillStyle(0xef6a5c).fillRect(1, 7, w - 2, 2);
  g.fillStyle(0x6e1c22).fillRect(6, 1, w - 12, 6);
  g.fillStyle(0xd0433b).fillRect(7, 2, w - 14, 5);
  g.fillStyle(0xef6a5c).fillRect(7, 2, w - 14, 1);
  // 지붕 줄무늬(흰 띠)
  g.fillStyle(0xf3f0e6).fillRect(1, 15, w - 2, 2);
  // 간판: 빨간 원 + 흰 하트
  g.fillStyle(0x6e1c22).fillCircle(32, 27, 7);
  g.fillStyle(0xe0483f).fillCircle(32, 27, 6);
  g.fillStyle(0xffffff);
  HEART.forEach((row, y) => [...row].forEach((c, x) => c === '1' && g.fillRect(29 + x, 24 + y, 1, 1)));
  // 창문
  for (const x of [8, 45]) {
    g.fillStyle(0x3d5f7a).fillRect(x, 35, 11, 10);
    g.fillStyle(0x9fd6f5).fillRect(x + 1, 36, 9, 8);
    g.fillStyle(0xd8f1ff).fillRect(x + 1, 36, 3, 3);
    g.fillStyle(0x3d5f7a).fillRect(x + 5, 36, 1, 8);
  }
  // 유리 자동문
  g.fillStyle(0x3d5f7a).fillRect(22, 37, 20, 20);
  g.fillStyle(0x8fcff2).fillRect(23, 38, 18, 19);
  g.fillStyle(0xc9ecff).fillRect(24, 39, 4, 6);
  g.fillStyle(0x3d5f7a).fillRect(31, 38, 2, 19);
  // 문 위 차양
  g.fillStyle(0xd0433b).fillRect(20, 35, 24, 3);
  // 계단
  g.fillStyle(0xb9b3a4).fillRect(18, h - 3, 28, 3);
  g.generateTexture('center', w, h);
}
