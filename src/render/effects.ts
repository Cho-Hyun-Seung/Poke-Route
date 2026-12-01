// 8.5 연출: 숫자 팝업, 입자, 보스 링, 환경 덮개, 배경
import Phaser from 'phaser';
import { LAYOUT, RENDER_SCALE as S } from '../config/layout';
import type { Environment } from '../core/environment';
import { isIndoors } from '../core/journey';
import type { JourneyLocation } from '../core/types';
import { toRX, toRY } from './unitView';

const FONT = 'Galmuri11, system-ui, sans-serif';

export function popText(scene: Phaser.Scene, x: number, y: number, text: string, color: string, size = 12): void {
  const t = scene.add
    .text(x, y, text, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      stroke: '#000000',
      strokeThickness: 3,
      resolution: Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1))),
    })
    .setOrigin(0.5, 1)
    .setDepth(10_000);
  scene.tweens.add({ targets: t, y: y - 16, alpha: { from: 1, to: 0 }, duration: 800, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
}

export function burst(scene: Phaser.Scene, x: number, y: number, color: number, n = 8, spread = 40): void {
  for (let i = 0; i < n; i++) {
    const p = scene.add.image(x, y, 'px').setTint(color).setDepth(9_999);
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    scene.tweens.add({
      targets: p,
      x: x + Math.cos(a) * spread * (0.6 + Math.random() * 0.4),
      y: y + Math.sin(a) * spread * 0.6 - 10,
      alpha: 0,
      duration: 600,
      ease: 'Quad.easeOut',
      onComplete: () => p.destroy(),
    });
  }
}

export function ringPulse(scene: Phaser.Scene, x: number, y: number, radius: number, color = 0xff7a64): void {
  const c = scene.add.circle(x, y, 4).setStrokeStyle(2, color).setDepth(9_998);
  scene.tweens.add({ targets: c, radius, alpha: 0, duration: 500, onComplete: () => c.destroy() });
}

const TERRAIN: Record<JourneyLocation['kind'], { base: number; detail: number; path: number }> = {
  route: { base: 0x779a59, detail: 0x6b8f50, path: 0xb6a470 },
  forest: { base: 0x547f53, detail: 0x49754c, path: 0x9b8c62 },
  cave: { base: 0x696575, detail: 0x5d5968, path: 0x877968 },
  town: { base: 0x93a977, detail: 0x869e6b, path: 0xd2bb8b },
  landmark: { base: 0x95929a, detail: 0x85838b, path: 0xb9ad9e },
  sea: { base: 0x4f8a9b, detail: 0x71a5ac, path: 0x997e60 },
};

function house(g: Phaser.GameObjects.Graphics, x: number, y: number, width: number): void {
  g.fillStyle(0x788c63).fillRect(x + 4, y + 8, width, 49);
  g.fillStyle(0x5a544a).fillRect(x + 4, y + 20, width - 8, 34);
  g.fillStyle(0xe2cfa2).fillRect(x + 7, y + 20, width - 14, 30);
  g.fillStyle(0x5c524b).fillRect(x, y + 12, width, 14).fillRect(x + 4, y + 4, width - 8, 10);
  g.fillStyle(0xa75b4f).fillRect(x + 4, y + 13, width - 8, 9).fillRect(x + 8, y + 6, width - 16, 9);
  g.fillStyle(0xc18169);
  for (let tx = x + 10; tx < x + width - 11; tx += 12) g.fillRect(tx, y + 10, 8, 2);
  g.fillStyle(0x78634e).fillRect(x + width / 2 - 7, y + 33, 14, 19);
  for (const wx of [x + 12, x + width - 26]) {
    g.fillStyle(0x605e55).fillRect(wx, y + 31, 14, 12);
    g.fillStyle(0x95bcc1).fillRect(wx + 2, y + 33, 10, 7);
    g.fillStyle(0xd8d2b1).fillRect(wx + 7, y + 33, 2, 7);
  }
}

function tree(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  g.fillStyle(0x5f5547).fillRect(x + 10, y + 10, 8, 22);
  g.fillStyle(0x355944).fillRect(x, y + 10, 28, 13).fillRect(x + 3, y + 5, 22, 20);
  g.fillStyle(0x537b4d).fillRect(x + 4, y + 6, 20, 15).fillRect(x + 8, y, 12, 10);
  g.fillStyle(0x70905b).fillRect(x + 8, y + 5, 9, 5);
}

/** 지역 종류에 맞는 필드 타일을 그린다. 야생 포켓몬이 서는 곳은 스폰 좌표와 일치한다. */
export function drawBackground(g: Phaser.GameObjects.Graphics, h: JourneyLocation): void {
  const W = LAYOUT.FIELD.w * S;
  const H = LAYOUT.FIELD.h * S;
  const c = TERRAIN[h.kind];
  g.clear().fillStyle(c.base).fillRect(0, 0, W, H);
  g.fillStyle(c.detail);
  for (let y = 0; y < H; y += 12) {
    for (let x = (y % 24 ? 8 : 0); x < W; x += h.kind === 'sea' ? 28 : 16) {
      if (h.kind === 'sea') g.fillRect(x, y, 10, 2).fillRect(x + 9, y - 2, 4, 2);
      else if (h.kind === 'landmark') g.fillRect(x, y, 14, 1);
      else g.fillRect(x, y, 2, 2);
    }
  }
  g.fillStyle(c.path).fillRect(0, toRY(LAYOUT.TRAINER.y) - 8, W, 24);
  if (h.kind === 'town') {
    g.fillRect(W / 2 - 14, 0, 28, H).fillRect(0, 100, W, 18);
    house(g, 26, 40, 80);
    house(g, W - 110, 40, 82);
    house(g, W - 138, 159, 98);
    for (const x of [4, 36, 68, 100]) tree(g, x, 207);
    return;
  }
  if (h.kind === 'sea') {
    g.fillStyle(0x705e50);
    for (let x = 0; x < W; x += 12) g.fillRect(x, toRY(LAYOUT.TRAINER.y) - 8, 2, 24);
    return;
  }
  if (h.kind === 'landmark') {
    g.fillStyle(0x625f70).fillRect(0, 0, W, 16).fillRect(0, 0, 12, H).fillRect(W - 12, 0, 12, H);
    g.fillStyle(0xbbb2a4).fillRect(W / 2 - 17, 16, 34, H - 30);
    for (const x of [26, W - 40]) for (const y of [40, 150, 267])
      g.fillStyle(0x747181).fillRect(x, y, 16, 28).fillStyle(0xc2bbc0).fillRect(x - 2, y, 20, 5);
    return;
  }
  if (h.kind === 'forest') {
    for (let y = -12; y < H - 28; y += 34) {
      tree(g, -12, y);
      tree(g, W - 14, y + 8);
    }
    for (let x = 6; x < W - 32; x += 28) tree(g, x, -8);
  }
  for (const r of LAYOUT.GRASS) {
    const x0 = toRX(r.x);
    const y0 = toRY(r.y);
    const w = r.w * S;
    const hh = r.h * S;
    if (h.kind === 'cave') {
      g.fillStyle(0x72665c, 0.7).fillRect(x0, y0, w, hh);
      for (let y = y0 + 4; y < y0 + hh - 6; y += 12)
        for (let x = x0 + 4 + (((y - y0) / 12) % 2 ? 6 : 0); x < x0 + w - 8; x += 14) {
          g.fillStyle(0x4f463f).fillRect(x, y + 4, 8, 4);
          g.fillStyle(0x8e8174).fillRect(x + 2, y, 6, 4);
        }
    } else {
      g.fillStyle(0x3d6b45, 0.85).fillRect(x0, y0, w, hh);
      for (let y = y0; y < y0 + hh; y += 8)
        for (let x = x0 + (((y - y0) / 8) % 2 ? 4 : 0); x < x0 + w - 4; x += 8) {
          g.fillStyle(0x2f5636).fillRect(x, y + 4, 2, 4).fillRect(x + 4, y + 4, 2, 4);
          g.fillStyle(0x5b9a5c).fillRect(x + 2, y + 2, 2, 6);
        }
    }
  }
}

const TIME_TINT: Record<Environment['time'], [number, number]> = {
  morning: [0xffb36b, 0.1],
  day: [0x000000, 0],
  evening: [0xff6a3a, 0.16],
  night: [0x0a1540, 0.42],
};

/** 매 프레임 그리는 환경 덮개 */
export function drawEnvOverlay(g: Phaser.GameObjects.Graphics, env: Environment, h: JourneyLocation, now: number): void {
  const W = LAYOUT.FIELD.w * S;
  const H = LAYOUT.FIELD.h * S;
  g.clear();
  if (isIndoors(h)) {
    // 암반 조명: 가장자리 어둡게
    g.fillStyle(0x000000, 0.18).fillRect(0, 0, W, 16).fillRect(0, H - 16, W, 16);
    g.fillStyle(0x000000, 0.12).fillRect(0, 0, 16, H).fillRect(W - 16, 0, 16, H);
    return;
  }
  const [tc, ta] = TIME_TINT[env.time];
  if (ta > 0) g.fillStyle(tc, ta).fillRect(0, 0, W, H);
  if (env.weather === 'cloudy') {
    g.fillStyle(0x000000, 0.13);
    for (let i = 0; i < 3; i++) {
      const cx = ((now / 40 + i * 150) % (W + 160)) - 80;
      g.fillEllipse(cx, 80 + i * 110, 140, 44);
    }
  } else if (env.weather === 'rain') {
    g.lineStyle(1, 0xc8dcff, 0.4);
    for (let i = 0; i < 60; i++) {
      const x = (i * 53 + now / 4) % W;
      const y = (i * 97 + now / 1.5) % H;
      g.lineBetween(x, y, x - 3, y + 8);
    }
  }
}
