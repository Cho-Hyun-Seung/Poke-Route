import { afterEach, expect, it, vi } from 'vitest';
import { Controller } from '../src/app/controller';
import { Session } from '../src/app/session';
import { cloudStore, localStore } from '../src/net/saveStore';
import { kanto } from './helpers';
import { AccountPlay } from '../src/app/accountPlay';
import { newSave } from '../src/core/state';
import type { GameOperation } from '../src/net/accountGame';

const gameId = crypto.randomUUID();
const user = { id: 'test', displayName: '테스터', email: null, avatarUrl: null };
const now = 1_800_000_000_000;
const save = newSave(now, 'kanto');
const command = { type: 'toggleRepeat' } as const;
const receipt = (revision: number, result = { ok: true }) =>
  Response.json({
    success: true,
    data: { save, gameId, revision, savedAt: new Date(now).toISOString(), result },
  });
afterEach(() => vi.unstubAllGlobals());

it('타이틀 로그인 후 계정 조회에 실패하면 재시도하고 기기 기록 대신 계정 모험을 연다', async () => {
  const session = new Session();
  const local = vi.spyOn(localStore, 'load').mockResolvedValue({
    stored: { save: { ...save, trainerName: '게스트' }, revision: 1, savedAt: now }, corrupt: false,
  });
  try {
    await session.loadProgress();
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(receipt(7));
    vi.stubGlobal('fetch', fetch);

    await expect(session.loadAccountProgress(user)).rejects.toMatchObject({ code: 'network' });
    const { stored } = await session.loadAccountProgress(user);
    expect(stored).toMatchObject({ gameId, revision: 7 });
    expect(stored?.save.trainerName).toBe(save.trainerName);
    expect(session.user).toBe(user);
    expect(session.store).toBe(cloudStore);
    expect(local).toHaveBeenCalledTimes(1);
  } finally {
    local.mockRestore();
  }
});

it.each(['logout', 'keepGuest'] as const)('%s는 로그아웃 실패 후 계정 상태를 유지하고 재시도 성공 시 게스트로 전환한다', async (action) => {
  const ctl = new Controller(kanto, null, 1);
  const session = new Session();
  session.user = user;
  session.store = cloudStore;
  session.revision = 7;
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  const disableAutoSelect = vi.fn();
  vi.stubGlobal('window', { google: { accounts: { id: { disableAutoSelect } } } });
  const chooseStarter = vi.fn(async () => 'k001' as const);
  const leave = () => action === 'logout' ? session.logout(ctl, chooseStarter) : session.keepGuest(ctl);

  await expect(leave()).rejects.toMatchObject({ code: 'network' });
  expect(session.user).toBe(user);
  expect(session.store).toBe(cloudStore);
  expect(session.revision).toBe(7);
  expect(chooseStarter).not.toHaveBeenCalled();
  expect(disableAutoSelect).not.toHaveBeenCalled();

  await leave();
  expect(session.user).toBeNull();
  expect(session.store).toBe(localStore);
  expect(disableAutoSelect).toHaveBeenCalledTimes(1);
});

it('빠른 클릭과 정산을 직렬화하고 앞 요청에서 서버가 확인한 revision을 사용한다', async () => {
  const bodies: GameOperation['body'][] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return receipt(bodies.length + 1);
    }),
  );
  const accept = vi.fn();
  const play = new AccountPlay({ gameId, revision: 1 }, accept);
  await Promise.all([play.send({ command }), play.send({ command }), play.send({ checkpoint: true })]);
  expect(bodies).toEqual([
    { gameId, requestId: expect.any(String), baseRevision: 1, command },
    { gameId, requestId: expect.any(String), baseRevision: 2, command },
    { gameId, requestId: expect.any(String), baseRevision: 3 },
  ]);
  expect(new Set(bodies.map((body) => body.requestId)).size).toBe(3);
  expect(accept).toHaveBeenCalledTimes(3);
});

it('응답을 잃고 다시 클릭하면 같은 UUID·본문으로 결과를 복구하고 행동을 한 번만 반영한다', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('network'))
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce(receipt(2));
  vi.stubGlobal('fetch', fetch);
  const accept = vi.fn();
  const play = new AccountPlay({ gameId, revision: 1 }, accept);
  expect(await play.send({ command })).toEqual({ ok: false, reason: 'network' });
  expect(play.unconfirmed).toBe(true);
  expect((await play.send({ command })).ok).toBe(true);
  expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual(Array(3).fill(fetch.mock.calls[0]![1].body));
  expect(accept).toHaveBeenCalledTimes(1);
  expect(play.unconfirmed).toBe(false);
});

