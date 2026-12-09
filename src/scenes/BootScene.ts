import Phaser from 'phaser';
import type { Controller } from '../app/controller';
import { makePlaceholderTextures } from '../render/placeholderArt';
import { SpriteSheets, type SpriteMeta } from '../render/sprites';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  preload(): void {
    const { world } = this.registry.get('controller') as Controller;
    const meta = this.registry.get('spriteMeta') as SpriteMeta | null;
    const sheets = new SpriteSheets(this, meta);
    for (const unit of world.units) {
      const dex = world.px.species.get(unit.speciesId)!.dexNo;
      const shiny = unit.side === 'ally' ? world.save.owned[unit.speciesId]?.shiny : unit.shiny;
      sheets.queue(dex, !!shiny && !!meta?.sheets[dex]?.shiny?.idle);
    }
    const bar = document.querySelector<HTMLElement>('#boot-progress i');
    this.load.on('progress', (v: number) => {
      if (bar) bar.style.width = `${Math.round(v * 100)}%`;
    });
  }

  create(): void {
    makePlaceholderTextures(this);
    this.scene.start('field');
  }
}
