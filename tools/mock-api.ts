// 로컬 개발 서버. 인증과 저장소는 메모리, 게임 규칙과 요청 검증은 운영 서비스와 공유한다.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { ObjectId } from 'mongodb';
import { ApiResponse } from '../server/common/dto/ApiResponse';
import { BusinessException } from '../server/common/exception/BusinessException';
import { ErrorCode } from '../server/common/exception/ErrorCode';
import type { User } from '../server/domain/auth/repository/SessionRepository';
import { GameService } from '../server/domain/game/service/GameService';
import {
  makeSlot,
  recentReceipts,
  toStored,
  type GameReceipt,
  type SaveSnapshot,
} from '../server/domain/save/repository/SaveRepository';
import { SaveService } from '../server/domain/save/service/SaveService';
import type { SaveData } from '../src/core/types';

const users = new Map<string, User>();
const sessions = new Map<string, string>();
const saves = new Map<string, SaveSnapshot>();
const attempts = new Map<string, number[]>();
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function owner(token: string) {
  const user = users.get(sessions.get(hash(token)) ?? '');
  if (!user) throw new BusinessException(ErrorCode.UNAUTHENTICATED);
  return user;
}

function snapshot(token: string): SaveSnapshot {
  const user = owner(token);
  return (
    saves.get(user.id) ?? {
      userId: new ObjectId(user.id),
      slot: null,
      gameId: null,
      generation: null,
      importUsed: false,
      receipts: [],
    }
  );
}

const repository = {
  async readForWrite(token: string) {
    return snapshot(token);
  },
  async getSave(token: string) {
    const current = snapshot(token);
    if (!current.slot || !current.gameId)
      throw new BusinessException(ErrorCode.NOT_FOUND, {
        data: current.generation ? { generation: current.generation } : null,
      });
    return toStored(current.slot, current.gameId);
  },
  async commitIfUnchanged(
    token: string,
    observed: SaveSnapshot,
    data: SaveData,
    savedAt: Date,
    gameId: string,
    receipt?: GameReceipt,
  ) {
    const current = snapshot(token);
    if (current.generation !== observed.generation || current.slot?.writeId !== observed.slot?.writeId)
      return false;
    saves.set(current.userId.toHexString(), {
      ...current,
      gameId,
      importUsed: true,
      slot: makeSlot(data, (current.slot?.revision ?? 0) + 1, savedAt),
      receipts: receipt ? recentReceipts(current.receipts, receipt) : current.receipts,
    });
    return true;
  },
  async clearSave(token: string, observed: SaveSnapshot) {
    const current = snapshot(token);
    if (current.generation !== observed.generation || current.slot?.writeId !== observed.slot?.writeId)
      return false;
    saves.set(current.userId.toHexString(), {
      ...current,
      slot: null,
      gameId: null,
      receipts: [],
      generation: randomUUID(),
      importUsed: true,
    });
    return true;
  },
};
const game = new GameService(repository);
const saveService = new SaveService(repository, game);

function limit(key: string, max: number) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((at) => at > now - 60_000);
  if (recent.length >= max) {
    throw new BusinessException(ErrorCode.RATE_LIMITED, {
      retryAfter: Math.ceil((Math.min(...recent) + 60_000 - now) / 1000),
    });
  }
  attempts.set(key, [...recent, now]);
}

async function readJson(request: IncomingMessage, optional = false): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 128 * 1024) throw new BusinessException(ErrorCode.TOO_LARGE);
    chunks.push(chunk);
  }
  if (optional && size === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BusinessException(ErrorCode.BAD_REQUEST);
  }
}

function json(res: ServerResponse, status: number, body: ApiResponse<unknown>) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

export const mockApi = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  const route = req.method + ' ' + path;
  const token = (req.headers.cookie ?? '').match(/(?:^|;\s*)wr_session=([\w-]+)/)?.[1] ?? '';
  const success = (data: unknown) => json(res, 200, ApiResponse.success(data));
  const noContent = () => {
    res.writeHead(204);
    res.end();
  };
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'wildroute')
      throw new BusinessException(ErrorCode.CSRF);
    if (route === 'GET /api/health') return success({ ok: true, time: Date.now() });
    /** POST /api/auth/dev — 개발 이름으로 로컬 테스트 계정에 로그인한다. */
    if (route === 'POST /api/auth/dev') {
      const body = (await readJson(req)) as { name?: unknown } | null;
      if (typeof body !== 'object' || !body || (body.name !== undefined && typeof body.name !== 'string'))
        throw new BusinessException(ErrorCode.BAD_REQUEST);
      const name = String(body.name ?? '테스터').slice(0, 30);
      let user = [...users.values()].find((p) => p.displayName === name);
      if (!user) {
        user = {
          id: new ObjectId().toHexString(),
          displayName: name,
          email: `${encodeURIComponent(name)}@example.test`,
          avatarUrl: null,
        };
        users.set(user.id, user);
      }
      const fresh = randomBytes(32).toString('base64url');
      sessions.set(hash(fresh), user.id);
      res.setHeader('Set-Cookie', `wr_session=${fresh}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=2592000`);
      return success({ user });
    }
    if (route === 'POST /api/auth/google') throw new BusinessException(ErrorCode.INVALID_TOKEN);
    if (route === 'POST /api/auth/logout') {
      sessions.delete(hash(token));
      res.setHeader('Set-Cookie', 'wr_session=; Path=/api; Max-Age=0');
      return noContent();
    }
    const user = owner(token);
    switch (route) {
      case 'GET /api/auth/me':
        return success({ user });
      case 'GET /api/saves/main':
        return success(await saveService.readMain(token));
      case 'PUT /api/saves/main':
        limit('save:' + user.id, 6);
        return success(await game.checkpoint(token, await readJson(req)));
      case 'POST /api/game/start':
      case 'POST /api/game/actions':
        limit('game:' + user.id, 120);
        return success(
          await (path.endsWith('/start')
            ? game.start(token, await readJson(req))
            : game.action(token, await readJson(req))),
        );
      case 'DELETE /api/saves/main':
        await saveService.clearMain(token, await readJson(req, true));
        return noContent();
      case 'DELETE /api/account':
        saves.delete(user.id);
        users.delete(user.id);
        attempts.delete('save:' + user.id);
        attempts.delete('game:' + user.id);
        for (const [key, id] of sessions) if (id === user.id) sessions.delete(key);
        res.setHeader('Set-Cookie', 'wr_session=; Path=/api; Max-Age=0');
        return noContent();
      default:
        throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  } catch (cause) {
    const error =
      cause instanceof BusinessException ? cause : new BusinessException(ErrorCode.INTERNAL_ERROR);
    if (error.retryAfter !== undefined) res.setHeader('Retry-After', error.retryAfter);
    json(res, error.errorCode.status, ApiResponse.failure(error.errorCode.code, error.message, error.data));
  }
});
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT ?? 8787);
  mockApi.listen(port, '127.0.0.1', () => console.log(`mock-api: http://127.0.0.1:${port}/api`));
}
