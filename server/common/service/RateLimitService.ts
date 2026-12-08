import { createHash } from 'node:crypto';
import type { RateLimitRepository } from '../repository/RateLimitRepository';

export type RequestLimits = Pick<RateLimitRepository, 'limit' | 'reserveSave'>;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export class RateLimitService {
  constructor(private readonly limits: RequestLimits) {}

  googleLogin(ip: string) {
    return this.limits.limit('google-ip:' + digest(ip), 10);
  }

  generalRequest(ip: string, authenticatedToken?: string) {
    const key = authenticatedToken ? 'session:' + digest(authenticatedToken) : 'ip:' + digest(ip);
    return this.limits.limit(key, 120);
  }

  gameAction(userId: string) {
    return this.limits.limit('game:' + digest(userId), 120);
  }

  accountSave(token: string) {
    return this.limits.reserveSave(token);
  }
}
