import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiResponse } from '../../../common/dto/ApiResponse';
import type { SaveService } from '../service/SaveService';

export function registerSaveController(app: FastifyInstance, saves: SaveService) {
  /**
   * GET /api/saves/main — 현재 계정의 마지막 저장을 조회한다.
   * @param request - 세션 쿠키로 슬롯의 소유자를 식별한다.
   * @returns 200 응답의 `data`에 전체 스냅숏, gameId, revision, 저장 시각과 조회 시점의 서버 시각을 담는다.
   * @throws {BusinessException} 인증 실패는 401, 아직 저장한 슬롯이 없으면 404다.
   */
  async function readMain(request: FastifyRequest) {
    return ApiResponse.success(await saves.readMain(request.sessionToken));
  }

  /**
   * PUT /api/saves/main — 서버 시각까지 진행한 계정 게임의 체크포인트를 기록한다.
   * @param request - 본문에 requestId, gameId, baseRevision을 담는다.
   * @returns 200 응답의 `data`에 서버에서 확정한 스냅숏과 revision을 담는다.
   * @throws {BusinessException} 요청 형식 오류는 400, 세션·출처 오류는 401·403, revision·모험 불일치는 409,
   * 크기 초과는 413, 계정 쓰기 한도 초과는 429다.
   */
  async function writeMain(request: FastifyRequest) {
    return ApiResponse.success(await saves.writeMain(request.sessionToken, request.body));
  }

  /**
   * DELETE /api/saves/main — 로그인 상태를 유지하며 슬롯·이력·게임 영수증을 지우고 게스트 승계를 닫는다.
   * @param request - 세션된 계정에 게임이 있으면 본문에 현재 gameId와 baseRevision을 담는다.
   * @param reply - 초기화 완료 상태를 설정한다.
   * @returns 이미 빈 슬롯을 포함해 본문 없는 204를 반환한다.
   * @throws {BusinessException} 버전 정보 누락은 400, 세션·출처 오류는 401·403, 모험이나 revision 변경은 409다.
   */
  async function clearMain(request: FastifyRequest, reply: FastifyReply) {
    await saves.clearMain(request.sessionToken, request.body);
    return reply.code(204).send();
  }

  app.get('/api/saves/main', { config: { access: 'session' } }, readMain);
  app.put('/api/saves/main', { config: { access: 'save' } }, writeMain);
  app.delete('/api/saves/main', { config: { access: 'session' } }, clearMain);
}
