import { EventEmitter } from 'node:events';
import type Phaser from 'phaser';
import { expect, it, vi } from 'vitest';
import { SpriteSheets, type SpriteMeta } from '../src/render/sprites';

it('중복 요청을 합치고 실패한 클립만 재시도하며 원래 프레임 기준점을 복원한다', () => {
  const meta: SpriteMeta = {
    frameWidth: 144, frameHeight: 120, origin: { x: 72, y: 78 }, directions: ['down'],
    clips: { idle: 2, move: 2, attack: 2 },
    sheets: { '1': {
      idleMs: 800, moveMs: 500, files: { idle: 'idle.png', move: 'move.png' },
      frames: { idle: { x: 42, y: 33, width: 50, height: 47 } },
    } },
  };
  const loaded = new Set<string>();
  const load = Object.assign(new EventEmitter(), { spritesheet: vi.fn() });
  const setTrim = vi.fn();
  const scene = {
    time: { now: 0 }, load,
    textures: { exists: (key: string) => loaded.has(key), get: () => ({ get: () => ({ setTrim }) }) },
    anims: { create: vi.fn(), generateFrameNumbers: vi.fn() },
  };
  const sheets = new SpriteSheets(scene as unknown as Phaser.Scene, meta);
  expect(sheets.queue(1)).toBe(true);
  expect(sheets.queue(1)).toBe(false);
  expect(load.spritesheet.mock.calls).toEqual([
    ['idle_1', 'idle.png', { frameWidth: 50, frameHeight: 47 }],
    ['move_1', 'move.png', { frameWidth: 144, frameHeight: 120 }],
  ]);

  loaded.add('idle_1');
  load.emit('complete');
  expect(setTrim).toHaveBeenCalledWith(144, 120, 42, 33, 50, 47);
  expect(sheets.queue(1)).toBe(false);
  scene.time.now = 30_000;
  expect(sheets.queue(1)).toBe(true);
  expect(load.spritesheet.mock.calls.slice(2)).toEqual([['move_1', 'move.png', { frameWidth: 144, frameHeight: 120 }]]);
  loaded.add('move_1');
  load.emit('complete');
  expect(scene.anims.create.mock.calls.map(([anim]) => anim.key)).toEqual(['idle_1_0', 'move_1_0']);
  expect(sheets.queue(1)).toBe(false);
});
