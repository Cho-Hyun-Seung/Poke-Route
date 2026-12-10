import { hash } from '../database/mongo';
import type { RateLimitRepository } from '../repository/RateLimitRepository';

export type RequestLimits = Pick<RateLimitRepository, 'limit' | 'reserveSave' | 'sessionQuotaOwner'>;
export type RequestAccess = 'public' | 'login' | 'logout' | 'session' | 'save' | 'game';

export class RateLimitService {
  constructor(private readonly limits: RequestLimits) {}

  googleLogin(ip: string) {
    return this.limits.limit('google-ip:' + hash(ip), 10);
  }

  // 한도를 예약한 뒤 인증할 토큰을 반환한다. 익명 요청은 IP 한도만 사용한다.
  async reserveRequest(ip: string, token: string, access: Exclude<RequestAccess, 'login'>) {
    const userId = token ? await this.limits.sessionQuotaOwner(token) : undefined;
    if (!userId) {
      await this.limits.limit('ip:' + hash(ip), 120);
      return;
    }
    if (access === 'save') {
      await this.limits.reserveSave(token);
    } else if (access === 'game') {
      await this.limits.limit('game:' + hash(userId), 120);
    } else {
      await this.limits.limit('session:' + hash(token), 120);
    }
    return token;
  }
}
