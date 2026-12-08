import { createHash } from 'node:crypto';
import { MongoServerError, type ObjectId } from 'mongodb';
import type { CommandResult, GameEvent, OfflineReport } from '../../../src/core/types';

export interface GameReceipt {
  requestId: string;
  requestHash: string;
  gameId: string;
  revision: number;
  result?: CommandResult;
  report?: OfflineReport;
  events?: GameEvent[];
}

export interface Session {
  tokenHash: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  userAgent: string;
}

export interface Slot {
  writeId?: string;
  revision: number;
  savedAt: Date;
  data: string;
  dataVersion: number;
  worldStartedAt: number;
  lastSeen: number;
  stage: number;
  dexCount: number;
  playMs: number;
}

export interface Account {
  _id: ObjectId;
  googleSub?: string;
  displayName?: string;
  email?: string | null;
  emailVerified?: boolean;
  avatarUrl?: string | null;
  createdAt?: Date;
  lastLoginAt?: Date;
  sessions: Session[];
  slot?: Slot | null;
  /** 서버 권위 도입 전의 원본 한 건. 이관 도중 원래 JSON·메타데이터를 잃지 않게 별도로 보관한다. */
  legacySlot?: Slot;
  gameId?: string | null;
  /** 슬롯 삭제 전 관찰한 빈 상태와 삭제 후의 빈 상태를 구분한다. */
  gameGeneration?: string | null;
  importUsed?: boolean;
  gameReceipts?: GameReceipt[];
  history: Slot[];
  saveAttempts?: number[];
  deletedAt?: Date;
  purgeAt?: Date;
}

export const DAY = 86_400_000;
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export function sessionFilter(token: string, now = Date.now()) {
  return { sessions: { $elemMatch: { tokenHash: hash(token), expiresAt: { $gt: new Date(now) } } } };
}

// 같은 키의 첫 upsert가 겹쳐 한 요청이 unique index에서 진 경우, 같은 문서에 다시 적용한다.
export async function upsertAtUniqueKey<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    return write();
  }
}
