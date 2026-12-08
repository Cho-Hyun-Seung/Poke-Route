import type { Db } from 'mongodb';
import type { Account } from './common/database/mongo';
import { RateLimitRepository, type LimitBucket } from './common/repository/RateLimitRepository';
import { AccountRepository } from './domain/account/repository/AccountRepository';
import { SessionRepository } from './domain/auth/repository/SessionRepository';
import { pingDatabase } from './domain/health/repository/HealthRepository';
import { SaveRepository } from './domain/save/repository/SaveRepository';
import { normalizeLegacySave } from './domain/save/service/saveValidation';

export type { GoogleProfile, User } from './domain/auth/repository/SessionRepository';
export type { StoredMain } from './domain/save/repository/SaveRepository';

export class MongoStore {
  readonly sessions: SessionRepository;
  readonly accounts: AccountRepository;
  readonly saves: SaveRepository;
  readonly rateLimits: RateLimitRepository;

  constructor(
    private readonly db: Db,
    sessionTtlDays = 30,
  ) {
    const accounts = db.collection<Account>('accounts');
    this.sessions = new SessionRepository(accounts, sessionTtlDays);
    this.accounts = new AccountRepository(accounts);
    this.saves = new SaveRepository(accounts, normalizeLegacySave);
    this.rateLimits = new RateLimitRepository(accounts, db.collection<LimitBucket>('requestLimits'));
  }

  async initialize(): Promise<void> {
    await Promise.all([
      this.sessions.ensureIndexes(),
      this.accounts.ensureIndexes(),
      this.rateLimits.ensureIndexes(),
    ]);
    await this.cleanup();
  }

  health(): Promise<void> {
    return pingDatabase(this.db);
  }

  cleanup(): Promise<void> {
    return this.sessions.cleanup();
  }
}
