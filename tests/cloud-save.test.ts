import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/net/api';
import { sendGameOperation, type GameOperation } from '../src/net/accountGame';

const checkpoint: GameOperation = { path: '/saves/main', body: { requestId: crypto.randomUUID(), gameId: crypto.randomUUID(), baseRevision: 1 } };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('계정 저장 요청 한도', () => {
  it.each([
    ['7', 7_000],
    ['0', 0],
    ['Wed, 02 Dec 2026 03:00:12 GMT', 12_000],
    ['Wed, 02 Dec 2026 02:59:59 GMT', 0],
    [undefined, 60_000],
    ['later', 60_000],
    ['-1', 60_000],
    ['1.5', 60_000],
  ] as const)('429의 Retry-After 값 %s에 따라 %i ms 후 저장할 수 있다', async (header, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T03:00:00Z'));
    const headers = new Headers();
    if (header !== undefined) headers.set('Retry-After', header);
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 429, headers }));
    vi.stubGlobal('fetch', fetch);
    const result = await sendGameOperation(checkpoint);
    expect(result).toEqual({ ok: false, reason: 'rate_limited', retryAfterMs: expected });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it('200이어도 공통 응답의 data가 없으면 저장 성공으로 처리하지 않는다', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ success: true })));
  await expect(api('/saves/main')).rejects.toMatchObject({ status: 200, code: 'invalid_response' });
});

it.each([
  { errorCode: 'unexpected', data: null },
  { errorCode: 'conflict', data: {} },
  { errorCode: 'conflict', data: { current: { save: {} } } },
])('알 수 없는 409 코드나 손상된 상세를 빈 슬롯으로 취급하지 않는다 ($errorCode)', async (error) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(
    { success: false, ...error, message: '충돌', responseTime: String(Date.now()) }, { status: 409 },
  )));
  expect(await sendGameOperation(checkpoint)).toEqual({ ok: false, reason: 'server' });
});
