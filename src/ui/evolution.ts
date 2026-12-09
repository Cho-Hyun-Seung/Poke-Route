// 진화: 확인 모달 → 코어 명령 → 연출(실루엣 교차 점멸 · 빛줄기 · 섬광 · 등장).
import type { Controller } from '../app/controller';
import { knownSpeciesIds } from '../core/discovery';
import { canEvolve } from '../core/evolution';
import { formRoot } from '../core/families';
import { allyMaxHp, allyOffense, attackIntervalMs, researchStatMultiplier } from '../core/formulas';
import type { SaveData, Species } from '../core/types';
import { drawIdleFrame, sheetFrame, type SheetFrame } from '../render/sprites';
import { $, fmt, h } from './dom';
import { REASON } from './labels';
import { showModal } from './modal';
import { getSpriteMeta, portrait } from './portraits';
import { toast } from './toast';
import { typeIcons } from './typeIcons';

/** 받침 여부로 조사 고르기 */
function josa(word: string, withFinal: string, without: string): string {
  const last = word[word.length - 1] ?? '';
  // 숫자로 끝나면 읽는 소리로: 영·일·삼·육·칠·팔은 받침, 일·칠·팔은 ㄹ
  if (/[0-9]/.test(last)) {
    const fin = '0136'.includes(last) ? 1 : '178'.includes(last) ? 8 : 0;
    if (withFinal === '으로') return fin === 0 || fin === 8 ? '로' : '으로';
    return fin === 0 ? without : withFinal;
  }
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return without;
  const fin = (c - 0xac00) % 28;
  if (withFinal === '으로') return fin === 0 || fin === 8 ? '로' : '으로';
  return fin === 0 ? without : withFinal;
}
const eun = (w: string) => w + josa(w, '은', '는');
const ro = (w: string) => w + josa(w, '으로', '로');
const ga = (w: string) => w + josa(w, '이', '가');

interface StatRow {
  label: string;
  a: number;
  b: number;
  fmt?: (n: number) => string;
  lowerBetter?: boolean;
}
function statRows(save: SaveData, level: number, a: Species, b: Species): StatRow[] {
  const before = researchStatMultiplier(save, a);
  const after = researchStatMultiplier(save, b);
  return [
    { label: 'HP', a: allyMaxHp(level, a, before), b: allyMaxHp(level, b, after) },
    { label: '공격', a: allyOffense(level, a.base.atk) * before, b: allyOffense(level, b.base.atk) * after, fmt: (n) => n.toFixed(1) },
    { label: '특공', a: allyOffense(level, a.base.spAtk) * before, b: allyOffense(level, b.base.spAtk) * after, fmt: (n) => n.toFixed(1) },
    { label: '방어', a: a.base.def * before, b: b.base.def * after },
    { label: '공격 간격', a: attackIntervalMs(a, before), b: attackIntervalMs(b, after), fmt: (n) => `${(n / 1000).toFixed(2)}초`, lowerBetter: true },
  ];
}
function statTable(rows: StatRow[]): HTMLElement {
  const t = h('div', { class: 'evo-stats' });
  for (const r of rows) {
    const f = r.fmt ?? ((n: number) => fmt(n));
    const up = r.lowerBetter ? r.b < r.a : r.b > r.a;
    const down = r.lowerBetter ? r.b > r.a : r.b < r.a;
    t.append(
      h('span', {}, r.label),
      h('span', {}, f(r.a)),
      h('span', { class: 'arrow' }, '→'),
      h('b', { class: up ? 'up' : down ? 'down' : '' }, `${f(r.b)}${up ? ' ▲' : down ? ' ▼' : ''}`),
    );
  }
  return t;
}

