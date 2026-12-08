import Phaser from 'phaser';
import { BALANCE as B } from '../config/balance';
import { LAYOUT, RENDER_SCALE as S } from '../config/layout';
import type { Species, Unit } from '../core/types';
import { animKey, ATTACK_MS, dirRow, texKey, type Clip, type SpriteMeta } from './sprites';

export const toRX = (x: number) => x * S;
export const toRY = (y: number) => (y - LAYOUT.FIELD.y) * S;

const STATUS_ICON: Record<string, { ch: string; color: string }> = {
  paralyze: { ch: '⚡', color: '#f7d02c' },
  confuse: { ch: '✶', color: '#ffb2ff' },
  slow: { ch: '●', color: '#6fb6ff' },
  rooted: { ch: '≡', color: '#b0845a' },
};

export class UnitView {
  readonly c: Phaser.GameObjects.Container;
  private shadow: Phaser.GameObjects.Ellipse;
  private sprite: Phaser.GameObjects.Sprite;
  private ball: Phaser.GameObjects.Image;
  private ring: Phaser.GameObjects.Arc;
  private bars: Phaser.GameObjects.Graphics;
  private statusTxt: Phaser.GameObjects.Text;
  private useSheet: boolean;
  private clip: Clip = 'idle';
  private row = 0;
  private lastAct = 0;
  private attackUntil = 0;
  private flashUntil = 0;
  private scale: number;
  private height: number;

  constructor(
    private scene: Phaser.Scene,
    readonly uid: number,
    readonly side: Unit['side'],
    private sp: Species,
    meta: SpriteMeta | null,
    readonly shiny: boolean,
    readonly shinySheet: boolean,
  ) {
    this.scale = side === 'boss' ? 2 : 1;
    this.useSheet = !!meta?.sheets[String(sp.dexNo)] && scene.textures.exists(texKey('idle', sp.dexNo, shinySheet));
    const ox = meta ? meta.origin.x / meta.frameWidth : 0.5;
    const oy = meta ? meta.origin.y / meta.frameHeight : 0.65;
    this.shadow = scene.add.ellipse(0, 0, 20 * this.scale, 6 * this.scale, 0x000000, 0.28);
    this.sprite = this.useSheet
      ? scene.add.sprite(0, 0, texKey('idle', sp.dexNo, shinySheet)).setOrigin(ox, oy)
      : scene.add.sprite(0, 0, `${side === 'boss' ? 'boss' : 'sp'}_${sp.id}`).setOrigin(0.5, 0.9);
    this.sprite.setScale(this.scale);
    this.height = this.useSheet ? 34 * this.scale : 28 * this.scale;
    this.ball = scene.add.image(0, -6, 'ball_poke').setVisible(false);
    this.ring = scene.add.circle(0, -6, 10).setStrokeStyle(2, 0xffe089).setVisible(false);
    this.bars = scene.add.graphics();
    this.statusTxt = scene.add
      .text(0, -this.height - 12, '', { fontFamily: 'Galmuri9, system-ui', fontSize: '10px', resolution: 2 })
      .setOrigin(0.5, 1);
    this.c = scene.add.container(0, 0, [this.shadow, this.sprite, this.ball, this.ring, this.bars, this.statusTxt]);
    if (this.useSheet) this.play('idle', 0);
  }

  private play(clip: Clip, row: number): void {
    if (!this.useSheet) return;
    if (clip === this.clip && row === this.row && this.sprite.anims.isPlaying) return;
    this.clip = clip;
    this.row = row;
    const k = animKey(clip, this.sp.dexNo, row, this.shinySheet);
    if (this.scene.anims.exists(k)) this.sprite.play(k, true);
  }

  flash(now: number): void {
    this.flashUntil = now + 70;
  }

  get headY(): number {
    return this.c.y - this.height;
  }

