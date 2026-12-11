import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../../config';
import type { User } from '../../domain/auth/repository/SessionRepository';
import type { AuthService } from '../../domain/auth/service/AuthService';
import { BusinessException } from '../exception/BusinessException';
import { ErrorCode } from '../exception/ErrorCode';
import type { RateLimitService, RequestAccess } from '../service/RateLimitService';
import { setSessionCookie } from './sessionCookie';

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RequestAccess;
  }
  interface FastifyRequest {
    sessionToken: string;
    sessionUser: User | null;
  }
}

function setSecurityHeaders(request: FastifyRequest, reply: FastifyReply, config: Config) {
  reply.headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    Vary: 'Origin',
  });
  if (config.secure) reply.header('Strict-Transport-Security', 'max-age=31536000');
  if (request.headers.origin === config.origin) {
    reply.headers({
      'Access-Control-Allow-Origin': config.origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Expose-Headers': 'Retry-After',
    });
  }
}

function checkOrigin(request: FastifyRequest, config: Config) {
  const changesState = ['POST', 'PUT', 'DELETE'].includes(request.method);
  if (changesState && request.headers['x-requested-with'] !== 'wildroute') {
    throw new BusinessException(ErrorCode.CSRF);
  }
  const origin = request.headers.origin;
  if ((changesState || request.method === 'OPTIONS') && origin !== undefined && origin !== config.origin) {
    throw new BusinessException(ErrorCode.CSRF);
  }
}

export function registerRequestHooks(
  app: FastifyInstance,
  config: Config,
  auth: AuthService,
  limits: RateLimitService,
  ensureReady?: () => Promise<void>,
) {
  let checkIngress: ReturnType<FastifyInstance['createRateLimit']>;
  app.addHook('onReady', async () => {
    checkIngress = app.createRateLimit();
  });
  app.decorateRequest('sessionToken', '');
  app.decorateRequest('sessionUser', null);
  app.addHook('onRequest', async (request, reply) => {
    setSecurityHeaders(request, reply, config);
    const access = request.routeOptions.config?.access;
    if (!access) return;
    checkOrigin(request, config);
    const ingress = await checkIngress(request);
    if (!ingress.isAllowed && ingress.isExceeded) {
      throw new BusinessException(ErrorCode.RATE_LIMITED, { retryAfter: ingress.ttlInSeconds });
    }
    if (access === 'login') auth.requireGoogleVerifier();
    if (ensureReady) {
      try {
        await ensureReady();
      } catch {
        throw new BusinessException(ErrorCode.UNAVAILABLE);
      }
    }
    if (access === 'login') return limits.googleLogin(request.ip);

    const cookie = app.parseCookie(request.headers.cookie ?? '').wr_session;
    const candidate = cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie) ? cookie : '';
    const token = await limits.reserveRequest(request.ip, candidate, access);
    if (token) {
      const session = await auth.authenticate(token);
      if (session) {
        request.sessionToken = token;
        request.sessionUser = session.user;
        if (session.renewed) setSessionCookie(reply, config, token);
      }
    }
    if ((access === 'session' || access === 'save' || access === 'game') && !request.sessionUser) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  });

  app.addHook('onResponse', async (request, reply) => {
    const fields = {
      method: request.method,
      route: request.routeOptions.url ?? 'unknown',
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    };
    if (reply.statusCode >= 500) request.log.error(fields, 'API request');
    else request.log.info(fields, 'API request');
  });

  /**
   * OPTIONS /api/* — 브라우저의 CORS 사전 요청에 응답한다.
   * @param _request - 앞선 출처 검사를 통과한 요청이다.
   * @param reply - 허용하는 메서드와 Content-Type, X-Requested-With 헤더를 안내한다.
   * @returns 본문 없는 204를 반환한다.
   * @throws {BusinessException} 허용되지 않은 출처의 사전 요청에는 403을 반환한다.
   */
  async function preflight(_request: FastifyRequest, reply: FastifyReply) {
    return reply
      .headers({
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
      })
      .code(204)
      .send();
  }
  app.options('/api/*', { config: { access: 'public' } }, preflight);
}
