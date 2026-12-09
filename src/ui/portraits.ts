// idle 시트 아래 방향 첫 프레임을 잘라 초상화 dataURL을 만든다(UI/UX 설계서 2.1).
import type { Species } from '../core/types';
import { TYPE_COLOR } from '../render/placeholderArt';
import { drawIdleFrame, sheetFrame, type SpriteMeta } from '../render/sprites';

const cache = new Map<string, string>();
const waiting = new Map<string, Array<(url: string) => void>>();
let meta: SpriteMeta | null = null;
const W = 48;
const H = 40;

export function setPortraitMeta(m: SpriteMeta | null): void {
  meta = m;
}
export function getSpriteMeta(): SpriteMeta | null {
  return meta;
}

function fallback(sp: Species, shiny: boolean): string {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = shiny ? '#ffc6ed' : `#${TYPE_COLOR[sp.types[0]].toString(16).padStart(6, '0')}`;
    g.beginPath();
    g.arc(W / 2, H / 2, 12, 0, Math.PI * 2);
    g.fill();
  }
  return c.toDataURL();
}

function build(sp: Species, shiny: boolean, done: (url: string) => void): void {
  const file = meta?.sheets[String(sp.dexNo)]?.[shiny ? 'shiny' : 'files']?.idle;
  if (!meta || !file) return done(fallback(sp, shiny));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g || !meta) return done(fallback(sp, shiny));
    g.imageSmoothingEnabled = false;
    const ox = meta.origin.x - W / 2;
    const oy = meta.origin.y - H + 2;
    g.translate(-ox, -oy);
    drawIdleFrame(g, img, sheetFrame(meta, sp.dexNo, 'idle'), 0);
    done(c.toDataURL());
  };
  img.onerror = () => done(fallback(sp, shiny));
  img.src = `/${file}`;
}

/** 초상화 <img>. 처음엔 비어 있다가 로드되면 채워진다. */
export function portrait(sp: Species, shiny = false): HTMLImageElement {
  const el = document.createElement('img');
  el.className = 'pt pix';
  el.alt = '';
  el.width = W;
  el.height = H;
  const key = `${sp.dexNo}:${shiny}`;
  const hit = cache.get(key);
  if (hit) {
    el.src = hit;
    return el;
  }
  const list = waiting.get(key);
  const set = (url: string) => {
    el.src = url;
  };
  if (list) list.push(set);
  else {
    waiting.set(key, [set]);
    build(sp, shiny, (url) => {
      cache.set(key, url);
      for (const f of waiting.get(key) ?? []) f(url);
      waiting.delete(key);
    });
  }
  return el;
}
