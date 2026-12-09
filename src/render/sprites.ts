// 시트 메타(public/sprites/meta.json)와 애니메이션 키
import type Phaser from 'phaser';

export type Clip = 'idle' | 'move' | 'attack';
export interface SheetFrame { x: number; y: number; width: number; height: number }
export interface SpriteMeta {
  frameWidth: number;
  frameHeight: number;
  origin: { x: number; y: number };
  directions: string[];
  clips: Record<Clip, number>;
  sheets: Record<string, {
    idleMs: number;
    moveMs: number;
    files: Partial<Record<Clip, string>>;
    shiny?: Partial<Record<Clip, string>>;
    frames?: Partial<Record<Clip, SheetFrame>>;
  }>;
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

export function sheetFrame(meta: SpriteMeta, dex: number, clip: Clip): SheetFrame {
  return meta.sheets[dex]?.frames?.[clip] ?? { x: 0, y: 0, width: meta.frameWidth, height: meta.frameHeight };
}

/** Draw a cropped idle frame in its original coordinate system. */
export function drawIdleFrame(ctx: CanvasRenderingContext2D, image: HTMLImageElement, frame: SheetFrame, column: number): void {
  ctx.drawImage(image, column * frame.width, 0, frame.width, frame.height, frame.x, frame.y, frame.width, frame.height);
}

function registerClip(scene: Phaser.Scene, meta: SpriteMeta, dex: number, clip: Clip, shiny: boolean): void {
  const key = texKey(clip, dex, shiny);
  const texture = scene.textures.get(key);
  const crop = sheetFrame(meta, dex, clip);
  const cols = meta.clips[clip];
  const sheet = meta.sheets[dex]!;
  const ms = clip === 'idle' ? sheet.idleMs : clip === 'move' ? sheet.moveMs : ATTACK_MS;
  for (let row = 0; row < meta.directions.length; row++) {
    const start = row * cols;
    for (let i = start; i < start + cols; i++) {
      texture.get(i).setTrim(meta.frameWidth, meta.frameHeight, crop.x, crop.y, crop.width, crop.height);
    }
    scene.anims.create({
      key: animKey(clip, dex, row, shiny),
      frames: scene.anims.generateFrameNumbers(key, { start, end: start + cols - 1 }),
      frameRate: (cols * 1000) / ms,
      repeat: clip === 'attack' ? 0 : -1,
    });
  }
}

export class SpriteSheets {
  private retryAt = new Map<string, number>();

  constructor(private scene: Phaser.Scene, private meta: SpriteMeta | null) {}

  /** Queue a form once, including when several units appear during an active load. */
  queue(dex: number, shiny = false): boolean {
    const meta = this.meta;
    if (!meta) return false;
    const group = texKey('idle', dex, shiny);
    if ((this.retryAt.get(group) ?? -1) > this.scene.time.now) return false;
    this.retryAt.set(group, Infinity);
    const files = meta.sheets[dex]?.[shiny ? 'shiny' : 'files'];
    if (!files) return false;
    const missing = (Object.keys(files) as Clip[]).filter((clip) => !this.scene.textures.exists(texKey(clip, dex, shiny)));
    if (!missing.length) return false;
    for (const clip of missing) {
      const frame = sheetFrame(meta, dex, clip);
      this.scene.load.spritesheet(texKey(clip, dex, shiny), files[clip]!, { frameWidth: frame.width, frameHeight: frame.height });
    }
    this.scene.load.once('complete', () => {
      for (const clip of missing) {
        if (this.scene.textures.exists(texKey(clip, dex, shiny))) registerClip(this.scene, meta, dex, clip, shiny);
        else this.retryAt.set(group, this.scene.time.now + 30_000);
      }
    });
    return true;
  }
}