/** 진화 버튼을 눌렀을 때의 전체 흐름 */
export function startEvolution(ctl: Controller, speciesId: string, itemId?: string): void {
  const w = ctl.world;
  const c = canEvolve(w.px, w.save, speciesId, ctl.isBoss, itemId, !!w.gym);
  if (!c.ok) {
    toast(REASON[c.reason] ?? '아직 진화할 수 없어요', 'err');
    return;
  }
  const o = w.save.owned[speciesId];
  if (!o) return;
  const { from, to } = c;
  const merged = !!w.save.owned[to.id];
  const stone = itemId ? w.px.items.get(itemId) : undefined;
  const known = !!stone || knownSpeciesIds(w.save).has(to.id);
  const rows = statRows(w.save, o.level, from, to);
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('h2', {}, `${ga(from.name)} 진화하려고 해요`),
        h('p', { class: 'sub' }, stone
          ? `${stone.name} 1개를 사용해 ${ro(to.name)} 진화해요. 현재 레벨과 경험치를 이어받아요.`
          : '현재 레벨과 경험치를 이어받아요.'),
        h(
          'div',
          { class: 'evo-pair' },
          h('div', {}, portrait(from, o.shiny), h('b', {}, from.name), typeIcons(from.types)),
          h('div', { class: 'evo-arrow' }, '➜'),
          h('div', {}, known ? portrait(to, o.shiny) : h('i', { class: 'dex-unknown-mark', 'aria-hidden': 'true' }), h('b', {}, known ? to.name : '???'), known ? typeIcons(to.types) : h('span', {}, '미발견')),
        ),
        known ? statTable(rows) : null,
        merged ? h('div', { class: 'callout info' }, `이미 보유한 ${ro(to.name)} 합쳐져요. 높은 쪽 레벨에서 양쪽의 남은 경험치와 포획 한 번분을 더해요.`) : null,
        h(
          'button',
          {
            class: 'cta',
            onclick: async () => {
              close();
              if (w !== ctl.world) return;
              const wasNew = !w.save.dex.includes(to.id);
              const r = await ctl.execute({ type: 'evolve', speciesId, itemId });
              if (!r.ok) {
                toast(REASON[r.reason] ?? '진화하지 못했어요', 'err');
                return;
              }
              const uid = findUid(ctl, to.id);
              playEvolution(from, to, rows, wasNew, () => {
                window.dispatchEvent(new CustomEvent('wr:evolved', { detail: { uid } }));
              }, o.shiny);
            },
          },
          '진화시키기',
        ),
        h('button', { class: 'ghost', onclick: close }, '나중에'),
      ),
    { label: '진화' },
  );
}

function findUid(ctl: Controller, speciesId: string): number | null {
  return ctl.world.units.find((u) => u.side === 'ally' && u.speciesId === speciesId)?.uid ?? null;
}

// ---------- 연출 ----------
const T_INTRO = 900;
const T_MORPH = 3200; // 끝나는 시각
const T_FLASH = 3500;
const T_REVEAL = 3700;
const FRAME_SCALE = 2;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}

interface Sheet {
  img: HTMLImageElement | null;
  frame: SheetFrame;
  cols: number;
  ms: number;
}

async function sheetFor(sp: Species, shiny: boolean): Promise<Sheet> {
  const meta = getSpriteMeta();
  const s = meta?.sheets[String(sp.dexNo)];
  const file = s?.[shiny ? 'shiny' : 'files']?.idle;
  return {
    img: file ? await loadImage(`/${file}`) : null,
    frame: meta ? sheetFrame(meta, sp.dexNo, 'idle') : { x: 0, y: 0, width: 144, height: 120 },
    cols: meta?.clips.idle ?? 8, ms: s?.idleMs ?? 1250,
  };
}

