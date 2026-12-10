import { MaxKey, MinKey, type Collection, type Document } from 'mongodb';
import { hash, sessionFilter, upsertAtUniqueKey, type Account } from '../database/mongo';
import { BusinessException } from '../exception/BusinessException';
import { ErrorCode } from '../exception/ErrorCode';

export interface LimitBucket {
  _id: string;
  attempts: number[];
  expiresAt: Date;
}

const sessionQuotaIndex = { 'sessions.tokenHash': 1, 'sessions.expiresAt': 1, _id: 1 } as const;
const WINDOW_MS = 60_000;
const MAX_SAVES = 6;

// 업데이트 직전 사본과 같은 경계값으로 만료 시각 및 429를 판단한다.
function reserveAttempt(field: 'saveAttempts' | 'attempts', max: number, now: number): Document {
  return {
    $set: {
      [field]: {
        $let: {
          vars: {
            recent: {
              $filter: {
                input: { $ifNull: [`$${field}`, []] },
                as: 'at',
                cond: { $gt: ['$$at', now - WINDOW_MS] },
              },
            },
          },
          in: {
            $cond: [
              { $lt: [{ $size: '$$recent' }, max] },
              { $concatArrays: ['$$recent', [now]] },
              '$$recent',
            ],
          },
        },
      },
    },
  };
}

function checkAllowance(previous: number[], max: number, now: number) {
  const recent = previous.filter((at) => at > now - WINDOW_MS);
  if (recent.length >= max) {
    const seconds = Math.ceil((Math.min(...recent) + WINDOW_MS - now) / 1000);
    throw new BusinessException(ErrorCode.RATE_LIMITED, { retryAfter: seconds });
  }
}

export class RateLimitRepository {
  constructor(
    private readonly accounts: Collection<Account>,
    private readonly limits: Collection<LimitBucket>,
  ) {}

  async ensureIndexes(): Promise<void> {
    await Promise.all([
      this.limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.accounts.createIndex(sessionQuotaIndex),
    ]);
  }

  async sessionQuotaOwner(token: string): Promise<string | undefined> {
    const tokenHash = hash(token);
    // 한 복합 인덱스 항목은 같은 세션의 해시와 만료 시각, 계정 ID를 담는다.
    // min은 포함 경계이므로 만료 시각이 현재보다 1 ms 이상 뒤인 첫 항목만 읽는다.
    const owner = await this.accounts.findOne({}, {
      hint: sessionQuotaIndex,
      min: { 'sessions.tokenHash': tokenHash, 'sessions.expiresAt': new Date(Date.now() + 1), _id: new MinKey() },
      max: { 'sessions.tokenHash': tokenHash, 'sessions.expiresAt': new MaxKey(), _id: new MaxKey() },
      projection: { _id: 1 },
    });
    return owner?._id.toHexString();
  }

  async reserveSave(token: string): Promise<void> {
    const now = Date.now();
    const previous = await this.accounts.findOneAndUpdate(
      sessionFilter(token, now),
      [reserveAttempt('saveAttempts', MAX_SAVES, now)],
      { returnDocument: 'before', projection: { saveAttempts: 1 } },
    );
    if (!previous) throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    checkAllowance(previous.saveAttempts ?? [], MAX_SAVES, now);
  }

  async limit(key: string, max: number): Promise<void> {
    const now = Date.now();
    const previous = await upsertAtUniqueKey(() =>
      this.limits.findOneAndUpdate(
        { _id: hash(key) },
        [
          reserveAttempt('attempts', max, now),
          { $set: { expiresAt: { $toDate: { $add: [{ $max: '$attempts' }, WINDOW_MS] } } } },
        ],
        { upsert: true, returnDocument: 'before', projection: { attempts: 1 } },
      ),
    );
    checkAllowance(previous?.attempts ?? [], max, now);
  }
}
