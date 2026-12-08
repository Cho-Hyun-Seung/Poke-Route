// Coordinates use the same 1000 × 563 painting space as the wildlife canvas.
const stars = [
  [422, 28], [445, 57], [474, 19], [489, 80], [506, 48], [523, 122], [537, 12],
  [553, 69], [574, 93], [599, 28], [622, 109], [645, 63], [668, 14], [692, 41],
  [714, 92], [736, 22], [765, 64], [785, 12], [821, 46], [852, 14], [968, 22],
] as const;
const windows = [
  [477, 334], [488, 334], [546, 325], [566, 325], [575, 325], [601, 332],
  [611, 320], [627, 332], [667, 325], [715, 330], [681, 353], [705, 352], [715, 352],
] as const;

/** Rasterize a stepped sun or crescent at the painting's native pixel scale. */
function disk(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, crescent = false) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      if (crescent && (dx + 4) ** 2 + (dy + 3) ** 2 < radius * radius) continue;
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  }
}

export function paintTitleLight(canvas: HTMLCanvasElement, period: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const night = period === 'night';
  if (night || period === 'dawn') {
    for (const [i, [x, y]] of stars.entries()) {
      if (!night && i % 3 !== 0) continue;
      ctx.fillStyle = night ? (i % 3 === 0 ? '#dacfac' : '#9aa9c6') : '#dfd1c4';
      ctx.fillRect(x, y, 1, 1);
      if (i % 5 === 0) {
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillRect(x - 1, y, 3, 1);
      }
    }
    ctx.fillStyle = night ? '#f6e6bf' : '#ead5d3';
    disk(ctx, night ? 562 : 607, night ? 43 : 81, night ? 11 : 7, true);
    for (const [i, [x, y]] of windows.entries()) {
      if (!night && i % 3 !== 1) continue;
      ctx.fillStyle = '#edac67';
      ctx.fillRect(x, y, 2, 3);
      ctx.fillStyle = '#ffe1a1';
      ctx.fillRect(x, y, 1, 2);
    }
  } else if (period === 'morning' || period === 'evening') {
    const morning = period === 'morning';
    ctx.fillStyle = morning ? '#fff4ca' : '#ffda94';
    disk(ctx, morning ? 492 : 683, morning ? 173 : 197, morning ? 9 : 10);
  }
}
