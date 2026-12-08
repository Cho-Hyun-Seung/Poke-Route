// 시트 메타(public/sprites/meta.json)와 애니메이션 키
import type Phaser from 'phaser';

export type Clip = 'idle' | 'move' | 'attack';
export interface SpriteMeta {
  frameWidth: number;
  frameHeight: number;
  origin: { x: number; y: number };
  directions: string[];
  clips: Record<Clip, number>;
  sheets: Record<string, { idleMs: number; moveMs: number; files: Partial<Record<Clip, string>>; shiny?: Partial<Record<Clip, string>> }>;
}

export const ATTACK_MS = 700;
/** atan2 팔분면(0=오른쪽, 시계 방향) → 시트 행(down, down-right, right, …) */
const OCT2ROW = [2, 1, 0, 7, 6, 5, 4, 3];

export function dirRow(dx: number, dy: number): number {
  if (!dx && !dy) return 0;
  const o = (((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8) as number;
  return OCT2ROW[o] ?? 0;
}

export const texKey = (clip: Clip, dexNo: number, shiny = false) => `${shiny ? 'shiny_' : ''}${clip}_${dexNo}`;
export const animKey = (clip: Clip, dexNo: number, row: number, shiny = false) => `${texKey(clip, dexNo, shiny)}_${row}`;

export function createAnims(scene: Phaser.Scene, meta: SpriteMeta, shinyDex?: number): void {
  for (const [n, s] of Object.entries(meta.sheets)) {
    const dex = Number(n);
    if (shinyDex !== undefined && shinyDex !== dex) continue;
    for (const clip of ['idle', 'move', 'attack'] as Clip[]) {
      const key = texKey(clip, dex, shinyDex !== undefined);
      if (!scene.textures.exists(key)) continue;
      const cols = meta.clips[clip];
      const ms = clip === 'idle' ? s.idleMs : clip === 'move' ? s.moveMs : ATTACK_MS;
      for (let row = 0; row < meta.directions.length; row++) {
        const k = animKey(clip, dex, row, shinyDex !== undefined);
        if (scene.anims.exists(k)) continue;
        scene.anims.create({
          key: k,
          frames: scene.anims.generateFrameNumbers(key, { start: row * cols, end: row * cols + cols - 1 }),
          frameRate: (cols * 1000) / ms,
          repeat: clip === 'attack' ? 0 : -1,
        });
      }
    }
  }
}
