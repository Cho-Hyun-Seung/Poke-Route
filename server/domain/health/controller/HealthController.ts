import type { FastifyInstance } from 'fastify';
import { ApiResponse } from '../../../common/dto/ApiResponse';
import type { HealthService } from '../service/HealthService';

export function registerHealthController(app: FastifyInstance, health: HealthService) {
  /**
   * GET /api/health — 인증 없이 데이터베이스 연결 상태를 확인한다.
   * @returns 연결에 성공하면 200 응답의 `data`에 `ok: true`와 현재 시각(epoch ms)을 담는다.
   * @throws {BusinessException} 저장소를 초기화하거나 연결할 수 없으면 503이다.
   */
  async function checkHealth() {
    return ApiResponse.success(await health.check());
  }

  app.get('/api/health', { config: { access: 'public' } }, checkHealth);
}
