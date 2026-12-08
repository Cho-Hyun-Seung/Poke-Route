import { randomBytes } from 'node:crypto';
import type { Collection } from 'mongodb';
import {
  DAY,
  hash,
  sessionFilter,
  upsertAtUniqueKey,
  type Account,
  type Session,
} from '../../../common/database/mongo';

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string;
  avatarUrl: string | null;
}

export interface User {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

const userProjection = { displayName: 1, email: 1, avatarUrl: 1 };

function toUser(account: Account): User {
  return {
    id: account._id.toHexString(),
    displayName: account.displayName!,
    email: account.email ?? null,
    avatarUrl: account.avatarUrl ?? null,
  };
}

export class SessionRepository {
  constructor(
    private readonly accounts: Collection<Account>,
    private readonly sessionTtlDays: number,
  ) {}

  async ensureIndexes(): Promise<void> {
    await Promise.all([
      this.accounts.createIndex(
        { googleSub: 1 },
        { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } },
      ),
      this.accounts.createIndex(
        { 'sessions.tokenHash': 1 },
        { unique: true, partialFilterExpression: { 'sessions.tokenHash': { $type: 'string' } } },
      ),
    ]);
  }

  async cleanup(): Promise<void> {
    const now = new Date(Date.now());
    await this.accounts.updateMany(
      { 'sessions.expiresAt': { $lte: now } },
      { $pull: { sessions: { expiresAt: { $lte: now } } } },
    );
  }

  async login(profile: GoogleProfile, userAgent = ''): Promise<{ user: User; token: string }> {
    const now = new Date(Date.now());
    const token = randomBytes(32).toString('base64url');
    const session: Session = {
      tokenHash: hash(token),
      createdAt: now,
      lastUsedAt: now,
      expiresAt: new Date(now.getTime() + this.sessionTtlDays * DAY),
      userAgent: userAgent.slice(0, 512),
    };
    const active = {
      $filter: { input: { $ifNull: ['$sessions', []] }, as: 's', cond: { $gt: ['$$s.expiresAt', now] } },
    };
    const account = await upsertAtUniqueKey(() =>
      this.accounts.findOneAndUpdate(
        { googleSub: profile.sub },
        [
          {
            $set: {
              googleSub: { $literal: profile.sub },
              email: { $literal: profile.email },
              emailVerified: profile.emailVerified,
              displayName: { $literal: profile.displayName },
              avatarUrl: { $literal: profile.avatarUrl },
              createdAt: { $ifNull: ['$createdAt', now] },
              lastLoginAt: now,
              sessions: { $slice: [{ $concatArrays: [active, { $literal: [session] }] }, -10] },
              history: { $ifNull: ['$history', []] },
              saveAttempts: { $ifNull: ['$saveAttempts', []] },
            },
          },
        ],
        { upsert: true, returnDocument: 'after', projection: userProjection },
      ),
    );
    return { user: toUser(account!), token };
  }

  async authenticate(token: string): Promise<{ user: User; renewed: boolean } | null> {
    if (!token) return null;
    const now = Date.now();
    const valid = sessionFilter(token, now);
    const renewed = await this.accounts.findOneAndUpdate(
      {
        sessions: { $elemMatch: { ...valid.sessions.$elemMatch, lastUsedAt: { $lte: new Date(now - DAY) } } },
      },
      {
        $set: {
          'sessions.$.lastUsedAt': new Date(now),
          'sessions.$.expiresAt': new Date(now + this.sessionTtlDays * DAY),
        },
      },
      { returnDocument: 'after', projection: userProjection },
    );
    if (renewed) return { user: toUser(renewed), renewed: true };
    const account = await this.accounts.findOne(valid, { projection: userProjection });
    return account ? { user: toUser(account), renewed: false } : null;
  }

  async logout(token: string): Promise<void> {
    if (!token) return;
    const tokenHash = hash(token);
    await this.accounts.updateOne(
      { 'sessions.tokenHash': tokenHash },
      { $pull: { sessions: { tokenHash } } },
    );
  }
}
