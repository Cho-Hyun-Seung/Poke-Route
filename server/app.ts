import { randomUUID } from 'node:crypto';
import { fastifyCookie } from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, { LogController } from 'fastify';
import { BusinessException } from './common/exception/BusinessException';
import { ErrorCode } from './common/exception/ErrorCode';
import { registerExceptionHandler, sendFailure } from './common/exception/globalExceptionHandler';
import { registerRequestHooks } from './common/http/requestHooks';
import { RateLimitService, type RequestLimits } from './common/service/RateLimitService';
import type { Config } from './config';
import { registerAccountController } from './domain/account/controller/AccountController';
import type { AccountRepository } from './domain/account/repository/AccountRepository';
import { AccountService } from './domain/account/service/AccountService';
import { registerAuthController } from './domain/auth/controller/AuthController';
import { AuthService, type AuthSessions } from './domain/auth/service/AuthService';
import { googleVerifier, type GoogleVerifier } from './domain/auth/service/googleVerifier';
import { registerHealthController } from './domain/health/controller/HealthController';
import { GameService } from './domain/game/service/GameService';
import { registerGameController } from './domain/game/controller/GameController';
import { HealthService } from './domain/health/service/HealthService';
import { registerSaveController } from './domain/save/controller/SaveController';
import { SaveService, type MainSaveRepository } from './domain/save/service/SaveService';

interface AppOptions {
  store: {
    sessions: AuthSessions;
    accounts: Pick<AccountRepository, 'deleteAccount'>;
    saves: MainSaveRepository;
    rateLimits: RequestLimits;
    health(): Promise<void>;
  };
  config: Config;
  verifyGoogle?: GoogleVerifier;
  ensureReady?: () => Promise<void>;
  logger?: boolean;
}

export function buildApp({ store, config, verifyGoogle, ensureReady, logger = false }: AppOptions) {
  const app = Fastify({
    logger,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Only our completion hook logs route templates and status, never raw paths or exceptions.
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: config.trustProxyHops ? (_address, hop) => hop < config.trustProxyHops : false,
    bodyLimit: 128 * 1024,
    requestTimeout: 30000,
    exposeHeadRoutes: false,
    frameworkErrors: (_error, _request, reply) => {
      reply.header('Cache-Control', 'no-store');
      sendFailure(reply, new BusinessException(ErrorCode.BAD_REQUEST));
    },
  });
  app.register(fastifyCookie, { hook: false });
  // The per-instance burst ceiling runs before the shared database-backed quotas.
  app.register(fastifyRateLimit, { global: false, max: 240, timeWindow: 1000, keyGenerator: (request) => request.ip });
  app.removeContentTypeParser('text/plain');
  registerExceptionHandler(app);

  const verify = verifyGoogle ?? (config.googleClientId ? googleVerifier(config.googleClientId) : null);
  const auth = new AuthService(store.sessions, verify);
  registerRequestHooks(app, config, auth, new RateLimitService(store.rateLimits), ensureReady);
  registerAuthController(app, auth, config);
  registerAccountController(app, new AccountService(store.accounts), config);
  const game = new GameService(store.saves);
  registerGameController(app, game);
  registerSaveController(app, new SaveService(store.saves, game));
  registerHealthController(app, new HealthService(() => store.health()));
  return app;
}
