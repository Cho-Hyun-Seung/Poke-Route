import { describe, expect, it } from 'vitest';
import { mapHeight, mapPoint, mapWidth } from '../src/ui/mapCoordinates';
import { kanto, placeholder } from './helpers';

describe('관동 지도 좌표', () => {
  it('두 팩의 모든 이동 지점이 지도 가장자리 안에 놓인다', () => {
    for (const pack of [kanto, placeholder]) {
      for (const { id } of pack.journey.locations) {
        const [x, y] = mapPoint(id);
        expect(x, id).toBeGreaterThan(0);
        expect(x, id).toBeLessThan(mapWidth);
        expect(y, id).toBeGreaterThan(0);
        expect(y, id).toBeLessThan(mapHeight);
      }
    }
  });

  it('태초마을과 연구소는 한 지점이고 1번도로는 상록시티로 가는 길에 놓인다', () => {
    const [x, y] = mapPoint('pallet_town');
    expect(mapPoint('oak_lab')).toEqual([x, y]);
    expect(mapPoint('route1')[0]).toBe(x);
    expect(mapPoint('route1')[1]).toBeLessThan(y);
    expect(mapPoint('route1')[1]).toBeGreaterThan(mapPoint('viridian_city')[1]);
  });
});
