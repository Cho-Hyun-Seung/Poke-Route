import { readFileSync } from 'node:fs';

function integer(value: string | undefined, fallback: number, name: string, min: number, max: number) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`Invalid ${name}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const origin = new URL(env.APP_ORIGIN ?? 'http://localhost:8080');
  if (
    !['https:', 'http:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  )
    throw new Error('Invalid APP_ORIGIN');
  if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
    throw new Error('APP_ORIGIN requires HTTPS outside localhost');
  }
  const secure = origin.protocol === 'https:' || env.NODE_ENV === 'production';
  const sameSite = env.COOKIE_SAME_SITE?.toLowerCase() ?? 'lax';
  if ((sameSite !== 'lax' && sameSite !== 'none') || (sameSite === 'none' && !secure)) {
    throw new Error('Invalid COOKIE_SAME_SITE');
  }
  const mongoUri = env.MONGODB_URI_FILE
    ? readFileSync(env.MONGODB_URI_FILE, 'utf8').trim()
    : (env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/wildroute');
  if (!mongoUri) throw new Error('Empty MongoDB connection configuration');
  return {
    origin: origin.origin,
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() ?? '',
    secure,
    sameSite: sameSite as 'lax' | 'none',
    mongoUri,
    host: env.HOST ?? '0.0.0.0',
    port: integer(env.PORT, 8787, 'PORT', 1, 65535),
    sessionTtlDays: integer(env.SESSION_TTL_DAYS, 30, 'SESSION_TTL_DAYS', 1, 100000),
    trustProxyHops: integer(env.TRUST_PROXY_HOPS, 0, 'TRUST_PROXY_HOPS', 0, 255),
  };
}

export type Config = ReturnType<typeof loadConfig>;