  update(u: Unit, alpha: number, now: number, focused: boolean): void {
    // 쉬는 아군은 회복 센터 안에 있다(필드에서 숨김, 센터가 회복 중임을 보여 준다)
    const inside = this.side === 'ally' && u.state === 'rest';
    this.c.setVisible(!inside);
    if (inside) return;
    const x = toRX(u.prevX + (u.x - u.prevX) * alpha);
    const y = toRY(u.prevY + (u.y - u.prevY) * alpha);
    this.c.setPosition(Math.round(x), Math.round(y));
    this.c.setDepth(y + (this.side === 'boss' ? 0.5 : 0));
    const moving = Math.abs(u.x - u.prevX) + Math.abs(u.y - u.prevY) > 0.01;
    const row = dirRow(u.faceX ?? 0, u.faceY ?? 1);

    // 포획 연출
    if (u.state === 'capturing' && u.capture) {
      const e = u.capture.elapsedMs + alpha * B.TICK_MS;
      const shrink = Math.min(1, e / 200);
      this.sprite.setAlpha(1 - shrink).setScale(this.scale * (1 - shrink * 0.7));
      const texture = `ball_${u.capture.ball ?? 'poke'}`;
      if (this.ball.texture.key !== texture) this.ball.setTexture(texture);
      this.ball.setVisible(e > 120);
      const wob = e > 200 && e < 1400 ? Math.sin(((e - 200) / 1200) * Math.PI * 6) * 0.26 : 0;
      this.ball.setRotation(wob);
      const inWin = !u.shiny && e >= B.TAP_WINDOW_MS[0] && e <= B.TAP_WINDOW_MS[1] && !u.capture.tapBonus;
      this.ring.setVisible(inWin).setRadius(9 + Math.sin(now / 40) * 1.5);
      this.ring.setStrokeStyle(2, u.capture.tapBonus ? 0x6fb6ff : 0xffe089);
      this.shadow.setVisible(true);
      this.bars.clear();
      this.statusTxt.setText('');
      return;
    }
    this.ball.setVisible(false);
    this.ring.setVisible(false);
    this.sprite.setScale(this.scale);

    // 클립
    if ((u.actSeq ?? 0) !== this.lastAct) {
      this.lastAct = u.actSeq ?? 0;
      this.attackUntil = now + ATTACK_MS;
      this.play('attack', row);
    } else if (now >= this.attackUntil) {
      this.play(moving ? 'move' : 'idle', row);
    }
    if (!this.useSheet) {
      if (moving && u.x - u.prevX !== 0) this.sprite.setFlipX(u.x - u.prevX > 0);
      this.sprite.setScale(this.scale, this.scale * (moving && Math.floor(now / 200) % 2 ? 0.9 : 1));
    }

    let a = 1;
    if (u.state === 'fleeing') a = Math.max(0, (u.fadeMs ?? 0) / B.FLEE_FADE_MS);
    else if (u.state === 'retreat' || u.state === 'rest') a = 0.5;
    else if (u.burrowMs && u.burrowMs > 0) a = 0.15;
    this.sprite.setAlpha(a);
    this.shadow.setAlpha(a);
    if (now < this.flashUntil) this.sprite.setTintFill(0xffffff);
    else if (this.shiny && !this.shinySheet) this.sprite.setTint(0xffc6ed);
    else this.sprite.clearTint();

    // 막대·표식
    const g = this.bars;
    g.clear();
    if (this.side === 'ally') {
      g.fillStyle(0x6fb6ff).fillRect(-8, 2, 16, 2);
      if (u.state === 'rest') {
        this.statusTxt.setText(`Zz ${Math.ceil((u.restMs ?? 0) / 1000)}`).setColor('#ffffff');
        return;
      }
    }
    if (this.side === 'wild' && u.state !== 'fleeing') {
      const top = -this.height - 4;
      if (u.rarity === 'rare') {
        g.fillStyle(0xffe089).fillRect(-1, top - 8, 2, 6).fillRect(-3, top - 6, 6, 2);
      }
      if (u.hp < u.maxHp) {
        const r = u.hp / u.maxHp;
        g.fillStyle(0x000000).fillRect(-11, top, 22, 4);
        g.fillStyle(r > 0.5 ? 0x5fd16b : r > 0.2 ? 0xf2c14e : 0xe5544b).fillRect(-10, top + 1, Math.max(1, Math.round(20 * r)), 2);
      }
      if (focused) {
        const p = 1.5 * Math.sin(now / 120);
        const w = 14 + p;
        const yy = -this.height / 2 - 2;
        g.lineStyle(2, 0xf2c14e);
        // 모서리 괄호
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          const cx = sx * w;
          const cy = yy + sy * (this.height / 2 + 4);
          g.lineBetween(cx, cy, cx - sx * 5, cy);
          g.lineBetween(cx, cy, cx, cy - sy * 5);
        }
      }
    }
    const st = u.statuses[0];
    const icon = st ? STATUS_ICON[st.kind] : undefined;
    this.statusTxt.setY(-this.height - (this.side === 'wild' && u.hp < u.maxHp ? 10 : 4));
    if (icon) this.statusTxt.setText(icon.ch).setColor(icon.color);
    else this.statusTxt.setText('');
  }

  get speciesId(): string {
    return this.sp.id;
  }

  destroy(): void {
    this.c.destroy();
  }
}
