import { casterArea } from '../core/combat';
import Phaser from 'phaser';
import { LAYOUT, RENDER_SCALE as S } from '../config/layout';
import type { Controller } from '../app/controller';
import { environmentAt } from '../core/environment';
import { currentLocation } from '../core/journey';
import type { GameEvent, Species } from '../core/types';
import { burst, drawBackground, drawEnvOverlay, popText, ringPulse } from '../render/effects';
import { CENTER } from '../render/placeholderArt';
import { animKey, createAnims, texKey, type Clip, type SpriteMeta } from '../render/sprites';
import { toRX, toRY, UnitView } from '../render/unitView';

export class FieldScene extends Phaser.Scene {
  private ctl!: Controller;
  private meta: SpriteMeta | null = null;
  private shinyLoads = new Set<number>();
  private views = new Map<number, UnitView>();
  private bg!: Phaser.GameObjects.Graphics;
  private overlay!: Phaser.GameObjects.Graphics;
  private bgKey = '';
  private species = new Map<string, Species>();
  private alpha = 0;
  private centerFx!: Phaser.GameObjects.Graphics;
  private centerLabel!: Phaser.GameObjects.Text;
  private nextHeartAt = 0;

  constructor() {
    super('field');
  }

  create(): void {
    this.ctl = this.registry.get('controller') as Controller;
    this.meta = this.registry.get('spriteMeta') as SpriteMeta | null;
    this.species = new Map(this.ctl.pack.species.map((s) => [s.id, s]));
    this.bg = this.add.graphics().setDepth(-10);
    // 회복 센터: 문 아래가 지친 아군이 돌아오는 지점(LAYOUT.TRAINER)
    const doorX = toRX(LAYOUT.TRAINER.x);
    const doorY = toRY(LAYOUT.TRAINER.y);
    this.add
      .image(doorX, doorY, 'center')
      .setOrigin(CENTER.doorX / CENTER.w, CENTER.doorY / CENTER.h)
      .setDepth(doorY);
    this.add.ellipse(doorX, doorY + 1, CENTER.w + 6, 8, 0x000000, 0.22).setDepth(-5);
    this.centerFx = this.add.graphics().setDepth(doorY + 0.1);
    this.centerLabel = this.add
      .text(Math.max(2, doorX - CENTER.doorX), doorY - CENTER.doorY - 4, '', {
        fontFamily: 'Galmuri9, system-ui',
        fontSize: '10px',
        color: '#ffffff',
        backgroundColor: '#000000aa',
        padding: { x: 4, y: 1 },
        resolution: 2,
      })
      .setOrigin(0, 1)
      .setDepth(10_001)
      .setVisible(false);
    this.overlay = this.add.graphics().setDepth(20_000);
    const off = this.ctl.on((ev) => this.onEvents(ev));
    const off2 = this.ctl.onWorldReplaced(() => this.resetViews());
    this.events.once('shutdown', () => {
      off();
      off2();
    });
    this.input.on('pointerdown', async (p: Phaser.Input.Pointer) => {
      const r = await this.ctl.tap(p.x / S, p.y / S + LAYOUT.FIELD.y);
      this.game.events.emit('fieldTap', r);
    });
    this.input.mouse?.disableContextMenu();
    // 진화 연출이 끝나면 필드의 그 아군에게 빛 효과(ui/evolution.ts가 보낸다)
    const onEvolved = (ev: Event) => {
      const uid = (ev as CustomEvent<{ uid: number | null }>).detail.uid;
      const v = uid !== null ? this.views.get(uid) : undefined;
      if (!v) return;
      ringPulse(this, v.c.x, v.c.y - 14, 36, 0xffe089);
      burst(this, v.c.x, v.c.y - 14, 0xffffff, 14, 46);
      burst(this, v.c.x, v.c.y - 14, 0xffe089, 10, 30);
      popText(this, v.c.x, v.headY, '진화!', '#ffe089', 12);
    };
    window.addEventListener('wr:evolved', onEvolved);
    this.events.once('shutdown', () => window.removeEventListener('wr:evolved', onEvolved));
    // 오프라인 복귀: 아군 머리 위 Zz
    const zz = () => {
      for (const v of this.views.values()) if (v.side === 'ally') popText(this, v.c.x, v.headY, 'Zz', '#ffffff', 12);
    };
    this.game.events.on('zz', zz);
    this.events.once('shutdown', () => this.game.events.off('zz', zz));
    this.game.events.emit('fieldReady');
  }

