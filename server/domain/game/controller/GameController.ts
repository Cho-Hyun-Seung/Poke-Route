import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiResponse } from '../../../common/dto/ApiResponse';
import type { GameService } from '../service/GameService';

export function registerGameController(app: FastifyInstance, game: GameService) {
  /**
   * POST /api/game/start — 빈 계정 슬롯에 서버가 새 모험을 만들거나 기기 기록을 한 번 승계한다.
   * @param request - requestId와 팩·파트너 선택 또는 importSave를 받는다. 초기화한 슬롯에는 조회 시 받은 generation도 필요하다.
   * @returns 서버가 발급한 gameId, 최초 revision 및 전체 진행을 반환한다.
   * @throws {BusinessException} 슬롯이 이미 있거나 승계 기회를 소진했으면 409다.
   */
  async function start(request: FastifyRequest) {
    return ApiResponse.success(await game.start(request.sessionToken, request.body));
  }

  /**
   * POST /api/game/actions — 서버의 게임을 현재 시각까지 진행한 후 플레이어의 행동을 한 번 적용한다.
   * @param request - 세션 쿠키와 gameId, baseRevision, requestId, 플레이어 명령을 받는다.
   * @returns 게임 규칙에 따른 명령 결과, 저장된 진행, 발생한 이벤트와 새 revision을 반환한다.
   * @throws {BusinessException} 형식 오류는 400, 인증 실패는 401, 오래된 모험·revision 또는 요청 ID 재사용은 409다.
   */
  async function action(request: FastifyRequest) {
    return ApiResponse.success(await game.action(request.sessionToken, request.body));
  }

  app.post('/api/game/start', { config: { access: 'game' } }, start);
  app.post('/api/game/actions', { config: { access: 'game' } }, action);
}
