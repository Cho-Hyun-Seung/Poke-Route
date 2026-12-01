import Phaser from 'phaser';
import type { Pack } from '../core/types';
import { makePlaceholderTextures } from '../render/placeholderArt';
import { createAnims, texKey, type SpriteMeta } from '../render/sprites';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  preload(): void {
    const pack = this.registry.get('pack') as Pack;
    const meta = this.registry.get('spriteMeta') as SpriteMeta | null;
    // 시트를 못 불러와도 플레이스홀더로 진행
    this.load.on('loaderror', () => undefined);
    if (meta) {
      for (const sp of pack.species) {
        const s = meta.sheets[String(sp.dexNo)];
        if (!s) continue;
        for (const [clip, file] of Object.entries(s.files)) {
          this.load.spritesheet(texKey(clip as 'idle', sp.dexNo), file, {
            frameWidth: meta.frameWidth,
            frameHeight: meta.frameHeight,
          });
        }
      }
    }
    const bar = document.querySelector<HTMLElement>('#boot-progress i');
    this.load.on('progress', (v: number) => {
      if (bar) bar.style.width = `${Math.round(v * 100)}%`;
    });
  }

  create(): void {
    const pack = this.registry.get('pack') as Pack;
    const meta = this.registry.get('spriteMeta') as SpriteMeta | null;
    makePlaceholderTextures(this, pack);
    if (meta) createAnims(this, meta);
    this.scene.start('field');
  }
}
