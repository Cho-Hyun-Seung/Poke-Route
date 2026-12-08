import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { sendGameOperation, startOperation } from '../src/net/accountGame';
import { cloudStore } from '../src/net/saveStore';
import { mockApi } from '../tools/mock-api';

let base: string;
beforeAll(async () => {
  mockApi.listen(0, '127.0.0.1');
  await once(mockApi, 'listening');
  base = `http://127.0.0.1:${(mockApi.address() as AddressInfo).port}/api`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => mockApi.close((error) => (error ? reject(error) : resolve())));
});
afterEach(() => vi.restoreAllMocks());

function headers(cookie: string) {
  return { 'X-Requested-With': 'wildroute', 'Content-Type': 'application/json', Cookie: cookie };
}
async function login(name: string): Promise<string> {
  const res = await fetch(base + '/auth/dev', {
    method: 'POST',
    headers: headers(''),
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}
function put(cookie: string, body: string) {
  return fetch(base + '/saves/main', { method: 'PUT', headers: headers(cookie), body });
}
async function start(cookie: string) {
  const response = await fetch(base + '/game/start', {
    method: 'POST',
    headers: headers(cookie),
    body: JSON.stringify({ requestId: randomUUID(), pack: 'kanto', starter: 'k001' }),
  });
  expect(response.status).toBe(200);
  return (await response.json()).data as { gameId: string; revision: number };
}
const checkpoint = (gameId: string, baseRevision: number) => ({
  requestId: randomUUID(),
  gameId,
  baseRevision,
});
async function expectLimited(response: Response, retryAfter: number) {
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe(String(retryAfter));
  expect(await response.json()).toMatchObject({ success: false, data: null, errorCode: 'rate_limited' });
}

describe('목 서버 계정 저장', () => {
  it('게임 클라이언트가 공통 응답으로 저장과 조회, 충돌 복원, 초기화를 처리한다', async () => {
    const cookie = await login('응답 규약 확인');
    const fetchServer = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, init) => {
      const target = new URL(String(path), base);
      const requestHeaders = new Headers(init?.headers);
      requestHeaders.set('Cookie', cookie);
      return fetchServer(target, { ...init, headers: requestHeaders });
    });
    expect(await cloudStore.load()).toEqual({ stored: null, corrupt: false });
    const created = await sendGameOperation(
      startOperation({ pack: 'kanto', starter: { starterId: 'k001', trainerName: '연구원' } }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw Error('계정 시작 실패');
    const gameId = created.state.gameId;
    const write = (id: string, revision: number) =>
      sendGameOperation({ path: '/saves/main', body: checkpoint(id, revision) });
    expect(await write(gameId, 1)).toMatchObject({ ok: true, state: { revision: 2, gameId } });
    const { stored } = await cloudStore.load();
    expect(stored).toMatchObject({ revision: 2, gameId });
    expect(await write(gameId, 1)).toMatchObject({ ok: false, reason: 'conflict', current: stored });
    expect(await write(randomUUID(), 2)).toEqual({
      ok: false,
      reason: 'account_save_changed',
      cause: 'world_mismatch',
    });
    await cloudStore.clear({ gameId, baseRevision: 2 });
    expect(await write(gameId, 2)).toEqual({
      ok: false,
      reason: 'account_save_changed',
      cause: 'slot_deleted',
    });
    expect(await cloudStore.load()).toMatchObject({ stored: null, corrupt: false });
  });

  it('한 계정의 모든 세션과 저장 시도를 합산하고, 거절된 요청은 60초 구간을 연장하지 않는다', async () => {
    const first = await login('제한 확인');
    const second = await login('제한 확인');
    const other = await login('별도 계정');
    const begun = await start(first);
    const otherGame = await start(other);
    const stamp = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(stamp);
    const body = (baseRevision: number) => JSON.stringify(checkpoint(begun.gameId, baseRevision));

    expect((await put(first, body(1))).status).toBe(200);
    clock.mockReturnValue(stamp + 1_900);
    expect((await put(second, body(2))).status).toBe(200);
    clock.mockReturnValue(stamp + 4_500);
    expect((await put(first, '{')).status).toBe(400);
    expect((await put(second, body(2))).status).toBe(409);
    expect((await put(first, '{}')).status).toBe(400);
    expect((await put(second, body(3))).status).toBe(200);

    clock.mockReturnValue(stamp + 8_101);
    await expectLimited(await put(second, '{'), 52);
    await expectLimited(await put(first, body(4)), 52);
    const loaded = await fetch(base + '/saves/main', { headers: headers(first) });
    expect(await loaded.json()).toMatchObject({ success: true, data: { revision: 4 } });
    expect((await put(other, JSON.stringify(checkpoint(otherGame.gameId, 1)))).status).toBe(200);

    clock.mockReturnValue(stamp + 59_999);
    await expectLimited(await put(first, body(4)), 1);
    clock.mockReturnValue(stamp + 60_000);
    expect((await put(second, body(4))).status).toBe(200);
    await expectLimited(await put(first, body(5)), 2);
    clock.mockReturnValue(stamp + 61_900);
    expect((await put(first, body(5))).status).toBe(200);
  });

  it('본문 수신이 늦은 요청은 그 사이에 저장된 revision과 비교한다', async () => {
    const cookie = await login('동시 저장');
    const { gameId } = await start(cookie);
    const body = JSON.stringify(checkpoint(gameId, 1));
    const received = once(mockApi, 'request');
    const slow = request(base + '/saves/main', { method: 'PUT', headers: headers(cookie) });
    const slowResponse = once(slow, 'response');
    slow.flushHeaders();
    await received;
    try {
      expect((await put(cookie, JSON.stringify(checkpoint(gameId, 1)))).status).toBe(200);
      slow.end(body);
      const [response] = await slowResponse;
      expect(response.statusCode).toBe(409);
      let payload = '';
      for await (const chunk of response) payload += chunk;
      expect(JSON.parse(payload)).toMatchObject({
        success: false,
        errorCode: 'conflict',
        data: { current: { revision: 2 } },
      });
    } finally {
      slow.destroy();
    }
  });
});
