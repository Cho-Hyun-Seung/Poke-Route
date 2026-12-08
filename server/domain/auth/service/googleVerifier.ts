import { OAuth2Client, type LoginTicket } from 'google-auth-library';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';
import type { GoogleProfile } from '../repository/SessionRepository';

const invalid = () => new BusinessException(ErrorCode.INVALID_TOKEN);
const expired = () => new BusinessException(ErrorCode.TOKEN_EXPIRED);

export type GoogleVerifier = (credential: string) => Promise<GoogleProfile>;

export function googleVerifier(clientId: string): GoogleVerifier {
  const client = new OAuth2Client({ clientId, transporterOptions: { timeout: 5000 } });
  return async (credential) => {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) throw invalid();
    let ticket: LoginTicket;
    try {
      ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
    } catch (cause) {
      // The SDK includes JWTs and claims in validation errors. Never propagate those messages.
      if (
        cause instanceof Error &&
        cause.message.startsWith('Failed to retrieve verification certificates:')
      ) {
        throw new BusinessException(ErrorCode.UNAVAILABLE, {
          message: '구글 인증 서비스를 이용할 수 없습니다',
        });
      }
      if (cause instanceof Error && cause.message.startsWith('Token used too late,')) throw expired();
      throw invalid();
    }
    const payload = ticket.getPayload();
    if (
      !payload ||
      payload.aud !== clientId ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss) ||
      typeof payload.sub !== 'string' ||
      !payload.sub.trim() ||
      !Number.isFinite(payload.exp)
    )
      throw invalid();
    // The library allows five minutes of skew. The game accepts at most sixty seconds.
    if (Date.now() / 1000 > payload.exp + 60) throw expired();
    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : null,
      emailVerified: payload.email_verified === true,
      displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : '트레이너',
      avatarUrl:
        typeof payload.picture === 'string' && payload.picture.startsWith('https://')
          ? payload.picture
          : null,
    };
  };
}
