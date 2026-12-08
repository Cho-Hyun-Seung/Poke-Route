import { generateKeyPairSync, sign } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { CertificateFormat } from 'google-auth-library/build/src/auth/oauth2client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { googleVerifier } from '../server/domain/auth/service/googleVerifier';

const clientId = 'game.apps.googleusercontent.com';
const verify = googleVerifier(clientId);
const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certs = { local: key.publicKey.export({ type: 'spki', format: 'pem' }).toString() };
const now = 1_800_000_000;

// Only certificate retrieval is replaced. The real SDK checks the signature, issuer and audience.
function token(claims: Record<string, unknown> = {}, signingKey = key.privateKey) {
  const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const header = encode({ alg: 'RS256', kid: 'local' });
  const body = encode({
    iss: 'accounts.google.com',
    aud: clientId,
    sub: 'user-1',
    iat: now - 1000,
    exp: now + 1000,
    name: '연구원',
    email: 'trainer@example.test',
    email_verified: true,
    ...claims,
  });
  const signed = `${header}.${body}`;
  return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), signingKey).toString('base64url')}`;
}

describe('운영 Google ID 토큰 검사', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now * 1000);
    vi.spyOn(OAuth2Client.prototype, 'getFederatedSignonCertsAsync').mockResolvedValue({
      certs,
      format: CertificateFormat.PEM,
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['accounts.google.com', 'https://accounts.google.com'])(
    '허용 발급자 %s와 서명을 확인한다',
    async (iss) => {
      expect(await verify(token({ iss, exp: now - 60 }))).toEqual({
        sub: 'user-1',
        email: 'trainer@example.test',
        emailVerified: true,
        displayName: '연구원',
        avatarUrl: null,
      });
    },
  );

  it.each([61, 301])('만료 시각을 %i초 지난 서명 토큰은 만료 응답을 낸다', async (age) => {
    await expect(verify(token({ exp: now - age }))).rejects.toMatchObject({
      errorCode: { status: 401, code: 'token_expired' },
    });
  });

  it.each([{ iss: 'https://other.example.test' }, { aud: 'another-client' }, { sub: ' ' }])(
    '필수 클레임이 일치하지 않으면 세션을 발급하지 않는다',
    async (claims) => {
      await expect(verify(token(claims))).rejects.toMatchObject({
        errorCode: { status: 401, code: 'invalid_token' },
      });
    },
  );

  it('검증 키와 다른 키로 서명된 토큰을 거절한다', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    await expect(verify(token({}, other.privateKey))).rejects.toMatchObject({
      errorCode: { status: 401, code: 'invalid_token' },
    });
  });

  it('구글 인증서 조회 장애는 내부 진단 문구 없이 503 업무 예외로 반환한다', async () => {
    vi.mocked(OAuth2Client.prototype.getFederatedSignonCertsAsync).mockRejectedValueOnce(
      new Error('Failed to retrieve verification certificates: private certificate diagnostic'),
    );
    await expect(verify(token())).rejects.toMatchObject({
      name: 'BusinessException',
      errorCode: { status: 503, code: 'unavailable' },
      message: expect.not.stringContaining('private certificate diagnostic'),
    });
  });
});
