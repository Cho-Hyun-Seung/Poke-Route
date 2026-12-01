import { loadPack } from './load-packs';

let failed = false;
for (const id of ['kanto', 'placeholder'] as const) {
  try {
    const p = loadPack(id);
    console.log(`✓ ${id}: 종 ${p.species.length}, 기술 ${p.moves.length}, 여행지 ${p.journey.locations.length}, 연결 ${p.journey.connections.length}, 전투 구간 ${p.zones.length}, 물건 ${p.items.length}`);
  } catch (e) {
    failed = true;
    console.error(`✗ ${id}`, e);
  }
}
process.exit(failed ? 1 : 0);
