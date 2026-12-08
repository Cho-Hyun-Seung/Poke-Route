import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { setSessionCookie } from '../../../common/http/sessionCookie';
import type { Config } from '../../../config';
import type { AccountService } from '../service/AccountService';

export function registerAccountController(app: FastifyInstance, accounts: AccountService, config: Config) {
  /**
   * DELETE /api/account — 로그인한 계정의 모든 세션을 폐기하고 슬롯과 저장 이력을 삭제한다.
   * @param request - 세션 쿠키로 삭제할 계정을 식별한다.
   * @param reply - 현재 기기에 남은 세션 쿠키를 만료시킨다.
   * @returns 삭제를 반영하면 본문 없는 204를 반환한다.
   * @throws {BusinessException} 세션이 유효하지 않으면 401, 출처 검사가 실패하면 403이다.
   */
  async function deleteAccount(request: FastifyRequest, reply: FastifyReply) {
    await accounts.deleteAccount(request.sessionToken);
    setSessionCookie(reply, config, '');
    return reply.code(204).send();
  }

  app.delete('/api/account', { config: { access: 'session' } }, deleteAccount);
}
