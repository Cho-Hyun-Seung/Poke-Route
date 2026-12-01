// 중립 팩 빌드에 관동 팩의 표시 이름이 섞이는지 검사한다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadPack } from './load-packs';

const dist = resolve(import.meta.dirname, '..', 'node_modules/.cache/wild-route-placeholder');
const pack = loadPack('kanto');
const names = new Set([...pack.species, ...pack.moves, ...pack.journey.locations].map((entry) => entry.name));
const hits: string[] = [];
function walk(d: string): void {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|html|json|css|webmanifest)$/.test(f)) {
      const t = readFileSync(p, 'utf8');
      for (const n of names) if (t.includes(n)) hits.push(`${f}: ${n}`);
    }
  }
}
walk(dist);
if (hits.length) {
  console.error('kanto 이름 발견:\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`✓ 중립 빌드에서 관동 포켓몬·기술·지역 이름 ${names.size}개 분리 확인`);
