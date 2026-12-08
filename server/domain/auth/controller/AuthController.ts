import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiResponse } from '../../../common/dto/ApiResponse';
import { setSessionCookie } from '../../../common/http/sessionCookie';
import type { Config } from '../../../config';
import type { AuthService } from '../service/AuthService';

export function registerAuthController(app: FastifyInstance, auth: AuthService, config: Config) {
  /**
   * POST /api/auth/google — 검증한 구글 계정으로 로그인한다.
   * @param request - 본문의 `credential`은 Google Identity Services가 발급한 ID 토큰이다.
   * @param reply - 새 세션 토큰을 HttpOnly 쿠키 `wr_session`에 담는다.
   * @returns 200 응답의 `data.user`에 로그인한 사용자 정보를 담는다.
   * @throws {BusinessException} 입력 누락은 400, 토큰 무효·만료는 401, 출처 오류는 403,
   * 로그인 요청 한도 초과는 429, 인증 서비스를 이용할 수 없으면 503이다.
   */
  async function login(request: FastifyRequest, reply: FastifyReply) {
    const { user, token } = await auth.login(request.body, request.headers['user-agent']);
    setSessionCookie(reply, config, token);
    return ApiResponse.success({ user });
  }

  /**
   * GET /api/auth/me — 현재 세션에 연결된 사용자를 조회한다.
   * @param request - 세션 쿠키에서 확인한 사용자 정보를 사용한다.
   * @returns 200 응답의 `data.user`에 사용자 ID와 표시 이름, 이메일, 프로필 이미지 주소를 담는다.
   * @throws {BusinessException} 세션이 없거나 만료됐으면 401이다.
   */
  async function currentUser(request: FastifyRequest) {
    return ApiResponse.success({ user: request.sessionUser });
  }

  /**
   * POST /api/auth/logout — 현재 기기의 로그인 세션을 폐기한다.
   * @param request - 쿠키가 있으면 해당 세션을 폐기한다.
   * @param reply - 요청한 기기의 `wr_session` 쿠키를 만료시킨다.
   * @returns 이미 로그아웃한 기기를 포함해 본문 없는 204를 반환한다.
   * @throws {BusinessException} 출처 또는 요청 확인 헤더 검사가 실패하면 403이다.
   */
  async function logout(request: FastifyRequest, reply: FastifyReply) {
    await auth.logout(request.sessionToken);
    setSessionCookie(reply, config, '');
    return reply.code(204).send();
  }

  app.post('/api/auth/google', { config: { access: 'login' } }, login);
  app.get('/api/auth/me', { config: { access: 'session' } }, currentUser);
  app.post('/api/auth/logout', { config: { access: 'logout' } }, logout);
}
