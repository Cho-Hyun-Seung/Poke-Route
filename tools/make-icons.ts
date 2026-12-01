// 9.2 Poke Route의 P를 새긴 픽셀 아이콘.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';

const P_GLYPH = ['1111110', '1100011', '1100011', '1111110', '1100000', '1100000', '1100000'];
function icon(size: number): Buffer {
  const png = new PNG({ width: size, height: size });
  const cell = Math.floor(size / 11);
  const ox = Math.floor((size - cell * 7) / 2);
  const oy = Math.floor((size - cell * 7) / 2);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const gx = Math.floor((x - ox) / cell);
      const gy = Math.floor((y - oy) / cell);
      const on = gx >= 0 && gy >= 0 && gx < 7 && gy < 7 && P_GLYPH[gy]?.[gx] === '1';
      const [r, g, b] = on ? [0xf2, 0xc1, 0x4e] : [0x1b, 0x1b, 0x1f];
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
  return PNG.sync.write(png);
}
const out = resolve(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(out, { recursive: true });
for (const s of [192, 512]) writeFileSync(resolve(out, `icon-${s}.png`), icon(s));
console.log('icons: 192, 512');
