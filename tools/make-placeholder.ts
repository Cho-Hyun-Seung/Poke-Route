// packs/kanto에서 이름만 중립화한 packs/placeholder를 만든다(5장).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', 'packs');
const read = (f: string) => JSON.parse(readFileSync(resolve(root, 'kanto', f), 'utf8'));
const write = (f: string, v: unknown) => writeFileSync(resolve(root, 'placeholder', f), JSON.stringify(v, null, 1));
const pad = (n: number) => String(n).padStart(2, '0');

const species = read('species.json') as { name: string }[];
species.forEach((s, i) => (s.name = `종 ${pad(i + 1)}`));
const moves = read('moves.json') as { name: string }[];
moves.forEach((m, i) => (m.name = `기술 ${pad(i + 1)}`));
const zones = read('zones.json') as { name: string; areas: { name: string }[] }[];
let h = 0;
zones.forEach((z, i) => {
  z.name = `구간 ${pad(i + 1)}`;
  for (const a of z.areas) a.name = `서식지 ${pad(++h)}`;
});
write('species.json', species);
write('moves.json', moves);
write('zones.json', zones);
write('items.json', read('items.json'));
const journey = read('journey.json') as { locations: { name: string }[] };
journey.locations.forEach((l, i) => (l.name = `지역 ${pad(i + 1)}`));
write('journey.json', journey);
console.log(`placeholder: 종 ${species.length}, 기술 ${moves.length}`);
