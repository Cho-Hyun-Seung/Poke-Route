import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';

export class HealthService {
  constructor(private readonly ping: () => Promise<void>) {}

  async check() {
    try {
      await this.ping();
    } catch {
      throw new BusinessException(ErrorCode.UNAVAILABLE);
    }
    return { ok: true, time: Date.now() };
  }
}
