import type { TitlePeriod } from './titleTime';

// Coordinates follow the landscape painting, including when the viewport crops its edges.
const TAU = Math.PI * 2;

/** Walk to one end, pause, then return. Progress eases at each end of the trail. */
function patrol(time: number, travel: number, rest: number) {
  const half = travel + rest;
  const left = time % (2 * half) >= half;
  const phase = time % half;
  const p = Math.min(phase / travel, 1);
  const eased = p * p * (3 - 2 * p);
  return { pos: left ? 1 - eased : eased, left, moving: phase < travel };
}

interface Pose {
  move?: boolean;
  left?: boolean;
  tilt?: number;
  opacity?: number;
  floor?: number;
}

export function animateTitleWildlife(canvas: HTMLCanvasElement, cast: TitlePeriod['cast']): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const brush = ctx;
  const sheets = new Map<number, HTMLImageElement>();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let elapsed = 0;
  let started = 0;
  let request: number | undefined;
  let lastFrame = -1;
  brush.imageSmoothingEnabled = false;

  function sprite(dex: number, x: number, y: number, scale: number, frame: number, pose: Pose = {}) {
    const image = sheets.get(dex);
    if (!image?.naturalWidth) return;
    const tile = image.height / 2;
    const col = Math.floor(frame) % (image.width / tile);
    brush.save();
    if (pose.floor !== undefined) {
      brush.beginPath();
      brush.rect(0, 0, canvas.width, pose.floor);
      brush.clip();
    }
    brush.globalAlpha = pose.opacity ?? 1;
    brush.translate(Math.round(x), Math.round(y));
    brush.scale(pose.left ? -scale : scale, scale);
    if (pose.tilt) brush.rotate(pose.tilt);
    brush.drawImage(image, col * tile, pose.move ? tile : 0, tile, tile, -tile / 2, -65, tile, tile);
    brush.restore();
  }

  function oval(x: number, y: number, width: number, height: number, color = 'rgba(48, 54, 27, .24)') {
    brush.fillStyle = color;
    brush.beginPath();
    brush.ellipse(Math.round(x), Math.round(y), width, height, 0, 0, TAU);
    brush.fill();
  }

  function draw(t: number) {
    brush.clearRect(0, 0, canvas.width, canvas.height);

    // A distant flock banks above the ridge. Each bird beats its wings, then glides.
    const flockX = ((t * 14 + 615) % 1130) - 70;
    for (const [i, offset] of [0, 22, 43].entries()) {
      const beat = (t + i * .31) % 2.4;
      const y = 181 - i * 5 + Math.sin(t * .65 + i) * 3;
      sprite(cast.flock, flockX - offset, y, .32 - i * .045, beat < .9 ? beat * 18 : 5, { move: true, opacity: .74 - i * .08 });
    }

    // Only the head and shoulders break the water. A pair of wakes trails the swimmer.
    const swim = patrol(t + 2, 8, 1.9);
    const duckX = 205 + 47 * swim.pos;
    const water = 325 - 10 * swim.pos;
    for (let i = 0; i < 2; i++) {
      const ripple = (t * .67 + i * .5) % 1;
      const wakeX = duckX + (swim.left ? 1 : -1) * (4 + ripple * 8);
      oval(wakeX, water + 1, 2 + ripple * 3, .8, `rgba(213, 222, 174, ${.75 * (1 - ripple)})`);
    }
    sprite(cast.swimmer, duckX, water + 4 + Math.sin(t * 2) * .6, .35, t * 5, { left: swim.left, floor: water });

    // The butterfly drifts between the flower heads and briefly hovers above each one.
    const drift = patrol(t + 3, 4.8, 1.6);
    const butterflyX = 454 + drift.pos * 65;
    const butterflyY = 403 - 9 * Math.sin(drift.pos * Math.PI) + Math.sin(t * 3.2) * 2;
    sprite(cast.hover, butterflyX, butterflyY, .60, t * 12, { move: true, left: drift.left });

    // A mound stirs, a head rises, looks around, then sinks into the same patch of earth.
    const burrow = t + 2;
    const phase = burrow % 9;
    const up = Math.max(0, Math.min(1, phase / .7, (5.4 - phase) / .55));
    if (cast.burrow !== null && up > 0) {
      const hole = Math.floor(burrow / 9) % 2;
      const x = hole ? 589 : 550;
      const y = hole ? 419 : 424;
      oval(x, y, 11, 2.4, `rgba(104, 79, 45, ${up * .65})`);
      sprite(cast.burrow, x, y + 17 * (1 - up) - 2, .68, t * 5, { left: phase > 3, floor: y });
    }

    // A few slow steps, then a nose dipped into the grass.
    const graze = patrol(t + 6, 5.4, 5.1);
    const grazerX = 265 + 34 * graze.pos;
    const grazerY = 446 - 8 * graze.pos;
    oval(grazerX, grazerY, 18, 3);
    sprite(cast.grazer, grazerX, grazerY, 1.03, t * (graze.moving ? 7 : 4), {
      move: graze.moving, left: graze.left, tilt: graze.moving ? 0 : .10 * (1 + Math.sin(t * 2.3)),
    });

    const peck = patrol(t + 1.1, 1.6, 3.7);
    const birdX = 351 + peck.pos * 37;
    const birdY = 430 + peck.pos * 4;
    const hop = peck.moving ? Math.abs(Math.sin(peck.pos * Math.PI * 3)) * 4 : 0;
    oval(birdX, birdY, 9, 1.8);
    sprite(cast.forager, birdX, birdY - hop, .68, t * 7, {
      move: peck.moving, left: peck.left, tilt: peck.moving ? 0 : .30 * Math.max(0, Math.sin(t * 5)) ** 8,
    });

    // One runs out of the grass first; its companion follows in short bounds.
    const scurry = patrol(t + 1.8, 1.5, 5);
    const ratX = 519 + 91 * scurry.pos;
    const ratY = 458 - scurry.pos * 13;
    oval(ratX, ratY, 15, 2.4);
    sprite(cast.runner, ratX, ratY, .85, t * (scurry.moving ? 19 : 4), { move: scurry.moving, left: scurry.left });

    const dash = patrol(t + .3, 2.2, 4.3);
    const pikaX = 428 + 57 * dash.pos;
    const pikaY = 450 + 8 * dash.pos;
    const bound = dash.moving ? Math.abs(Math.sin(dash.pos * Math.PI * 4)) * 3 : 0;
    oval(pikaX, pikaY, 16 - bound * .4, 2.8);
    sprite(cast.hopper, pikaX, pikaY - bound, .94, t * (dash.moving ? 14 : 4), { move: dash.moving, left: dash.left });
  }

  function animate(now: number) {
    const time = elapsed + (now - started) / 1000;
    const frame = Math.floor(time * 24);
    if (frame !== lastFrame) {
      lastFrame = frame;
      draw(time);
    }
    request = requestAnimationFrame(animate);
  }
  function pause() {
    if (request === undefined) return;
    cancelAnimationFrame(request);
    request = undefined;
    elapsed += (performance.now() - started) / 1000;
  }
  function syncPlayback() {
    pause();
    if (document.hidden) return;
    draw(elapsed);
    if (!motion.matches) {
      started = performance.now();
      request = requestAnimationFrame(animate);
    }
  }
  for (const dex of new Set(Object.values(cast))) {
    if (dex === null) continue;
    const sheet = new Image();
    sheets.set(dex, sheet);
    sheet.onload = () => { if (request === undefined && !document.hidden) draw(elapsed); };
    sheet.src = `/sprites/title/${dex}.png`;
  }
  document.addEventListener('visibilitychange', syncPlayback);
  motion.addEventListener('change', syncPlayback);
  syncPlayback();
  return () => {
    pause();
    document.removeEventListener('visibilitychange', syncPlayback);
    motion.removeEventListener('change', syncPlayback);
    for (const sheet of sheets.values()) sheet.onload = null;
    sheets.clear();
  };
}