  private prepareShiny(dex: number): void {
    const meta = this.meta;
    const files = meta?.sheets[dex]?.shiny;
    if (!meta || !files || this.shinyLoads.has(dex)) return;
    this.shinyLoads.add(dex);
    for (const [clip, file] of Object.entries(files)) {
      this.load.spritesheet(texKey(clip as Clip, dex, true), file, { frameWidth: meta.frameWidth, frameHeight: meta.frameHeight });
    }
    this.load.once('complete', () => createAnims(this, meta, dex));
    this.load.start();
  }

  private resetViews(): void {
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.bgKey = '';
  }

  update(_t: number, delta: number): void {
    this.alpha = this.ctl.step(delta);
    const w = this.ctl.world;
    const now = this.time.now;
    const h = currentLocation(w);
    const key = `${h.id}`;
    if (key !== this.bgKey) {
      this.bgKey = key;
      drawBackground(this.bg, h);
    }
    drawEnvOverlay(this.overlay, environmentAt(w.save.worldStartedAt, w.now), h, now);

    this.drawCenter(now);

    const seen = new Set<number>();
    for (const u of w.units) {
      seen.add(u.uid);
      let v = this.views.get(u.uid);
      const sp = this.species.get(u.speciesId)!;
      const shiny = !!(u.side === 'ally' ? w.save.owned[u.speciesId]?.shiny : u.shiny);
      if (shiny) this.prepareShiny(sp.dexNo);
      const shinySheet = shiny && this.anims.exists(animKey('idle', sp.dexNo, 0, true));
      if (v && (v.speciesId !== u.speciesId || v.shiny !== shiny || v.shinySheet !== shinySheet)) {
        // 진화: 새 종의 시트로 다시 만든다
        v.destroy();
        this.views.delete(u.uid);
        v = undefined;
      }
      if (!v) {
        v = new UnitView(this, u.uid, u.side, sp, this.meta, shiny, shinySheet);
        this.views.set(u.uid, v);
      }
      v.update(u, this.alpha, now, w.focus?.wildId === u.uid);
    }
    for (const [uid, v] of this.views) {
      if (!seen.has(uid)) {
        v.destroy();
        this.views.delete(uid);
      }
    }
  }

