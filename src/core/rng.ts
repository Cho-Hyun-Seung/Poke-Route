// mulberry32, 시드 가능. 상태는 32비트 정수 하나.
export interface Rng {
  state: number;
  next(): number;
  range(a: number, b: number): number;
  int(n: number): number;
}

export function createRng(seed: number): Rng {
  const rng: Rng = {
    state: seed >>> 0,
    next() {
      rng.state = (rng.state + 0x6d2b79f5) >>> 0;
      let t = rng.state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    range(a, b) {
      return a + rng.next() * (b - a);
    },
    int(n) {
      return Math.floor(rng.next() * n);
    },
  };
  return rng;
}

/** epoch ms 같은 큰 수를 32비트 시드로 접는다. */
export function seedFromMs(ms: number): number {
  const lo = ms % 4294967296;
  const hi = Math.floor(ms / 4294967296);
  return (lo ^ Math.imul(hi, 0x9e3779b1)) >>> 0;
}