export async function playEvolution(
  from: Species,
  to: Species,
  rows: StatRow[],
  isNew: boolean,
  done: () => void,
  shiny = false,
): Promise<void> {
  const meta = getSpriteMeta();
  const FW = meta?.frameWidth ?? 144;
  const FH = meta?.frameHeight ?? 120;
  const [A, Bs] = await Promise.all([sheetFor(from, shiny), sheetFor(to, shiny)]);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const W = FW * FRAME_SCALE;
  const H = FH * FRAME_SCALE;
  const cv = h('canvas', { class: 'evo-canvas', width: W, height: H, 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const fx = h('canvas', { class: 'evo-fx', width: 360, height: 360, 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const line = h('p', { class: 'evo-line', 'aria-live': 'polite' }, `…어라? ${from.name}의 모습이…!`);
  const flash = h('div', { class: 'evo-flash' });
  const skip = h('button', { class: 'evo-skip' }, '건너뛰기');
  const result = h('div', { class: 'evo-result', hidden: true });
  const stage = h('div', { class: 'evo-stage' }, fx, cv);
  const root = h('div', { class: 'evo-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': '진화' }, stage, line, result, skip, flash);
  $('app').append(root);
  skip.focus();

  const g = cv.getContext('2d');
  const f = fx.getContext('2d');
  if (!g || !f) {
    root.remove();
    done();
    return;
  }
  g.imageSmoothingEnabled = false;
  // 실루엣용 보조 캔버스
  const tmp = document.createElement('canvas');
  tmp.width = FW;
  tmp.height = FH;
  const tg = tmp.getContext('2d');

  const frameOf = (s: Sheet, t: number) => Math.floor((t % s.ms) / (s.ms / s.cols));
  const drawSheet = (s: Sheet, t: number, mode: 'color' | 'white', scale = 1, alpha = 1) => {
    g.save();
    g.globalAlpha = alpha;
    g.translate(W / 2, H * 0.62);
    g.scale(scale, scale);
    g.translate(-W / 2, -H * 0.62);
    if (!s.img) {
      g.fillStyle = mode === 'white' ? '#fff' : '#a8a77a';
      g.beginPath();
      g.arc(W / 2, H * 0.5, 28, 0, Math.PI * 2);
      g.fill();
      g.restore();
      return;
    }
    const fr = frameOf(s, t);
    if (mode === 'color') {
      g.scale(FRAME_SCALE, FRAME_SCALE);
      drawIdleFrame(g, s.img, s.frame, fr);
    } else if (tg) {
      tg.clearRect(0, 0, FW, FH);
      tg.globalCompositeOperation = 'source-over';
      drawIdleFrame(tg, s.img, s.frame, fr);
      tg.globalCompositeOperation = 'source-in';
      tg.fillStyle = '#fffbe8';
      tg.fillRect(0, 0, FW, FH);
      g.shadowColor = 'rgba(255,236,170,0.9)';
      g.shadowBlur = 18;
      g.drawImage(tmp, 0, 0, FW, FH, 0, 0, W, H);
    }
    g.restore();
  };

  // 입자: 모일 때는 바깥에서 안으로, 등장 때는 안에서 밖으로
  type P = { a: number; r: number; v: number; s: number; out: boolean };
  const parts: P[] = [];
  const spawn = (n: number, out: boolean) => {
    for (let i = 0; i < n; i++)
      parts.push({ a: Math.random() * Math.PI * 2, r: out ? 10 : 150 + Math.random() * 40, v: 40 + Math.random() * 120, s: 2 + Math.floor(Math.random() * 2) * 2, out });
  };

  let start = performance.now();
  let last = start;
  let skipped = false;
  let revealed = false;
  let raf = 0;
  skip.onclick = () => {
    skipped = true;
    start = performance.now() - T_FLASH;
  };

  const finish = () => {
    cancelAnimationFrame(raf);
    root.classList.add('out');
    setTimeout(() => {
      root.remove();
      done();
    }, 250);
  };

  const reveal = () => {
    revealed = true;
    skip.hidden = true;
    line.textContent = `축하해요! ${eun(from.name)} ${ro(to.name)} 진화했어요!`;
    result.hidden = false;
    result.replaceChildren(
      ...(isNew ? [h('div', { class: 'evo-new' }, `NEW · 도감에 ${to.name} 등록`)] : []),
      h('div', { class: 'evo-types' }, typeIcons(from.types), ' → ', typeIcons(to.types)),
      statTable(rows),
      h('button', { class: 'cta', onclick: finish }, '확인'),
    );
    (result.querySelector('.cta') as HTMLElement | null)?.focus();
    spawn(36, true);
  };
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      if (revealed) finish();
      else skip.click();
    }
  });

  if (!reduced) spawn(24, false);

  const loop = (now: number) => {
    const t = now - start;
    const dt = Math.min(50, now - last) / 1000;
    last = now;
    g.clearRect(0, 0, W, H);
    f.clearRect(0, 0, 360, 360);
    const cx = 180;
    const cy = 180;

    // 빛줄기
    if (!reduced && t > T_INTRO * 0.6) {
      const k = t < T_MORPH ? (t - T_INTRO * 0.6) / (T_MORPH - T_INTRO * 0.6) : t < T_REVEAL ? 1 : Math.max(0.25, 1 - (t - T_REVEAL) / 1500);
      f.save();
      f.translate(cx, cy);
      f.rotate(now / (t < T_MORPH ? 900 - k * 600 : 2400));
      for (let i = 0; i < 12; i++) {
        f.rotate((Math.PI * 2) / 12);
        const grd = f.createLinearGradient(0, 0, 180, 0);
        grd.addColorStop(0, `rgba(255,236,170,${0.32 * k})`);
        grd.addColorStop(1, 'rgba(255,236,170,0)');
        f.fillStyle = grd;
        f.beginPath();
        f.moveTo(0, 0);
        f.lineTo(180, -12 - 10 * k);
        f.lineTo(180, 12 + 10 * k);
        f.closePath();
        f.fill();
      }
      f.restore();
    }
    // 입자
    for (const p of parts) {
      p.r += (p.out ? 1 : -1) * p.v * dt;
      p.a += dt * 0.6;
      if (!p.out && p.r < 8) {
        p.r = 150 + Math.random() * 40;
        if (t > T_MORPH) p.r = -1;
      }
      if (p.r < 0 || p.r > 200) continue;
      f.fillStyle = p.out ? '#ffe089' : '#fffbe8';
      f.globalAlpha = p.out ? Math.max(0, 1 - p.r / 200) : Math.min(1, p.r / 60);
      f.fillRect(Math.round(cx + Math.cos(p.a) * p.r), Math.round(cy + Math.sin(p.a) * p.r), p.s, p.s);
    }
    f.globalAlpha = 1;

    // 몬스터
    if (t < T_INTRO) {
      drawSheet(A, t, 'color');
      if (t > T_INTRO * 0.5) drawSheet(A, t, 'white', 1, (t - T_INTRO * 0.5) / (T_INTRO * 0.5));
    } else if (t < T_MORPH) {
      if (reduced) {
        const k = (t - T_INTRO) / (T_MORPH - T_INTRO);
        drawSheet(A, t, 'color', 1, 1 - k);
        drawSheet(Bs, t, 'color', 1, k);
      } else {
        // 교차 점멸: 주기가 점점 짧아진다(520ms → 70ms)
        const k = (t - T_INTRO) / (T_MORPH - T_INTRO);
        const period = 520 - 450 * k * k;
        const phase = Math.floor((t - T_INTRO) / period) % 2;
        const pulse = 1 + 0.06 * Math.sin((t - T_INTRO) / 60);
        drawSheet(phase === 0 ? A : Bs, t, 'white', pulse);
      }
    } else if (t < T_REVEAL) {
      drawSheet(Bs, t, 'white', 1.1);
    } else {
      const k = Math.min(1, (t - T_REVEAL) / 400);
      const bounce = 1 + 0.25 * (1 - k) * Math.cos(k * Math.PI * 1.5);
      drawSheet(Bs, t, 'color', bounce);
      if (k < 1) drawSheet(Bs, t, 'white', bounce, 1 - k);
    }

    // 섬광
    const fl =
      reduced ? 0 : t >= T_MORPH && t < T_FLASH ? (t - T_MORPH) / (T_FLASH - T_MORPH) : t >= T_FLASH && t < T_REVEAL + 300 ? 1 - (t - T_FLASH) / (T_REVEAL + 300 - T_FLASH) : 0;
    flash.style.opacity = String(Math.max(0, Math.min(1, fl)));
    if (!revealed && t >= T_REVEAL) reveal();
    if (skipped && !revealed && t >= T_REVEAL) reveal();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

// ---------- 진화 가능 알림 ----------
const notified = new Set<string>();
/** 새로 진화할 수 있게 된 보유 종을 한 번씩 알린다. 진화 가능한 종 목록을 돌려준다. */
export function evolvable(ctl: Controller, notify = true): string[] {
  const w = ctl.world;
  const out: string[] = [];
  for (const id of Object.keys(w.save.owned)) {
    const sp = w.px.species.get(id);
    const ready = sp && (canEvolve(w.px, w.save, id, ctl.isBoss, undefined, !!w.gym).ok
      || (formRoot(w.px, id) ?? sp).stoneEvolutions?.some(({ itemId }) => canEvolve(w.px, w.save, id, ctl.isBoss, itemId, !!w.gym).ok));
    if (!ready) {
      notified.delete(id);
      continue;
    }
    out.push(id);
    if (notify && !notified.has(id)) {
      notified.add(id);
      toast(`${ga(sp.name)} 진화할 수 있어요! 상세 보기에서 진화시킬 수 있어요`);
    }
  }
  return out;
}
