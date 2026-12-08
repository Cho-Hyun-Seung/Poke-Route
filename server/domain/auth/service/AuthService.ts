import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';
import type { SessionRepository } from '../repository/SessionRepository';
import type { GoogleVerifier } from './googleVerifier';

export type AuthSessions = Pick<SessionRepository, 'login' | 'authenticate' | 'logout'>;

export class AuthService {
  constructor(
    private readonly sessions: AuthSessions,
    private readonly verifyGoogle: GoogleVerifier | null,
  ) {}

  requireGoogleVerifier(): GoogleVerifier {
    if (!this.verifyGoogle) throw new BusinessException(ErrorCode.UNAVAILABLE);
    return this.verifyGoogle;
  }

  async login(body: unknown, userAgent?: string) {
    const verify = this.requireGoogleVerifier();
    const credential = (body as { credential?: unknown } | null)?.credential;
    if (typeof credential !== 'string' || !credential.trim()) {
      throw new BusinessException(ErrorCode.BAD_REQUEST, { message: '구글 로그인 정보가 필요합니다' });
    }
    const profile = await verify(credential);
    return this.sessions.login(profile, userAgent);
  }

  authenticate(token: string) {
    return this.sessions.authenticate(token);
  }

  async logout(token: string) {
    if (token) await this.sessions.logout(token);
  }
}
