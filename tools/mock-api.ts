// 백엔드 명세서 9장: 개발용 목 서버. 메모리에만 저장한다. 프로덕션에 배포하지 않는다.
// 실행: npm run mock-api  →  VITE_API_PROXY=http://localhost:8787 npm run dev
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { saveV2Schema } from '../src/core/save';
import type { SaveData } from '../src/core/types';
import { loadPack } from './load-packs';

const PORT = Number(process.env.PORT ?? 8787);
const SKEW_MS = 5 * 60_000;
const MAX_SAVE = 64 * 1024;
const pack = loadPack('kanto');
const speciesById = new Map(pack.species.map((s) => [s.id, s]));
const itemIds = new Set(pack.items.map((i) => i.id));

interface User { id: string; displayName: string; email: string | null; avatarUrl: string | null }
interface Row { save: SaveData; revision: number; savedAt: string }
const users = new Map<string, User>();
const sessions = new Map<string, string>(); // tokenHash → userId
const saves = new Map<string, Row>();

const hash = (t: string) => createHash('sha256').update(t).digest('hex');

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const err = (res: ServerResponse, status: number, code: string, message: string, extra: object = {}) =>
  send(res, status, { error: { code, message }, ...extra });

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 128 * 1024) throw new Error('too_large');
    chunks.push(c as Buffer);
  }
  const t = Buffer.concat(chunks).toString('utf8');
  return t ? JSON.parse(t) : {};
}

function cookie(req: IncomingMessage, name: string): string | null {
  const m = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function currentUser(req: IncomingMessage): User | null {
  const t = cookie(req, 'wr_session');
  const uid = t ? sessions.get(hash(t)) : undefined;
  return uid ? (users.get(uid) ?? null) : null;
}

function checkSave(s: SaveData): string | null {
  const ids = [...s.party.filter((p): p is string => !!p), ...s.dex, ...Object.keys(s.owned), ...Object.keys(s.pity)];
  for (const id of ids) if (!speciesById.has(id)) return `없는 종 ${id}`;
  for (const id of Object.keys(s.items)) if (!itemIds.has(id)) return `없는 물건 ${id}`;
  for (const [id, owned] of Object.entries(s.owned)) {
    if (owned.itemId && !itemIds.has(owned.itemId)) return `없는 물건 ${owned.itemId}`;
    const species = speciesById.get(id)!;
    if (owned.allowedMoves?.some((move) => !species.moves.includes(move))) return `${id}의 기술 목록 오류`;
  }
  if (s.stage > s.maxStage) return 'stage > maxStage';
  const party = s.party.filter((p): p is string => !!p);
  if (new Set(party).size !== party.length) return '파티 중복';
  if (party.some((p) => !s.owned[p])) return '보유하지 않은 종이 파티에 있음';
  return null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname.replace(/\/$/, '');
  const method = req.method ?? 'GET';
  if (method !== 'GET' && req.headers['x-requested-with'] !== 'wildroute') return err(res, 403, 'csrf', 'X-Requested-With 필요');
  try {
    if (path === '/api/health') return send(res, 200, { ok: true, time: Date.now() });

    if (path === '/api/auth/dev' && method === 'POST') {
      const body = (await readJson(req)) as { name?: string };
      const name = (body.name ?? '테스터').slice(0, 30);
      let u = [...users.values()].find((x) => x.displayName === name);
      if (!u) {
        u = { id: randomUUID(), displayName: name, email: `${encodeURIComponent(name)}@example.test`, avatarUrl: null };
        users.set(u.id, u);
      }
      const token = randomBytes(32).toString('base64url');
      sessions.set(hash(token), u.id);
      return send(res, 200, { user: u }, { 'Set-Cookie': `wr_session=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=2592000` });
    }
    if (path === '/api/auth/google' && method === 'POST')
      return err(res, 401, 'invalid_token', '목 서버는 구글 토큰을 검증하지 않아요. /api/auth/dev를 쓰세요');
    if (path === '/api/auth/logout' && method === 'POST') {
      const t = cookie(req, 'wr_session');
      if (t) sessions.delete(hash(t));
      res.writeHead(204, { 'Set-Cookie': 'wr_session=; Path=/api; Max-Age=0' });
      return res.end();
    }

    const user = currentUser(req);
    if (path === '/api/auth/me') return user ? send(res, 200, { user }) : err(res, 401, 'unauthenticated', '로그인이 필요해요');
    if (!user) return err(res, 401, 'unauthenticated', '로그인이 필요해요');

    if (path === '/api/saves/main') {
      const row = saves.get(user.id);
      if (method === 'GET') return row ? send(res, 200, { ...row, serverTime: Date.now() }) : err(res, 404, 'not_found', '저장 없음');
      if (method === 'DELETE') {
        saves.delete(user.id);
        res.writeHead(204);
        return res.end();
      }
      if (method === 'PUT') {
        const body = (await readJson(req)) as { save?: unknown; baseRevision?: number | null };
        if (JSON.stringify(body.save ?? null).length > MAX_SAVE) return err(res, 413, 'too_large', '세이브가 너무 커요');
        const parsed = saveV2Schema.safeParse(body.save);
        if (!parsed.success) return err(res, 422, 'invalid_save', parsed.error.issues.map((i) => i.path.join('.')).join(', '));
        const save = parsed.data as SaveData;
        const why = checkSave(save);
        if (why) return err(res, 422, 'invalid_save', why);
        const now = Date.now();
        if (save.lastSeen > now + SKEW_MS) return err(res, 422, 'clock_skew', '기기 시계가 미래예요');
        const cur = row?.revision ?? null;
        if ((body.baseRevision ?? null) !== cur)
          return err(res, 409, 'conflict', '다른 기기에서 더 최근에 저장했어요', { current: row });
        if (row && row.save.worldStartedAt !== save.worldStartedAt)
          return err(res, 409, 'world_mismatch', '다른 세계의 세이브예요. 초기화 후 저장하세요');
        if (row && save.lastSeen < row.save.lastSeen) save.lastSeen = row.save.lastSeen;
        const next: Row = { save, revision: (cur ?? 0) + 1, savedAt: new Date(now).toISOString() };
        saves.set(user.id, next);
        return send(res, 200, { revision: next.revision, savedAt: next.savedAt, lastSeen: save.lastSeen });
      }
    }
    if (path === '/api/account' && method === 'DELETE') {
      saves.delete(user.id);
      for (const [k, v] of sessions) if (v === user.id) sessions.delete(k);
      users.delete(user.id);
      res.writeHead(204);
      return res.end();
    }
    return err(res, 404, 'not_found', '없는 경로');
  } catch (e) {
    if (e instanceof Error && e.message === 'too_large') return err(res, 413, 'too_large', '본문이 너무 커요');
    return err(res, 400, 'bad_request', '요청을 읽지 못했어요');
  }
});
server.listen(PORT, '127.0.0.1', () => console.log(`mock-api: http://127.0.0.1:${PORT}/api`));
