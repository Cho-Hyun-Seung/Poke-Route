import type { Collection } from 'mongodb';
import { DAY, sessionFilter, type Account } from '../../../common/database/mongo';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';

export class AccountRepository {
  constructor(private readonly accounts: Collection<Account>) {}

  async ensureIndexes(): Promise<void> {
    await this.accounts.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
  }

  async deleteAccount(token: string): Promise<void> {
    const now = Date.now();
    const result = await this.accounts.updateOne(sessionFilter(token, now), {
      $set: {
        sessions: [],
        history: [],
        saveAttempts: [],
        deletedAt: new Date(now),
        purgeAt: new Date(now + 30 * DAY),
      },
      $unset: {
        googleSub: '',
        email: '',
        emailVerified: '',
        displayName: '',
        avatarUrl: '',
        slot: '',
        legacySlot: '',
        gameId: '',
        gameGeneration: '',
        importUsed: '',
        gameReceipts: '',
        createdAt: '',
        lastLoginAt: '',
      },
    });
    if (!result.matchedCount) throw new BusinessException(ErrorCode.UNAUTHENTICATED);
  }
}
