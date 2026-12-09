import { BALANCE as B } from '../config/balance';
import { CENTER, LAYOUT, RENDER_SCALE } from '../config/layout';
import type { Unit } from './types';

type Point = { x: number; y: number };

// 왼쪽 벽과 센터 사이에는 포켓몬이 지날 폭이 없다. 문 앞과 오른쪽 길은 열어 둔다.
const front = LAYOUT.TRAINER.y;
const back = front - CENTER.doorY / RENDER_SCALE;
const right = LAYOUT.TRAINER.x + (CENTER.w - CENTER.doorX) / RENDER_SCALE + B.SEPARATION_PX / 2;
const southbound = [back, front];
const northbound = [front, back];

export const CENTER_EXIT = { x: right, y: front } as const;

/** 문 앞의 좁은 통로는 후퇴·휴식 중인 포켓몬만 사용한다. */
export function keepOutsideCenter(p: Point, allowEntrance = false): boolean {
  if (p.x >= right || p.y <= back || (allowEntrance && p.y >= front)) return false;
  const toRight = right - p.x;
  const toBack = p.y - back;
  const toFront = allowEntrance ? front - p.y : Infinity;
  if (toRight <= toBack && toRight <= toFront) p.x = right;
  else p.y = toBack < toFront ? back : front;
  return true;
}

/** 직선 경로가 센터를 가로지를 때 처음 돌아야 할 오른쪽 모서리의 y 좌표. */
function centerCorner(from: Point, tx: number, ty: number): number | undefined {
  if (Math.min(from.x, tx) >= right) return;
  const minY = Math.min(from.y, ty);
  const maxY = Math.max(from.y, ty);
  if (maxY <= back || minY >= front || from.y === ty) return;
  for (const y of ty > from.y ? southbound : northbound) {
    if (y < minY || y > maxY) continue;
    const x = from.x + (tx - from.x) * ((y - from.y) / (ty - from.y));
    if (x < right) return y;
  }
}

/** 도착 여부는 최종 목적지 기준이다. 모서리를 돌 때는 공격 사거리나 도착 여유를 적용하지 않는다. */
export function moveToward(u: Unit, tx: number, ty: number, speed: number, dt: number, stopAt = 0): boolean {
  const corner = centerCorner(u, tx, ty);
  if (corner !== undefined) {
    tx = right;
    ty = corner;
    stopAt = 0;
  }
  const dx = tx - u.x;
  const dy = ty - u.y;
  const d = Math.hypot(dx, dy);
  if (corner === undefined && d <= stopAt + B.ARRIVE_PX * 0.5) return true;
  const step = (speed * dt) / 1000;
  if (step <= 0) return false;
  u.faceX = dx;
  u.faceY = dy;
  if (step >= d - stopAt) {
    if (stopAt === 0) {
      u.x = tx;
      u.y = ty;
    } else {
      const k = (d - stopAt) / d;
      u.x += dx * k;
      u.y += dy * k;
    }
    return corner === undefined;
  }
  u.x += (dx / d) * step;
  u.y += (dy / d) * step;
  return false;
}
