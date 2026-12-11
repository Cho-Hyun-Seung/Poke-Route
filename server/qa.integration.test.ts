// Run with node --import tsx --test server/qa.integration.test.ts. Requires local Docker.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { fastifyCookie } from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type HTTPMethods } from 'fastify';
import { Long, MongoClient, ObjectId, type Db, type Document } from 'mongodb';
import { createServer as createViteServer } from 'vite';
import { BALANCE } from '../src/config/balance';
import { startCapture } from '../src/core/capture';
import { advanceResearch } from '../src/core/research';
import { makeWild, newSave } from '../src/core/state';
import type { Command, CommandResult, SaveData } from '../src/core/types';
import { apply, applyOffline, createWorld, tick, toSave } from '../src/core/world';
import { loadPack } from '../tools/load-packs';
import { buildApp } from './app';
import { registerExceptionHandler } from './common/exception/globalExceptionHandler';
import { registerRequestHooks } from './common/http/requestHooks';
import { RateLimitService } from './common/service/RateLimitService';
import { BusinessException } from './common/exception/BusinessException';
import { ErrorCode } from './common/exception/ErrorCode';
import { loadConfig } from './config';
import { AuthService } from './domain/auth/service/AuthService';
import { hash } from './common/database/mongo';
import type { LimitBucket } from './common/repository/RateLimitRepository';
import { MongoStore } from './store';

const exec = promisify(execFile);
const runId = randomUUID().replaceAll('-', '');
const container = `wildroute-qa-${runId}`;
const dbName = `wildroute_qa_${runId}`;
const origin = 'https://game.example.test';
const marker = { 'x-requested-with': 'wildroute', origin };
const main = '/api/saves/main';
const minute = 60_000;
const day = 24 * 60 * minute;
const config = loadConfig({
  NODE_ENV: 'production',
  APP_ORIGIN: origin,
  GOOGLE_CLIENT_ID: 'qa.apps.googleusercontent.com',
});
let uri: string, db: Db, inspection: MongoClient;
let startedContainer = false;
let loginIp = 1;

// No public route or process-wide Google replacement. Only these Fastify instances get this verifier.
async function verifyGoogle(credential: string) {
  if (credential === 'expired') throw new BusinessException(ErrorCode.TOKEN_EXPIRED);
  if (!credential.startsWith('qa-')) throw new BusinessException(ErrorCode.INVALID_TOKEN);
  if (credential === 'qa-verifier-failure') throw new Error('private verifier diagnostic');
  return {
    sub: credential,
    email: `${credential}@example.test`,
    emailVerified: true,
    displayName: '연구원',
    avatarUrl: null,
  };
}

interface Server {
  app: FastifyInstance;
  client: MongoClient;
  address: string;
}
const servers = new Set<Server>();
let a: Server, b: Server;
async function startServer(): Promise<Server> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1500 });
  try {
    await client.connect();
    const store = new MongoStore(client.db(dbName));
    await store.initialize();
    const app = buildApp({ store, config, verifyGoogle });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    const server = { app, client, address };
    servers.add(server);
    return server;
  } catch (error) {
    await client.close();
    throw error;
  }
}
async function stopServer(server: Server) {
  try {
    await server.app.close();
  } finally {
    await server.client.close();
    servers.delete(server);
  }
}

function call(
  server: Server,
  method: HTTPMethods,
  url: string,
  cookie = '',
  payload?: string | object,
  headers: Record<string, string> = {},
  remoteAddress?: string,
) {
  return server.app.inject({
    method,
    url,
    payload,
    remoteAddress,
    headers: {
      ...marker,
      ...(cookie && { cookie }),
      ...(payload !== undefined && { 'content-type': 'application/json' }),
      ...headers,
    },
  });
}
type Reply = Awaited<ReturnType<typeof call>>;
function expectStatus(response: Reply, status: number, code?: string) {
  assert.equal(response.statusCode, status, `${response.statusCode} ${response.body.slice(0, 350)}`);
  assert.equal(response.headers['cache-control'], 'no-store');
  if (status === 204) {
    assert.equal(response.body, '');
    return;
  }
  assert.match(String(response.headers['content-type']), /^application\/json\b/i);
  expectEnvelope(response.json(), status, code);
}

function expectEnvelope(body: Record<string, unknown>, status: number, code?: string) {
  assert.deepEqual(Object.keys(body).sort(), ['data', 'errorCode', 'message', 'responseTime', 'success']);
  assert.equal(typeof body.responseTime, 'string');
  assert.match(String(body.responseTime), /^\d+$/);
  assert.ok(Math.abs(Date.now() - Number(body.responseTime)) < 10_000);
  assert.equal(body.success, status < 400);
  if (status < 400) {
    assert.equal(body.message, null);
    assert.equal(body.errorCode, null);
    assert.ok(body.data && typeof body.data === 'object');
    return;
  }
  assert.equal(body.errorCode, code);
  assert.ok(typeof body.message === 'string' && body.message.trim().length > 0);
  if (code === 'conflict' && body.data !== null) {
    assert.ok(typeof body.data === 'object');
    assert.deepEqual(Object.keys(body.data), ['current']);
  } else if (code === 'not_found' && body.data !== null) {
    assert.ok(typeof body.data === 'object');
    assert.deepEqual(Object.keys(body.data), ['generation']);
    assert.match(String((body.data as { generation: unknown }).generation), /^[a-f0-9-]{36}$/i);
  } else {
    assert.equal(body.data, null);
  }
}
async function login(server: Server, subject: string) {
  // Each simulated sign-in comes from its own IP unless a test explicitly exercises the per-IP limit.
  const reply = await call(
    server,
    'POST',
    '/api/auth/google',
    '',
    { credential: `qa-${subject}` },
    {},
    `127.10.0.${loginIp++}`,
  );
  expectStatus(reply, 200);
  const header = reply.headers['set-cookie'];
  assert.equal(typeof header, 'string');
  const cookie = (header as string).split(';')[0]!;
  assert.match(cookie, /^wr_session=[\w-]{43}$/);
  return { id: String(reply.json().data.user.id), cookie, header: String(header) };
}
interface Snapshot {
  gameId: string;
  save: SaveData;
  revision: number;
  savedAt: string;
  result?: CommandResult;
  report?: { awayMs: number; elapsedMs: number; capped: boolean };
}
function state(reply: Reply): Snapshot {
  expectStatus(reply, 200);
  const value: Snapshot = reply.json().data;
  assert.match(value.gameId, /^[a-f0-9-]{36}$/i);
  assert.ok(Number.isInteger(value.revision) && value.revision > 0);
  assert.equal(new Date(value.savedAt).toISOString(), value.savedAt);
  assert.equal(value.save.version, 2);
  return value;
}
function begin(server: Server, cookie: string, starter = 'k001', generation?: string) {
  return call(server, 'POST', '/api/game/start', cookie, {
    requestId: randomUUID(),
    ...(generation && { generation }),
    pack: 'kanto',
    starter: { starterId: starter, trainerName: '연구원' },
  });
}
function clear(server: Server, cookie: string, game: Snapshot) {
  return call(server, 'DELETE', main, cookie, { gameId: game.gameId, baseRevision: game.revision });
}
async function emptyGeneration(server: Server, cookie: string): Promise<string> {
  const reply = await call(server, 'GET', main, cookie);
  expectStatus(reply, 404, 'not_found');
  const generation: unknown = reply.json().data?.generation;
  assert.equal(typeof generation, 'string');
  return String(generation);
}
function importGuest(server: Server, cookie: string, importSave: unknown) {
  return call(server, 'POST', '/api/game/start', cookie, { requestId: randomUUID(), importSave });
}
function tokenFor(game: Snapshot, requestId = randomUUID()) {
  return { requestId, gameId: game.gameId, baseRevision: game.revision };
}
function checkpoint(server: Server, cookie: string, game: Snapshot, requestId = randomUUID()) {
  return call(server, 'PUT', main, cookie, tokenFor(game, requestId));
}
function act(server: Server, cookie: string, game: Snapshot, command: Command, requestId = randomUUID()) {
  return call(server, 'POST', '/api/game/actions', cookie, { ...tokenFor(game, requestId), command });
}
interface History {
  data: string;
  revision: number;
  savedAt: Date;
}
async function account(id: string) {
  const result = await db.collection('accounts').findOne({ _id: new ObjectId(id) });
  assert.ok(result);
  return result;
}