  /** 회복 중이면 창문·문 불빛과 하트 입자, 지붕 위 남은 시간 */
  private drawCenter(now: number): void {
    const resting = this.ctl.world.units.filter((u) => u.side === 'ally' && u.state === 'rest');
    const g = this.centerFx;
    g.clear();
    if (resting.length === 0) {
      this.centerLabel.setVisible(false);
      return;
    }
    const left = toRX(LAYOUT.TRAINER.x) - CENTER.doorX;
    const top = toRY(LAYOUT.TRAINER.y) - CENTER.doorY;
    const pulse = 0.25 + 0.2 * Math.sin(now / 180);
    g.fillStyle(0xffe7a0, pulse);
    g.fillRect(left + 9, top + 36, 9, 8).fillRect(left + 46, top + 36, 9, 8).fillRect(left + 23, top + 38, 18, 19);
    g.lineStyle(1, 0xffffff, 0.5 + 0.5 * Math.sin(now / 120));
    g.strokeCircle(left + 32, top + 27, 8);
    const soon = Math.min(...resting.map((u) => u.restMs ?? 0));
    this.centerLabel
      .setText(`♥ 회복 중 ${resting.length}마리 · ${Math.ceil(soon / 1000)}초`)
      .setVisible(true);
    if (now >= this.nextHeartAt) {
      this.nextHeartAt = now + 650;
      const hx = left + 12 + Math.random() * 40;
      const t = this.add.text(hx, top + 6, '♥', { fontFamily: 'system-ui', fontSize: '9px', color: '#ff8fa3', resolution: 2 }).setOrigin(0.5).setDepth(10_000);
      this.tweens.add({ targets: t, y: top - 12, alpha: 0, duration: 1100, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
    }
  }

  private onEvents(events: GameEvent[]): void {
    if (this.ctl.catchingUp) return;
    const now = this.time.now;
    for (const e of events) {
      switch (e.t) {
        case 'hit': {
          const v = this.views.get(e.dst);
          if (!v) break;
          v.flash(now);
          const col = e.mult >= 2 ? '#ffe089' : e.mult <= 0.5 ? '#9a9890' : '#ffffff';
          popText(this, v.c.x, v.headY, e.dmg.toLocaleString(), col, e.dst === this.ctl.world.boss?.uid ? 14 : 12);
          break;
        }
        case 'cast': {
          const caster = this.views.get(e.src);
          if (!caster) break;
          const boss = caster.side === 'boss';
          const move = this.ctl.world.px.moves.get(e.moveId);
          if (!move) break;
          if (casterArea(move) && move.radius) ringPulse(this, caster.c.x, caster.c.y, move.radius * S, 0xcf99ed);
          else if (boss) ringPulse(this, caster.c.x, caster.c.y - 10, 40 * S);
          if (boss || e.moveId !== this.species.get(caster.speciesId)?.moves[0]) {
            const color = move.kind === 'buff' ? '#cbeaa0' : casterArea(move) ? '#edc3ff' : boss ? '#ffb2a8' : '#a9d4ff';
            popText(this, caster.c.x, caster.headY - 10, move.name, color);
          }
          break;
        }
        case 'modifier': {
          const v = this.views.get(e.dst);
          const move = this.ctl.world.px.moves.get(e.moveId);
          if (v && move?.kind === 'buff') {
            ringPulse(this, v.c.x, v.c.y - 6, 15, 0xc1e996);
            burst(this, v.c.x, v.c.y - 10, 0xc1e996, 4, 14);
          } else if (v) burst(this, v.c.x, v.c.y - 10, 0xcf99ed, 4, 12);
          break;
        }
        case 'miss': {
          const v = this.views.get(e.dst);
          if (v) popText(this, v.c.x, v.headY, '빗나감', '#b9b6aa', 10);
          break;
        }
        case 'noEffect': {
          const v = this.views.get(e.dst);
          if (v) popText(this, v.c.x, v.headY, '효과 없음', '#9a9890', 10);
          break;
        }
        case 'heal': {
          const v = this.views.get(e.dst);
          if (v && e.amount > 0) {
            popText(this, v.c.x, v.headY, `+${e.amount}`, '#5fd16b', 11);
            burst(this, v.c.x, v.c.y - 12, 0x5fd16b, 5, 18);
          }
          break;
        }
        case 'captureStart': {
          const v = this.views.get(e.uid);
          if (v) popText(this, v.c.x, v.c.y - 24, `포획 ${Math.round(e.p * 100)}%`, '#a9d4ff', 11);
          break;
        }
        case 'captureEnd': {
          const v = this.views.get(e.uid);
          const x = v?.c.x ?? 0;
          const y = v?.c.y ?? 0;
          if (e.success) {
            if (e.xp) popText(this, x, y - 34, `재포획 경험치 +${e.xp}`, '#a9d4ff', 11);
            burst(this, x, y - 6, 0xffe089, 10, 40);
            popText(this, x, y - 18, `+${e.coins.toLocaleString()}`, '#ffd75e', 12);
          } else {
            burst(this, x, y - 6, 0xffffff, 6, 20);
            popText(this, x, y - 18, `도망 +${e.coins.toLocaleString()}`, '#b9b6aa', 10);
          }
          break;
        }
        case 'spawn': {
          if (!e.shinySpecies) break;
          const unit = this.ctl.world.units.find((u) => u.uid === e.uid);
          if (unit) burst(this, toRX(unit.x), toRY(unit.y) - 12, 0xffffff, 12, 30);
          break;
        }
        case 'returned': {
          const x = toRX(LAYOUT.TRAINER.x);
          const y = toRY(LAYOUT.TRAINER.y);
          burst(this, x, y - 10, 0x5fd16b, 8, 24);
          popText(this, x, y - CENTER.doorY - 18, '회복 완료!', '#5fd16b', 11);
          break;
        }
        case 'exhausted': {
          const v = this.views.get(e.uid);
          if (v) popText(this, v.c.x, v.headY, '센터로!', '#ff8fa3', 10);
          break;
        }
        case 'bossStart':
          this.cameras.main.flash(250, 255, 120, 100);
          break;
        case 'bossEnd':
          if (e.caught) this.cameras.main.flash(400, 255, 230, 150);
          break;
        case 'habitatChange':
          this.bgKey = '';
          this.cameras.main.fadeIn(300);
          break;
        default:
          break;
      }
    }
  }
}
