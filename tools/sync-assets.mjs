// 팩에 쓰인 종의 시트와 폰트를 public/으로 복사한다(dev·build 전에 자동 실행).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'assets/pokemon/gen-1-animations');
const out = resolve(root, 'public/sprites');
const manifest = JSON.parse(readFileSync(resolve(src, 'animations.json'), 'utf8'));
const species = JSON.parse(readFileSync(resolve(root, 'packs/kanto/species.json'), 'utf8'));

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
  const entry = { idleMs: p.idle?.durationMs ?? 1250, moveMs: p.move?.durationMs ?? 600, files: {} };
  for (const [clip, rel] of Object.entries(files)) {
    if (!rel) continue;
    const from = resolve(src, rel);
    if (!existsSync(from)) continue;
    const to = resolve(out, clip, `${n}.png`);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    entry.files[clip] = `sprites/${clip}/${n}.png`;
    copied++;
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
