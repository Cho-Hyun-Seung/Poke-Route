// 팩에 쓰인 종의 시트와 폰트를 public/으로 복사한다(dev·build 전에 자동 실행).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'assets/pokemon/gen-1-animations');
const out = resolve(root, 'public/sprites');
const manifest = JSON.parse(readFileSync(resolve(src, 'animations.json'), 'utf8'));
const species = JSON.parse(readFileSync(resolve(root, 'packs/kanto/species.json'), 'utf8'));

// 타이틀에서는 종마다 두 방향만 써서 전투용 대형 시트의 디코딩을 피한다.
const titlePeriods = JSON.parse(readFileSync(resolve(root, 'src/ui/titlePeriods.json'), 'utf8'));
const titleCast = new Set(titlePeriods.flatMap(({ cast }) => Object.values(cast)).filter((dex) => dex !== null));
const distantFlock = new Set(titlePeriods.map(({ cast }) => cast.flock));
const horizon = [81, 105, 97];
mkdirSync(resolve(out, 'title'), { recursive: true });
for (const dex of titleCast) {
  const size = 72;
  const frames = 8;
  const strip = new PNG({ width: frames * size, height: 2 * size });
  const pokemon = manifest.pokemon[dex];
  for (const [row, clip] of ['idle', 'move'].entries()) {
    const atlas = clip === 'idle' ? manifest.idleAtlas : manifest.moveAtlas;
    const direction = atlas.directions.indexOf(clip === 'idle' ? 'down-right' : 'right');
    const sheet = PNG.sync.read(readFileSync(resolve(src, pokemon[clip].image)));
    for (let frame = 0; frame < frames; frame++) {
      const x = Math.floor(frame * atlas.columns / frames) * atlas.frameWidth + atlas.origin.x - size / 2;
      const y = direction * atlas.frameHeight + atlas.origin.y - 61;
      PNG.bitblt(sheet, strip, x, y, size, size, frame * size, row * size);
    }
  }
  // 능선 위를 나는 무리만 실루엣으로 그린다.
  if (distantFlock.has(dex)) {
    for (let i = 0; i < strip.data.length; i += 4) {
      if (strip.data[i + 3]) strip.data.set(horizon, i);
    }
  }
  writeFileSync(resolve(out, 'title', `${dex}.png`), PNG.sync.write(strip));
}

const meta = {
  frameWidth: manifest.idleAtlas.frameWidth,
  frameHeight: manifest.idleAtlas.frameHeight,
  origin: manifest.idleAtlas.origin,
  directions: manifest.idleAtlas.directions,
  clips: { idle: manifest.idleAtlas.columns, move: manifest.moveAtlas.columns, attack: manifest.attackAtlas.columns },
  sheets: {},
};
let copied = 0;
for (const sp of species) {
  const n = String(sp.dexNo);
  const p = manifest.pokemon[n];
  if (!p) continue;
  const files = { idle: p.idle?.image, move: p.move?.image, attack: p.attack?.image };
  const entry = { idleMs: p.idle?.durationMs ?? 1250, moveMs: p.move?.durationMs ?? 600, files: {}, shiny: {} };
  for (const [clip, rel] of Object.entries(files)) {
    if (!rel) continue;
    const from = resolve(src, rel);
    if (!existsSync(from)) continue;
    const to = resolve(out, clip, `${n}.png`);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    entry.files[clip] = `sprites/${clip}/${n}.png`;
    const shinyFile = p.shiny?.[clip];
    if (!shinyFile) throw new Error(`missing shiny sheet: ${n}/${clip}`);
    const shinyPath = `sprites/shiny/${clip}/${n}.png`;
    const shinyDest = resolve(root, 'public', shinyPath);
    mkdirSync(dirname(shinyDest), { recursive: true });
    copyFileSync(resolve(src, shinyFile), shinyDest);
    entry.shiny[clip] = shinyPath;
    copied += 2;
  }
  // 이름은 넣지 않는다(placeholder 빌드에 kanto 이름이 들어가지 않게)
  meta.sheets[n] = entry;
}
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'meta.json'), JSON.stringify(meta));

const fonts = resolve(root, 'node_modules/galmuri/dist');
const fontOut = resolve(root, 'public/fonts');
mkdirSync(fontOut, { recursive: true });
for (const f of ['Galmuri11.woff2', 'Galmuri11-Bold.woff2', 'Galmuri9.woff2']) {
  if (existsSync(resolve(fonts, f))) copyFileSync(resolve(fonts, f), resolve(fontOut, f));
}
copyFileSync(resolve(root, 'node_modules/galmuri/ofl.md'), resolve(fontOut, 'OFL.txt'));
console.log(`sync-assets: 시트 ${copied}개, 폰트 복사 완료`);