// A genuine TCP request whose body can be completed after another client commits or deletes the account.
function delayedPut(server: Server, cookie: string, game: Snapshot) {
  const payload = JSON.stringify(tokenFor(game));
  const req = request(`${server.address}${main}`, {
    method: 'PUT',
    headers: {
      ...marker,
      cookie,
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload),
    },
  });
  const response = new Promise<{ status?: number; text: string }>((resolve, reject) => {
    req.once('error', reject);
    req.once('response', async (res) => {
      const parts = [];
      for await (const chunk of res) parts.push(chunk);
      resolve({ status: res.statusCode, text: Buffer.concat(parts).toString('utf8') });
    });
  });
  req.write(payload.slice(0, 1));
  return {
    complete: () => {
      req.end(payload.slice(1));
      return response;
    },
  };
}
async function waitForReservation(id: string, count: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if ((await account(id)).saveAttempts.length === count) return;
    await delay(15);
  }
  assert.fail('PUT did not reserve its quota before parsing the body');
}

describe('Fastify and a dedicated real MongoDB', { concurrency: false }, () => {
  before(
    async () => {
      await exec('docker', [
        'run',
        '-d',
        '--rm',
        '--name',
        container,
        '-p',
        '127.0.0.1::27017',
        'mongo:8.0.38',
      ]);
      startedContainer = true;
      const { stdout } = await exec('docker', ['port', container, '27017/tcp']);
      assert.match(stdout.trim(), /^127\.0\.0\.1:\d+$/);
      uri = `mongodb://${stdout.trim()}/${dbName}?directConnection=true`;
      inspection = new MongoClient(uri, { serverSelectionTimeoutMS: 30_000 });
      await inspection.connect();
      db = inspection.db(dbName);
      a = await startServer();
      b = await startServer();
    },
    { timeout: 180_000 },
  );
  after(async () => {
    try {
      for (const server of servers) await stopServer(server);
      if (db && startedContainer) await db.dropDatabase();
    } finally {
      try {
        await inspection?.close();
      } finally {
        if (startedContainer) await exec('docker', ['rm', '-f', container]);
      }
    }
  });

  it('requires a verified identity, enforces CSRF on mutations, and returns JSON health', async () => {
    const health = await fetch(`${a.address}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('cache-control'), 'no-store');
    const body = await health.json();
    expectEnvelope(body, 200);
    assert.equal(body.data.ok, true);
    assert.ok(Math.abs(Date.now() - body.data.time) < 10_000);
    const preflight = await call(a, 'OPTIONS', main);
    expectStatus(preflight, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], origin);
    assert.equal(preflight.headers['access-control-allow-credentials'], 'true');
    assert.match(String(preflight.headers['access-control-expose-headers']), /Retry-After/i);
    assert.match(String(preflight.headers['strict-transport-security']), /max-age=31536000/);
    expectStatus(
      await call(a, 'OPTIONS', main, '', undefined, { origin: 'https://other.example.test' }),
      403,
      'csrf',
    );
    for (const path of ['/api/auth/me', main])
      expectStatus(await call(a, 'GET', path), 401, 'unauthenticated');
    for (const [credential, code] of [
      ['invalid', 'invalid_token'],
      ['expired', 'token_expired'],
    ] as const)
      expectStatus(await call(a, 'POST', '/api/auth/google', '', { credential }), 401, code);
    expectStatus(await call(a, 'POST', '/api/auth/dev', '', { name: 'qa' }), 404, 'not_found');
    const unexpected = await call(a, 'POST', '/api/auth/google', '', { credential: 'qa-verifier-failure' });
    expectStatus(unexpected, 500, 'internal_error');
    assert.ok(!unexpected.body.includes('private verifier diagnostic'));
    const user = await login(a, 'csrf');
    for (const [method, url, payload] of [
      ['POST', '/api/auth/google', { credential: 'qa-csrf' }],
      ['POST', '/api/game/start', {}],
      ['POST', '/api/game/actions', {}],
      ['PUT', main, {}],
      ['DELETE', main],
      ['POST', '/api/auth/logout'],
      ['DELETE', '/api/account'],
    ] as const) {
      expectStatus(
        await a.app.inject({ method, url, headers: { cookie: user.cookie, origin }, payload }),
        403,
        'csrf',
      );
      expectStatus(
        await call(a, method, url, user.cookie, payload, { origin: 'https://other.example.test' }),
        403,
        'csrf',
      );
    }
    const me = await call(a, 'GET', '/api/auth/me', user.cookie);
    expectStatus(me, 200);
    assert.deepEqual(me.json().data, {
      user: { id: user.id, displayName: '연구원', email: 'qa-csrf@example.test', avatarUrl: null },
    });
    expectStatus(await call(a, 'GET', main, user.cookie), 404, 'not_found');
    expectStatus(await call(a, 'POST', '/api/auth/logout'), 204);
  });

  it('serializes new games and commands across instances and deduplicates a repeated command', async (t) => {
    const u = await login(a, 'race'),
      v = await login(b, 'race');
    assert.equal(u.id, v.id);
    assert.notEqual(u.cookie, v.cookie);
    const created = await Promise.all([begin(a, u.cookie, 'k001'), begin(b, v.cookie, 'k007')]);
    const game = state(created.find((r) => r.statusCode === 200)!);
    const staleStart = created.find((r) => r.statusCode === 409)!;
    expectStatus(staleStart, 409, 'conflict');
    assert.equal(game.revision, 1);
    assert.equal(staleStart.json().data.current.gameId, game.gameId);
    const results = await Promise.all([
      act(a, u.cookie, game, { type: 'toggleRepeat' }),
      act(b, v.cookie, game, { type: 'toggleRepeat' }),
    ]);
    const latest = state(results.find((r) => r.statusCode === 200)!);
    const stale = results.find((r) => r.statusCode === 409)!;
    expectStatus(stale, 409, 'conflict');
    const { serverTime, ...stored } = (await call(b, 'GET', main, v.cookie)).json().data;
    assert.equal(typeof serverTime, 'number');
    assert.deepEqual(stored, stale.json().data.current);
    assert.equal(latest.save.repeatStage, true);
    const requestId = randomUUID();
    const duplicates = await Promise.all([
      act(a, u.cookie, latest, { type: 'toggleRepeat' }, requestId),
      act(b, v.cookie, latest, { type: 'toggleRepeat' }, requestId),
    ]);
    for (const reply of duplicates) {
      const result = state(reply);
      assert.equal(result.revision, 3);
      assert.equal(result.save.repeatStage, false);
    }
    assert.deepEqual(
      (await account(u.id)).history.map((x: History) => x.revision),
      [1, 2],
    );
    const processLocalId = randomUUID();
    const previous = state(duplicates[0]!);
    const workerCalls = t.mock.method(Worker.prototype, 'postMessage');
    const [sameTab, otherTab] = await Promise.all([
      act(a, u.cookie, previous, { type: 'toggleRepeat' }, processLocalId),
      act(a, v.cookie, previous, { type: 'toggleRepeat' }, processLocalId),
    ]);
    const accepted = state(sameTab);
    assert.deepEqual(state(otherTab), accepted);
    assert.equal(accepted.revision, 4);
    assert.equal(accepted.save.repeatStage, true);
    assert.equal(workerCalls.mock.callCount(), 1);
    const committed = await account(u.id);
    assert.equal(committed.slot.revision, 4);
    assert.equal(committed.history.length, 3);
  });

  it('rechecks the latest revision and session after the final bytes of a checkpoint arrive', async () => {
    const u = await login(a, 'slow'),
      v = await login(b, 'slow');
    const game = state(await begin(a, u.cookie));
    const slow = delayedPut(a, u.cookie, game);
    let latest: Snapshot;
    try {
      await waitForReservation(u.id, 1);
      latest = state(await act(b, v.cookie, game, { type: 'toggleRepeat' }));
    } finally {
      const reply = await slow.complete();
      assert.equal(reply.status, 409);
      const body = JSON.parse(reply.text);
      expectEnvelope(body, 409, 'conflict');
      assert.equal(body.data.current.save.repeatStage, true);
    }
    const late = delayedPut(a, u.cookie, latest);
    try {
      await waitForReservation(u.id, 2);
      expectStatus(await call(b, 'DELETE', '/api/account', v.cookie), 204);
    } finally {
      const reply = await late.complete();
      assert.equal(reply.status, 401);
      expectEnvelope(JSON.parse(reply.text), 401, 'unauthenticated');
    }
    assert.ok(!(await account(u.id)).slot);
  });

  it('rejects snapshot writes, preserves the account import boundary on reset, and isolates old game IDs', async (t) => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const u = await login(a, 'reset');
    const initial = newSave(now, 'kanto');
    initial.coins = 85;
    const game = state(await importGuest(a, u.cookie, initial));
    assert.equal(game.save.coins, 85);
    expectStatus(
      await call(a, 'PUT', main, u.cookie, { save: game.save, baseRevision: 1 }),
      400,
      'bad_request',
    );
    expectStatus(
      await call(a, 'PUT', main, u.cookie, { ...tokenFor(game), save: game.save }),
      400,
      'bad_request',
    );
    const same = state(await call(b, 'GET', main, u.cookie));
    assert.equal(same.revision, 1);
    assert.equal(same.save.coins, 85);
    expectStatus(await call(a, 'DELETE', main, u.cookie), 400, 'bad_request');
    expectStatus(await call(a, 'DELETE', main, u.cookie, { gameId: game.gameId }), 400, 'bad_request');
    const advanced = state(await act(b, u.cookie, game, { type: 'toggleRepeat' }));
    const staleReset = await clear(a, u.cookie, game);
    expectStatus(staleReset, 409, 'conflict');
    assert.equal(staleReset.json().data.current.revision, advanced.revision);
    expectStatus(await clear(a, u.cookie, advanced), 204);
    const generation = await emptyGeneration(a, u.cookie);
    expectStatus(await call(b, 'DELETE', main, u.cookie), 204);
    assert.equal(await emptyGeneration(b, u.cookie), generation);
    const empty = await checkpoint(b, u.cookie, game);
    expectStatus(empty, 409, 'conflict');
    assert.equal(empty.json().data, null);
    expectStatus(await importGuest(b, u.cookie, initial), 409, 'import_unavailable');
    expectStatus(await begin(b, u.cookie), 409, 'conflict');
    expectStatus(await begin(a, u.cookie, 'k007', randomUUID()), 409, 'conflict');
    const fresh = state(await begin(b, u.cookie, 'k004', generation));
    assert.equal(fresh.revision, 1);
    assert.notEqual(fresh.gameId, game.gameId);
    const stale = await act(a, u.cookie, game, { type: 'toggleRepeat' });
    expectStatus(stale, 409, 'world_mismatch');
    expectStatus(await clear(a, u.cookie, advanced), 409, 'world_mismatch');
    const peer = await login(b, 'other-world');
    const peerGame = state(await begin(b, peer.cookie, 'k007'));
    expectStatus(await act(b, peer.cookie, fresh, { type: 'toggleRepeat' }), 409, 'world_mismatch');
    assert.equal(state(await call(a, 'GET', main, peer.cookie)).revision, peerGame.revision);
    assert.equal(state(await call(b, 'GET', main, u.cookie)).save.repeatStage, false);
    assert.deepEqual((await account(u.id)).history, []);
    expectStatus(await clear(a, u.cookie, fresh), 204);
    const nextGeneration = await emptyGeneration(b, u.cookie);
    assert.notEqual(nextGeneration, generation);
    const lateStart = await begin(b, u.cookie, 'k007', generation);
    expectStatus(lateStart, 409, 'conflict');
    assert.equal(lateStart.json().data, null);
    const next = state(await begin(a, u.cookie, 'k007', nextGeneration));
    assert.notEqual(next.gameId, fresh.gameId);
  });

  it('counts all authenticated checkpoint attempts across sessions and admits one at the exact sliding boundary', async (t) => {
    const now = Date.now();
    let clock = now;
    t.mock.method(Date, 'now', () => clock);
    const u = await login(a, 'quota'),
      v = await login(b, 'quota'),
      other = await login(b, 'isolated');
    const game = state(await begin(a, u.cookie));
    expectStatus(await call(a, 'PUT', main, u.cookie, '{'), 400, 'bad_request');
    clock += 15_000;
    expectStatus(
      await call(b, 'PUT', main, v.cookie, { ...tokenFor(game), baseRevision: 0 }),
      400,
      'bad_request',
    );
    expectStatus(
      await call(a, 'PUT', main, u.cookie, { save: game.save, baseRevision: game.revision }),
      400,
      'bad_request',
    );
    expectStatus(
      await call(b, 'PUT', main, v.cookie, { ...tokenFor(game), padding: 'x'.repeat(128 * 1024) }),
      413,
      'too_large',
    );
    expectStatus(
      await call(b, 'PUT', main, v.cookie, { ...tokenFor(game), baseRevision: 7 }),
      409,
      'conflict',
    );
    const saved = state(await checkpoint(a, u.cookie, game));
    expectStatus(await clear(a, u.cookie, saved), 204);
    const fresh = state(await begin(a, u.cookie, 'k001', await emptyGeneration(b, u.cookie)));
    const relogin = await login(a, 'quota');
    for (const [offset, seconds] of [
      [15_000, 45],
      [59_999, 1],
    ] as const) {
      clock = now + offset;
      const denied = await checkpoint(a, relogin.cookie, fresh);
      expectStatus(denied, 429, 'rate_limited');
      assert.equal(denied.headers['retry-after'], String(seconds));
    }
    const otherGame = state(await begin(b, other.cookie, 'k007'));
    const separately = state(await checkpoint(a, other.cookie, otherGame));
    assert.equal(separately.save.starterId, 'k007');
    clock = now + minute;
    const attempts = await Promise.all([checkpoint(a, u.cookie, fresh), checkpoint(b, v.cookie, fresh)]);
    assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 429]);
    assert.equal(attempts.find((r) => r.statusCode === 429)!.headers['retry-after'], '15');
    assert.equal(state(await call(b, 'GET', main, other.cookie)).revision, separately.revision);
  });

  it('invalidates an unsubmitted first start when another tab initializes the empty account', async () => {
    const user = await login(a, 'empty-generation');
    const firstRead = await call(a, 'GET', main, user.cookie);
    expectStatus(firstRead, 404, 'not_found');
    assert.equal(firstRead.json().data, null);
    const delayed = { requestId: randomUUID(), pack: 'kanto', starter: 'k007' };
    expectStatus(await call(b, 'DELETE', main, user.cookie), 204);
    const generation = await emptyGeneration(a, user.cookie);
    expectStatus(await call(b, 'DELETE', main, user.cookie), 204);
    assert.equal(await emptyGeneration(b, user.cookie), generation);
    const stale = await call(a, 'POST', '/api/game/start', user.cookie, delayed);
    expectStatus(stale, 409, 'conflict');
    assert.equal(stale.json().data, null);
    expectStatus(await importGuest(a, user.cookie, newSave(Date.now(), 'kanto')), 409, 'import_unavailable');
    const fresh = state(
      await call(b, 'POST', '/api/game/start', user.cookie, {
        ...delayed,
        requestId: randomUUID(),
        generation,
      }),
    );
    assert.equal(fresh.revision, 1);
  });

  it('starts a fresh six-checkpoint window for an account missing old quota history', async () => {
    const user = await login(a, 'legacy-quota');
    let game = state(await begin(a, user.cookie));
    const removed = await db
      .collection('accounts')
      .updateOne({ _id: new ObjectId(user.id) }, { $unset: { saveAttempts: '' } });
    assert.equal(removed.modifiedCount, 1);
    for (let i = 1; i <= 6; i++) {
      game = state(await checkpoint(i % 2 ? a : b, user.cookie, game));
      assert.equal(game.revision, i + 1);
    }
    expectStatus(await checkpoint(b, user.cookie, game), 429, 'rate_limited');
    const row = await account(user.id);
    assert.equal(row.saveAttempts.length, 6);
    assert.equal(row.slot.revision, 7);
  });

  it('validates guest import references and UTF-8 size before using the account import', async (t) => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const u = await login(a, 'validation');
    const save = newSave(now, 'kanto');
    for (const invalid of [
      { shinyDex: ['missing'] },
      { locationId: 'unknown' },
      { visitedLocations: ['unknown'] },
      { encounteredAt: { route1: ['missing'] } },
      { items: { invalid: 1 } },
    ]) {
      expectStatus(await importGuest(a, u.cookie, { ...save, ...invalid }), 422, 'invalid_save');
    }
    expectStatus(await importGuest(a, u.cookie, { ...save, lastSeen: now + 300_001 }), 422, 'clock_skew');
    const padded = { ...save, padding: '한' };
    padded.padding += 'x'.repeat(64 * 1024 - Buffer.byteLength(JSON.stringify(padded)));
    expectStatus(
      await importGuest(a, u.cookie, { ...padded, padding: padded.padding + 'x' }),
      413,
      'too_large',
    );
    const imported = state(await importGuest(b, u.cookie, padded));
    assert.ok(!('padding' in imported.save));
  });

  for (const packId of ['kanto', 'placeholder'] as const) {
    it(`runs ${packId} battle and research on the server, spends stamps once, and retains snapshots in insertion order`, async (t) => {
      const now = Date.now();
      let clock = now;
      t.mock.method(Date, 'now', () => clock);
      const user = await login(a, packId);
      const pack = loadPack(packId);
      const initial = toSave(createWorld(pack, { trainerName: '이슬', starterId: 'k001' }, 15, now), now);
      for (const id of ['k025', 'k004', 'k007']) {
        initial.owned[id] = { level: 5, xp: 0, itemId: null };
        initial.dex.push(id);
      }
      initial.items.research_stamp_bug = 50;
      const world = createWorld(pack, initial, 17, now);
      assert.ok(apply(world, { type: 'travel', locationId: 'route1' }, now).ok);
      advanceResearch(world, BALANCE.RESEARCH_INTERVAL_MS * 4);
      const wild = makeWild(world, 'k019', 3, 1, 90, 100);
      world.units.push(wild);
      startCapture(world, wild, null);
      world.units.find((u) => u.side === 'ally')!.moveCooldowns = {
        tackle: { remainingMs: 200, durationMs: 500 },
      };
      const guest = toSave(world, now);
      const game = state(await importGuest(a, user.cookie, guest));
      assert.deepEqual(Object.keys(game.save.owned), Object.keys(guest.owned));
      assert.equal(game.save.locationId, guest.locationId);
      assert.deepEqual(game.save.items, guest.items);
      assert.equal(
        game.save.field?.units.some((unit) => unit.state === 'capturing'),
        false,
      );
      assert.ok(!game.save.field?.units.find((unit) => unit.side === 'ally')?.moveCooldowns?.tackle);
      assert.ok(game.save.research!.offers.length > 3);
      const requestId = randomUUID();
      const command = {
        type: 'startObservation',
        targetType: 'bug',
        member: 'k025',
        locationId: 'route1',
        allowStampExchange: true,
      } as const;
      const dispatched = state(await act(a, user.cookie, game, command, requestId));
      assert.equal(dispatched.result?.ok, true);
      assert.equal(dispatched.save.items.research_stamp_bug, 0);
      assert.equal(dispatched.save.research?.stampsEarned.bug, 50);
      const duplicate = state(await act(b, user.cookie, game, command, requestId));
      assert.equal(duplicate.revision, dispatched.revision);
      const conflict = await checkpoint(b, user.cookie, game);
      expectStatus(conflict, 409, 'conflict');
      const copy = conflict.json().data.current;
      assert.deepEqual(copy.save, dispatched.save);
      const loaded = state(await call(a, 'GET', main, user.cookie));
      assert.deepEqual(loaded.save, dispatched.save);
      const history = (await account(user.id)).history[0];
      assert.equal(history.savedAt.toISOString(), game.savedAt);
      assert.deepEqual(JSON.parse(history.data), game.save);
      // Both the server and the independent game core start from the accepted, canonical snapshot.
      clock += BALANCE.RESEARCH_INTERVAL_MS;
      const expected = createWorld(pack, dispatched.save, 27, now);
      applyOffline(expected, clock);
      const completed = state(await checkpoint(b, user.cookie, dispatched));
      assert.deepEqual(completed.save, toSave(expected, clock));
      assert.equal(completed.save.research?.typeStacks.bug, 1);
      assert.equal(completed.save.research!.offers.length, expected.save.research!.offers.length);
      assert.equal(completed.save.items.research_stamp_bug, 0);
    });
  }

  it('starts guest imports at server time and settles an account absence up to the two offline limits once', async (t) => {
    let clock = Date.now();
    t.mock.method(Date, 'now', () => clock);
    const user = await login(a, 'offline');
    const save = newSave(clock - day * 2, 'kanto');
    for (const id of ['k001', 'k025', 'k004', 'k007']) {
      save.owned[id] = { level: 5, xp: 0, itemId: null };
      save.dex.push(id);
    }
    save.party = ['k001', null, null];
    const game = state(await importGuest(a, user.cookie, save));
    assert.equal(game.save.lastSeen, clock);
    assert.equal(game.save.stats.playMs, 0);
    assert.equal(game.save.research!.clockMs, 0);
    // No one touched a server-owned game for 26 hours. GET keeps its previous checkpoint.
    clock += 26 * 60 * minute;
    assert.equal(state(await call(b, 'GET', main, user.cookie)).save.lastSeen, game.save.lastSeen);
    const requestId = randomUUID();
    const restored = state(await checkpoint(a, user.cookie, game, requestId));
    assert.equal(restored.report?.capped, true);
    assert.equal(restored.save.lastSeen, clock);
    assert.equal(restored.save.stats.playMs, BALANCE.OFFLINE_CAP_MS);
    assert.equal(restored.save.research!.clockMs, BALANCE.RESEARCH_OFFLINE_CAP_MS);
    const repeat = state(await checkpoint(b, user.cookie, game, requestId));
    assert.equal(repeat.revision, restored.revision);
    assert.deepEqual(repeat.save, restored.save);
  });

  it('commits server rule refusals and prevents the reuse or replay of expired request IDs', async (t) => {
    let clock = Date.now();
    t.mock.method(Date, 'now', () => clock);
    const user = await login(a, 'receipts');
    const first = state(await begin(a, user.cookie));
    const requestId = randomUUID();
    clock += BALANCE.TICK_MS;
    const refused = state(
      await act(a, user.cookie, first, { type: 'buyBall', ball: 'great', quantity: 1 }, requestId),
    );
    assert.equal(refused.result?.ok, false);
    assert.equal(refused.save.ballStock.great, 0);
    assert.equal(refused.save.coins, 0);
    assert.equal(refused.revision, first.revision + 1);
    assert.equal(refused.save.lastSeen, clock);
    expectStatus(
      await act(b, user.cookie, first, { type: 'toggleRepeat' }, requestId),
      409,
      'request_id_reused',
    );
    let latest = state(await act(b, user.cookie, refused, { type: 'toggleRepeat' }));
    const replay = state(
      await act(a, user.cookie, first, { type: 'buyBall', ball: 'great', quantity: 1 }, requestId),
    );
    assert.deepEqual(replay.save, latest.save);
    assert.deepEqual(replay.result, refused.result);
    assert.equal(replay.report, undefined);
    for (let i = 0; i < 32; i++)
      latest = state(await act(i % 2 ? a : b, user.cookie, latest, { type: 'toggleRepeat' }));
    const evicted = await act(
      a,
      user.cookie,
      first,
      { type: 'buyBall', ball: 'great', quantity: 1 },
      requestId,
    );
    expectStatus(evicted, 409, 'conflict');
    assert.equal(evicted.json().data.current.revision, latest.revision);
    assert.equal((await account(user.id)).gameReceipts.length, 32);
  });

  it('shares the 120 start/action limit per account, separately from checkpoints and session reads', async (t) => {
    let clock = Date.now();
    t.mock.method(Date, 'now', () => clock);
    const u = await login(a, 'game-limit'),
      v = await login(b, 'game-limit');
    const game = state(await begin(a, u.cookie));
    for (let i = 1; i < 120; i++) {
      const denied = await call(i % 2 ? a : b, 'POST', '/api/game/actions', i % 2 ? u.cookie : v.cookie, {
        ...tokenFor(game),
        command: { type: 'toggleRepeat', save: game.save },
      });
      expectStatus(denied, 400, 'bad_request');
    }
    const limited = await act(b, v.cookie, game, { type: 'toggleRepeat' });
    expectStatus(limited, 429, 'rate_limited');
    assert.equal(limited.headers['retry-after'], '60');
    expectStatus(await begin(b, v.cookie), 429, 'rate_limited');
    const check = state(await checkpoint(a, u.cookie, game));
    assert.equal(check.save.repeatStage, false);
    expectStatus(await call(b, 'GET', main, v.cookie), 200);
    clock += minute;
    assert.equal(state(await act(b, v.cookie, check, { type: 'toggleRepeat' })).save.repeatStage, true);
  });

  it('rebuilds a guest battle but preserves the same gym and RNG in an existing account slot', async (t) => {
    const now = Date.now();
    let clock = now;
    t.mock.method(Date, 'now', () => clock);
    const pack = loadPack('kanto');
    const world = createWorld(pack, 'k007', 77, now);
    world.save.stage = world.save.maxStage = 5;
    world.save.locationId = 'pewter_city';
    assert.ok(apply(world, { type: 'travel', locationId: 'pewter_gym' }, now).ok);
    assert.ok(
      apply(world, { type: 'challengeGym', locationId: 'pewter_gym', party: [...world.save.party] }, now).ok,
    );
    world.units.find((u) => u.side === 'trainer')!.hp = 0;
    tick(world, BALANCE.TICK_MS, now + BALANCE.TICK_MS);
    clock += BALANCE.TICK_MS;
    const old = toSave(world, clock);
    const guest = await login(a, 'guest-gym');
    const imported = state(await importGuest(a, guest.cookie, old));
    assert.equal(imported.save.locationId, old.locationId);
    assert.equal(imported.save.field?.gym, undefined);
    assert.ok(!imported.save.field?.units.some((unit) => unit.side === 'trainer'));
    const ally = old.field!.units.find((unit) => unit.side === 'ally')!;
    const cooldown = { remainingMs: 200, durationMs: 500 };
    ally.moveCooldowns = { tackle: cooldown, retired_move: cooldown };
    const u = await login(a, 'legacy-gym');
    await db.collection('accounts').updateOne(
      { _id: new ObjectId(u.id) },
      {
        $set: {
          slot: {
            revision: 15,
            savedAt: new Date(clock),
            data: JSON.stringify(old),
            dataVersion: 2,
            worldStartedAt: old.worldStartedAt,
            lastSeen: old.lastSeen,
            stage: old.stage,
            dexCount: old.dex.length,
            playMs: old.stats.playMs,
          },
        },
      },
    );
    clock += 300;
    const game = state(await call(a, 'GET', main, u.cookie));
    assert.equal(game.save.lastSeen, old.lastSeen);
    assert.equal(game.save.field?.rngState, old.field?.rngState);
    const restoredAlly = game.save.field!.units.find((unit) => unit.uid === ally.uid)!;
    assert.deepEqual(restoredAlly.moveCooldowns, { tackle: cooldown });
    assert.equal(game.save.field?.gym?.opponentIndex, 1);
    assert.equal(game.save.field?.units.find((u) => u.side === 'trainer')?.speciesId, 'k095');
    const expected = createWorld(pack, game.save, 42, clock);
    applyOffline(expected, clock);
    const updated = state(await checkpoint(b, u.cookie, game));
    assert.deepEqual(updated.save, toSave(expected, clock));
    assert.equal((await account(u.id)).legacySlot.data, JSON.stringify(old));
    expectStatus(await call(a, 'DELETE', '/api/account', u.cookie), 204);
    assert.ok(!Object.hasOwn(await account(u.id), 'legacySlot'));
  });

  it('migrates an existing Mongo slot once while retaining revision, last save time and ownership', async (t) => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { cookie, id } = await login(a, 'legacy');
    const save = newSave(now, 'kanto');
    const old = {
      ...save,
      ball: 'great',
      ballStock: undefined,
      party: ['k001', null, null],
      dex: ['k001', 'k025'],
      owned: {
        k001: { level: 5, stars: 1, dupes: 2, itemId: null },
        k025: { level: 5, xp: 0, itemId: null },
      },
      research: {
        stamps: 3,
        nextOfferAt: BALANCE.RESEARCH_INTERVAL_MS,
        offers: [],
        active: { kind: 'regular', targetType: 'electric', members: ['k025'], xp: 45, startedAt: 0 },
        invitations: {},
        typeStacks: {},
        observations: [],
        lastResult: null,
      },
    };
    expectStatus(await importGuest(a, cookie, old), 422, 'invalid_save');
    await db.collection('accounts').updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          slot: {
            revision: 7,
            savedAt: new Date(now),
            originalSequence: Long.fromString('9007199254740993'),
            data: JSON.stringify(old, null, 2),
            dataVersion: 2,
            worldStartedAt: now,
            lastSeen: now,
            stage: 1,
            dexCount: 2,
            playMs: 0,
          },
        },
      },
    );
    const originalSlot = (await account(id)).slot;
    const v1User = await login(a, 'legacy-v1');
    const v1 = {
      ...save,
      version: 1,
      worldStartedAt: undefined,
      ball: 'great',
      ballStock: undefined,
      dex: ['k001'],
      owned: { k001: old.owned.k001 },
    };
    expectStatus(await importGuest(a, v1User.cookie, v1), 422, 'invalid_save');
    const v1Slot = { ...originalSlot, data: JSON.stringify(v1), dataVersion: 1, dexCount: 1 };
    await db.collection('accounts').updateOne({ _id: new ObjectId(v1User.id) }, { $set: { slot: v1Slot } });
    const older = state(await call(a, 'GET', main, v1User.cookie));
    assert.equal(older.save.version, 2);
    assert.equal(older.save.worldStartedAt, v1.lastSeen);
    assert.equal(older.save.owned.k001?.xp, 20);
    assert.deepEqual(older.save.ballStock, { great: 40, ultra: 0 });
    assert.deepEqual((await account(v1User.id)).legacySlot, v1Slot);
    const [first, second] = await Promise.all([call(a, 'GET', main, cookie), call(b, 'GET', main, cookie)]);
    const migrated = state(first);
    assert.equal(migrated.revision, 7);
    assert.equal(migrated.savedAt, new Date(now).toISOString());
    assert.deepEqual(state(second), migrated);
    assert.equal(migrated.save.owned.k001?.xp, 20);
    assert.equal(migrated.save.worldStartedAt, old.lastSeen);
    assert.equal(migrated.save.research?.active?.xp, 45);
    assert.deepEqual(migrated.save.ballStock, { great: 40, ultra: 0 });
    assert.equal(migrated.save.items.research_stamp_common, 3);
    const afterReads = await account(id);
    assert.deepEqual(afterReads.legacySlot, originalSlot);
    assert.deepEqual(afterReads.history, []);
    const synced = state(await checkpoint(b, cookie, migrated));
    assert.equal(synced.revision, 8);
    assert.equal(synced.gameId, migrated.gameId);
    assert.equal(synced.save.items.research_stamp_common, 3);
    const afterCheckpoint = await account(id);
    assert.deepEqual(afterCheckpoint.legacySlot, originalSlot);
    assert.deepEqual(JSON.parse(afterCheckpoint.history[0].data), migrated.save);
    expectStatus(await clear(a, cookie, synced), 204);
    assert.ok(!Object.hasOwn(await account(id), 'legacySlot'));
    expectStatus(await importGuest(a, cookie, save), 409, 'import_unavailable');
  });

  it('retains the entire existing Mongo slot and history when a legacy file cannot be read', async () => {
    const u = await login(a, 'unreadable-legacy');
    const now = Date.now();
    const old = {
      revision: 9,
      savedAt: new Date(now),
      data: '{',
      dataVersion: 2,
      worldStartedAt: now,
      lastSeen: now,
      stage: 1,
      dexCount: 0,
      playMs: 0,
    };
    const earlier = { ...old, revision: 8, data: JSON.stringify(newSave(now, 'kanto')) };
    await db
      .collection('accounts')
      .updateOne({ _id: new ObjectId(u.id) }, { $set: { slot: old, history: [earlier] } });
    const failed = await call(a, 'GET', main, u.cookie);
    expectStatus(failed, 422, 'invalid_save');
    const row = await account(u.id);
    assert.deepEqual(row.slot, old);
    assert.deepEqual(row.history, [earlier]);
    assert.ok(!Object.hasOwn(row, 'legacySlot'));
    assert.ok(!row.gameId);
  });

  it('preserves the last twenty versions, checkpoint quota and request receipts across restart', async (t) => {
    let clock = Date.now();
    t.mock.method(Date, 'now', () => clock);
    const user = await login(a, 'history');
    let game = state(await begin(a, user.cookie));
    const versions = new Map<number, Snapshot>([[1, game]]);
    for (let i = 2; i <= 23; ++i) {
      if ((i - 2) % 6 === 0) clock += minute;
      clock += 100;
      game = state(await checkpoint(i % 2 ? a : b, user.cookie, game));
      assert.equal(game.revision, i);
      versions.set(i, game);
    }
    const requestId = randomUUID();
    const toggled = state(await act(b, user.cookie, game, { type: 'toggleRepeat' }, requestId));
    await Promise.all([stopServer(a), stopServer(b)]);
    a = await startServer();
    b = await startServer();
    const retried = state(await act(a, user.cookie, game, { type: 'toggleRepeat' }, requestId));
    assert.equal(retried.revision, toggled.revision);
    assert.equal(retried.save.repeatStage, true);
    const stored = state(await call(a, 'GET', main, user.cookie));
    assert.deepEqual(stored.save, toggled.save);
    const row = await account(user.id);
    assert.deepEqual(
      row.history.map((s: History) => s.revision),
      Array.from({ length: 20 }, (_, i) => i + 4),
    );
    for (const previous of row.history as History[]) {
      const expected = versions.get(previous.revision)!;
      assert.deepEqual(JSON.parse(previous.data), expected.save);
      assert.equal(previous.savedAt.toISOString(), expected.savedAt);
    }
    for (let i = 0; i < 2; i++) expectStatus(await checkpoint(a, user.cookie, game), 409, 'conflict');
    expectStatus(await checkpoint(b, user.cookie, toggled), 429, 'rate_limited');
  });

  it('stores only hashed sessions, renews once per day and expires inactive cookies', async (t) => {
    let clock = Date.now();
    const start = clock;
    t.mock.method(Date, 'now', () => clock);
    const first = await login(a, 'expiry'),
      second = await login(b, 'expiry');
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api', 'Max-Age=2592000'])
      assert.ok(first.header.includes(flag));
    const token = first.cookie.slice('wr_session='.length);
    const encoded = createHash('sha256').update(token).digest('hex');
    const row = await account(first.id);
    assert.equal(row.sessions[0].tokenHash, encoded);
    assert.ok(!JSON.stringify(row).includes(token));
    clock = start + day - 1;
    const beforeDay = await call(b, 'GET', '/api/auth/me', first.cookie);
    expectStatus(beforeDay, 200);
    assert.equal(beforeDay.headers['set-cookie'], undefined);
    clock++;
    const renew = await call(b, 'GET', '/api/auth/me', first.cookie);
    expectStatus(renew, 200);
    assert.match(String(renew.headers['set-cookie']), /Max-Age=2592000/);
    const afterDay = await call(a, 'GET', '/api/auth/me', first.cookie);
    expectStatus(afterDay, 200);
    assert.equal(afterDay.headers['set-cookie'], undefined);
    assert.equal((await account(first.id)).sessions[0].expiresAt.getTime(), start + 31 * day);
    clock = start + 30 * day;
    expectStatus(await call(a, 'GET', '/api/auth/me', second.cookie), 401, 'unauthenticated');
    expectStatus(await call(b, 'GET', '/api/auth/me', first.cookie), 200);
    const third = await login(b, 'expiry');
    const logout = await call(a, 'POST', '/api/auth/logout', third.cookie);
    expectStatus(logout, 204);
    assert.match(String(logout.headers['set-cookie']), /Path=\/api/);
    assert.match(String(logout.headers['set-cookie']), /Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    expectStatus(await call(b, 'GET', '/api/auth/me', third.cookie), 401, 'unauthenticated');
    expectStatus(await call(b, 'POST', '/api/auth/logout', third.cookie), 204);
    expectStatus(await call(a, 'GET', '/api/auth/me', first.cookie), 200);
  });

  it('evicts the oldest of eleven sessions and immediately erases all PII, history and slots on deletion', async () => {
    const keeper = await login(b, 'keeper');
    const sessions = [];
    for (let i = 0; i < 11; i++) sessions.push(await login(i % 2 ? a : b, 'deleted'));
    const first = sessions[0]!,
      last = sessions.at(-1)!;
    expectStatus(await call(a, 'GET', '/api/auth/me', first.cookie), 401, 'unauthenticated');
    for (const session of sessions.slice(1))
      expectStatus(await call(b, 'GET', '/api/auth/me', session.cookie), 200);
    const game = state(await begin(a, last.cookie));
    state(await checkpoint(b, last.cookie, game));
    const kept = state(await begin(b, keeper.cookie, 'k007'));
    expectStatus(await call(a, 'DELETE', '/api/account', last.cookie), 204);
    for (const session of sessions)
      expectStatus(await call(b, 'GET', main, session.cookie), 401, 'unauthenticated');
    const tombstone = await account(last.id);
    assert.deepEqual(tombstone.sessions, []);
    assert.deepEqual(tombstone.history, []);
    assert.ok(tombstone.deletedAt instanceof Date);
    assert.equal(tombstone.purgeAt.getTime() - tombstone.deletedAt.getTime(), 30 * day);
    for (const key of ['googleSub', 'displayName', 'avatarUrl', 'email', 'slot'])
      assert.ok(tombstone[key] == null);
    const indexes = await db.collection('accounts').indexes();
    assert.ok(indexes.some((index) => index.key.purgeAt === 1 && index.expireAfterSeconds === 0));
    const rejoined = await login(b, 'deleted');
    assert.notEqual(rejoined.id, last.id);
    expectStatus(await call(a, 'GET', main, rejoined.cookie), 404, 'not_found');
    assert.equal(state(await call(a, 'GET', main, keeper.cookie)).gameId, kept.gameId);
  });

  it('shares the ten sign-in attempts per IP and 120 other requests per session across apps', async () => {
    const ip = '127.15.0.1';
    const replies = await Promise.all(
      Array.from({ length: 11 }, (_, i) =>
        call(i % 2 ? a : b, 'POST', '/api/auth/google', '', { credential: 'qa-ip-limit' }, {}, ip),
      ),
    );
    assert.deepEqual(replies.map((r) => r.statusCode).sort(), [...Array<number>(10).fill(200), 429]);
    const other = await login(a, 'api-limit');
    for (let i = 0; i < 120; ++i)
      expectStatus(await call(i % 2 ? a : b, 'GET', '/api/auth/me', other.cookie), 200);
    expectStatus(await call(b, 'GET', '/api/auth/me', other.cookie), 429, 'rate_limited');
  });

  it('rejects a burst at ingress before checking readiness, quotas or sessions in MongoDB', async (t) => {
    const app = Fastify();
    t.after(() => app.close());
    app.register(fastifyCookie, { hook: false });
    app.register(fastifyRateLimit, { global: false, max: 1, timeWindow: minute });
    registerExceptionHandler(app);
    const store = new MongoStore(db);
    const auth = new AuthService(store.sessions, verifyGoogle);
    const authenticate = t.mock.method(auth, 'authenticate');
    const owner = t.mock.method(store.rateLimits, 'sessionQuotaOwner');
    const limit = t.mock.method(store.rateLimits, 'limit');
    const ready = t.mock.fn(async () => {});
    registerRequestHooks(app, config, auth, new RateLimitService(store.rateLimits), ready);
    app.get('/api/me', { config: { access: 'session' } }, async request => request.sessionUser);
    const user = await login(a, 'burst-admission');
    const request = { url: '/api/me', headers: { cookie: user.cookie }, remoteAddress: '127.15.0.6' };
    assert.equal((await app.inject(request)).statusCode, 200);
    const denied = await app.inject(request);
    expectStatus(denied, 429, 'rate_limited');
    assert.ok(Number(denied.headers['retry-after']) > 0);
    assert.equal(denied.headers['set-cookie'], undefined);
    for (const probe of [ready, owner, limit, authenticate]) assert.equal(probe.mock.callCount(), 1);
    assert.equal((await app.inject({ ...request, remoteAddress: '127.15.0.7' })).statusCode, 200);
  });

  it('rejects a full quota before session authentication and renews an admitted session', async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const user = await login(a, 'hook-admission');
    const token = user.cookie.slice('wr_session='.length);
    const ip = '127.15.0.4';
    now += day;
    const expiresAt = new Date(now + minute);
    const full = Array<number>(120).fill(now);
    const limits = db.collection<LimitBucket>('requestLimits');
    for (const key of ['ip:' + hash(ip), 'session:' + hash(token), 'game:' + hash(user.id)]) {
      await limits.insertOne({ _id: hash(key), attempts: full, expiresAt });
    }
    await db.collection('accounts').updateOne({ _id: new ObjectId(user.id) }, {
      $set: { saveAttempts: Array<number>(6).fill(now) },
    });
    const authenticate = t.mock.method(AuthService.prototype, 'authenticate');
    for (const [method, url, cookie] of [
      ['GET', '/api/auth/me', user.cookie], ['POST', '/api/game/actions', user.cookie],
      ['PUT', main, user.cookie], ['GET', '/api/auth/me', 'wr_session=' + 'x'.repeat(43)],
    ] as const) {
      const denied = await call(b, method, url, cookie, undefined, {}, ip);
      expectStatus(denied, 429, 'rate_limited');
      assert.equal(denied.headers['retry-after'], '60');
      assert.equal(denied.headers['set-cookie'], undefined);
    }
    assert.equal(authenticate.mock.callCount(), 0);
    now += minute;
    const admitted = await call(b, 'GET', '/api/auth/me', user.cookie, undefined, {}, ip);
    expectStatus(admitted, 200);
    assert.equal(admitted.json().data.user.id, user.id);
    assert.match(String(admitted.headers['set-cookie']), /Max-Age=2592000/);
    assert.equal(authenticate.mock.callCount(), 1);
    assert.equal((await account(user.id)).sessions[0].lastUsedAt.getTime(), now);
  });

  it('uses the IP quota for an expired session while another session on that account remains active', async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const old = await login(a, 'quota-expiry');
    now += day;
    const active = await login(b, 'quota-expiry');
    now += 29 * day;
    const ip = '127.15.0.5';
    await db.collection<LimitBucket>('requestLimits').insertOne({
      _id: hash('ip:' + hash(ip)), attempts: Array<number>(120).fill(now), expiresAt: new Date(now + minute),
    });
    const authenticate = t.mock.method(AuthService.prototype, 'authenticate');
    expectStatus(await call(b, 'GET', '/api/auth/me', old.cookie, undefined, {}, ip), 429, 'rate_limited');
    assert.equal(authenticate.mock.callCount(), 0);
    const admitted = await call(a, 'GET', '/api/auth/me', active.cookie, undefined, {}, ip);
    expectStatus(admitted, 200);
    assert.equal(admitted.json().data.user.id, active.id);
    assert.equal(authenticate.mock.callCount(), 1);
  });

  it('selects the quota key from the index without reading account documents', async () => {
    const user = await login(a, 'quota-index');
    const client = new MongoClient(uri, { monitorCommands: true });
    try {
      const database = client.db(dbName);
      const { rateLimits } = new MongoStore(database);
      let query: Document | undefined;
      client.on('commandStarted', ({ commandName, command }) => {
        if (commandName === 'find' && command.find === 'accounts') {
          const { find, filter, hint, min, max, projection, limit } = command;
          query = { find, filter, hint, min, max, projection, limit };
        }
      });
      const cases = [[user.cookie.slice('wr_session='.length), user.id], ['x'.repeat(43), undefined]] as const;
      for (const [token, expected] of cases) {
        query = undefined;
        assert.equal(await rateLimits.sessionQuotaOwner(token), expected);
        assert.ok(query);
        const { executionStats } = await database.command({ explain: query, verbosity: 'executionStats' });
        assert.equal(executionStats.totalDocsExamined, 0);
        assert.ok(executionStats.totalKeysExamined <= 1);
      }
    } finally {
      await client.close();
    }
  });

  it('applies the shared per-IP limit to unauthenticated saves before reading the body', async () => {
    const ip = '127.15.0.2';
    for (let attempt = 0; attempt < 120; ++attempt) {
      expectStatus(await call(attempt % 2 ? a : b, 'PUT', main, '', '{', {}, ip), 401, 'unauthenticated');
    }
    expectStatus(await call(a, 'PUT', main, '', '{', {}, ip), 429, 'rate_limited');
    expectStatus(await call(b, 'GET', main, '', undefined, {}, ip), 429, 'rate_limited');
    expectStatus(await call(a, 'PUT', main, '', '{', {}, '127.15.0.3'), 401, 'unauthenticated');
  });

  it('uses the frontend account queue over HTTP and recovers a lost response without a duplicate command', async (t) => {
    const user = await login(a, 'frontend');
    const vite = await createViteServer({
      configFile: false,
      envFile: false,
      define: { 'import.meta.env.VITE_API_BASE': JSON.stringify('/api') },
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      logLevel: 'error',
    });
    try {
      const api = (await vite.ssrLoadModule(
        '/src/net/accountGame.ts',
      )) as typeof import('../src/net/accountGame');
      const { AccountPlay } = (await vite.ssrLoadModule(
        '/src/app/accountPlay.ts',
      )) as typeof import('../src/app/accountPlay');
      const { cloudStore } = (await vite.ssrLoadModule(
        '/src/net/saveStore.ts',
      )) as typeof import('../src/net/saveStore');
      const fetchFromServer = globalThis.fetch;
      const actions: string[] = [];
      t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), a.address);
        assert.equal(url.origin, a.address);
        // Supply the cookie and Origin the browser would send to its own API.
        const headers = new Headers(init?.headers);
        headers.set('cookie', user.cookie);
        headers.set('origin', origin);
        const response = await fetchFromServer(url, { ...init, headers });
        if (url.pathname === '/api/game/actions') {
          actions.push(String(init?.body));
          if (actions.length === 1) {
            await response.arrayBuffer();
            throw new TypeError('Simulated lost response after commit');
          }
        }
        return response;
      });
      assert.deepEqual(await api.loadAccountGame(), { stored: null, corrupt: false });
      const revisions: number[] = [];
      const play = new AccountPlay(null, (accepted) => revisions.push(accepted.revision));
      const started = await play.send({
        start: api.startOperation({ pack: 'kanto', starter: { starterId: 'k007', trainerName: '실버' } }),
      });
      assert.ok(started.ok);
      const [acted, synced] = await Promise.all([
        play.send({ command: { type: 'toggleRepeat' } }),
        play.send({ checkpoint: true }),
      ]);
      assert.ok(acted.ok && acted.state.result?.ok);
      assert.ok(synced.ok);
      assert.deepEqual(revisions, [1, 2, 3]);
      assert.equal(actions.length, 2);
      assert.equal(actions[0], actions[1]);
      const current = (await api.loadAccountGame()).stored;
      assert.ok(current);
      assert.equal(current.gameId, started.state.gameId);
      assert.equal(current.save.repeatStage, true);
      assert.deepEqual(current.save, JSON.parse((await account(user.id)).slot.data));
      assert.deepEqual(
        (await account(user.id)).history.map((entry: History) => entry.revision),
        [1, 2],
      );
      await cloudStore.clear({ gameId: started.state.gameId, baseRevision: current.revision });
      const afterReset = await api.loadAccountGame();
      assert.equal(afterReset.stored, null);
      assert.ok(afterReset.generation);
      const restarted = await api.sendGameOperation(
        api.startOperation(
          {
            pack: 'kanto',
            starter: { starterId: 'k004', trainerName: '다시 시작' },
          },
          afterReset.generation,
        ),
      );
      assert.ok(restarted.ok);
      assert.equal(restarted.state.revision, 1);
      assert.notEqual(restarted.state.gameId, started.state.gameId);
    } finally {
      await vite.close();
    }
  });

  it('returns 503 on actual database shutdown', async () => {
    expectStatus(await call(a, 'GET', '/api/health'), 200);
    await exec('docker', ['stop', '--time', '3', container]);
    startedContainer = false; // --rm removed this container and its private database.
    expectStatus(await call(b, 'GET', '/api/health'), 503, 'unavailable');
  });
});
