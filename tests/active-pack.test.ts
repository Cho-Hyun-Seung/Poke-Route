import { expect, it } from 'vitest';
import { loadActivePack } from '../src/packData';

it('실행 시 선택한 팩의 종명·기술명·지명을 함께 불러온다', () => {
  const pack = loadActivePack();
  const isKanto = import.meta.env.VITE_PACK !== 'placeholder';
  expect(pack.id).toBe(isKanto ? 'kanto' : 'placeholder');
  const starter = pack.species.find((s) => s.id === 'k016')!;
  const rattata = pack.species.find((s) => s.id === 'k019')!;
  expect(rattata.moves).toContain('tail_whip');
  const names = [
    starter.name,
    ...starter.moves.map((id) => pack.moves.find((m) => m.id === id)!.name),
    pack.moves.find((m) => m.id === 'tail_whip')!.name,
    pack.journey.locations.find((l) => l.id === pack.journey.start)!.name,
  ];
  const actual = ['구구', '몸통박치기', '바람일으키기', '모래뿌리기', '전광석화', '꼬리흔들기', '태초마을'];
  if (isKanto) expect(names).toEqual(actual);
  else for (const name of names) expect(actual).not.toContain(name);
});