it('계정이 바뀐 뒤 도착한 응답은 새 화면에 반영하지 않는다', async () => {
  let finish!: (r: Response) => void;
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetch);
  const accept = vi.fn();
  const play = new AccountPlay({ gameId, revision: 1 }, accept);
  const pending = play.send({ command });
  await Promise.resolve();
  play.stop();
  finish(receipt(2));
  expect((await pending).ok).toBe(false);
  expect(accept).not.toHaveBeenCalled();
});

it('초기화는 화면에 표시한 슬롯만 삭제하고 빈 슬롯의 새 세대로 모험을 시작한다', async () => {
  const generation = crypto.randomUUID(),
    nextGame = crypto.randomUUID();
  const writes: Array<[string, string, unknown]> = [];
  let deleted = false;
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    writes.push([method, path, init.body ? JSON.parse(String(init.body)) : null]);
    if (method === 'DELETE') {
      deleted = true;
      return new Response(null, { status: 204 });
    }
    if (method === 'GET' && deleted)
      return Response.json(
        {
          success: false,
          errorCode: 'not_found',
          data: { generation },
          message: '빈 슬롯',
        },
        { status: 404 },
      );
    return method === 'POST'
      ? Response.json({
          success: true,
          data: { save, gameId: nextGame, revision: 1, savedAt: new Date(now).toISOString() },
        })
      : receipt(3);
  });
  vi.stubGlobal('fetch', fetch);
  const session = new Session();
  session.store = cloudStore;
  session.user = user;
  const ctl = new Controller(kanto, save, 1);
  await session.loadProgress();
  expect(await session.resetSave(ctl, { starterId: 'k004', trainerName: '새 출발' })).toEqual({ ok: true });
  expect(writes).toEqual([
    ['GET', '/api/saves/main', null],
    ['DELETE', '/api/saves/main', { gameId, baseRevision: 3 }],
    ['GET', '/api/saves/main', null],
    [
      'POST',
      '/api/game/start',
      {
        requestId: expect.any(String),
        generation,
        pack: 'kanto',
        starter: { starterId: 'k004', trainerName: '새 출발' },
      },
    ],
  ]);
});

it('다른 기기가 앞서 저장한 경우에는 초기화나 새 모험 시작을 재시도하지 않는다', async () => {
  const current = { save, gameId, revision: 5, savedAt: new Date(now).toISOString() };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(receipt(4))
    .mockResolvedValueOnce(
      Response.json(
        {
          success: false,
          errorCode: 'conflict',
          data: { current },
          message: '다른 기기 진행',
        },
        { status: 409 },
      ),
    );
  vi.stubGlobal('fetch', fetch);
  const session = new Session();
  session.store = cloudStore;
  session.user = user;
  await session.loadProgress();
  const ctl = new Controller(kanto, save, 1);
  expect(await session.resetSave(ctl, 'k004')).toMatchObject({
    ok: false,
    reason: 'conflict',
    current: { gameId, revision: 5 },
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(session.revision).toBe(4);
});

it('삭제한 직후 다른 기기가 새 모험을 시작하면 해당 모험을 다시 삭제하지 않는다', async () => {
  const nextGame = crypto.randomUUID();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(receipt(3))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { save, gameId: nextGame, revision: 1, savedAt: new Date(now).toISOString() },
      }),
    );
  vi.stubGlobal('fetch', fetch);
  const session = new Session();
  session.store = cloudStore;
  session.user = user;
  await session.loadProgress();
  expect(await session.resetSave(new Controller(kanto, save, 1), 'k004')).toMatchObject({
    ok: false,
    reason: 'conflict',
    current: { gameId: nextGame, revision: 1 },
  });
  expect(fetch.mock.calls.map(([, init]) => init.method ?? 'GET')).toEqual(['GET', 'DELETE', 'GET']);
});

it('모험 시작 응답이 유실되면 빈 슬롯에서 확인한 세대와 처음 발급한 요청 ID로만 복구한다', async () => {
  const generation = crypto.randomUUID();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          success: false,
          errorCode: 'not_found',
          data: { generation },
        },
        { status: 404 },
      ),
    )
    .mockRejectedValueOnce(new TypeError('network'))
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce(receipt(1));
  vi.stubGlobal('fetch', fetch);
  const session = new Session();
  session.store = cloudStore;
  session.user = user;
  await session.loadProgress();
  const ctl = new Controller(kanto, save, 1);
  expect(session.canImportGuest).toBe(false);
  expect(await session.startAccount(ctl, 'k004')).toEqual({ ok: false, reason: 'network' });
  expect((await session.startAccount(ctl, 'k004')).ok).toBe(true);
  const bodies = fetch.mock.calls.slice(1).map(([, init]) => JSON.parse(init.body));
  expect(bodies).toHaveLength(3);
  expect(bodies[0]).toMatchObject({ generation, requestId: expect.any(String) });
  expect(bodies).toEqual(Array(3).fill(bodies[0]));
});
