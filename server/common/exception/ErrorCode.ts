/** 공개 오류 코드와 기본 안내 문구, HTTP 상태를 함께 정의한다. */
export const ErrorCode = {
  BAD_REQUEST: { code: 'bad_request', status: 400, message: '요청 형식이 올바르지 않습니다' },
  UNAUTHENTICATED: { code: 'unauthenticated', status: 401, message: '로그인이 필요합니다' },
  INVALID_TOKEN: { code: 'invalid_token', status: 401, message: '유효한 구글 로그인 정보가 아닙니다' },
  TOKEN_EXPIRED: { code: 'token_expired', status: 401, message: '구글 로그인 정보가 만료되었습니다' },
  CSRF: { code: 'csrf', status: 403, message: '허용되지 않은 요청 출처입니다' },
  NOT_FOUND: { code: 'not_found', status: 404, message: '요청한 항목이 없습니다' },
  CONFLICT: { code: 'conflict', status: 409, message: '다른 기기에서 저장 기록을 변경했어요' },
  IMPORT_UNAVAILABLE: {
    code: 'import_unavailable',
    status: 409,
    message: '이 계정은 기기 기록 승계를 이미 사용했어요',
  },
  REQUEST_ID_REUSED: {
    code: 'request_id_reused',
    status: 409,
    message: '같은 요청 ID에 다른 내용이 전달됐어요',
  },
  WORLD_MISMATCH: {
    code: 'world_mismatch',
    status: 409,
    message: '계정에 다른 모험이 저장되어 있어요. 계정 기록을 다시 열어 주세요',
  },
  TOO_LARGE: { code: 'too_large', status: 413, message: '요청 본문이 너무 큽니다' },
  INVALID_SAVE: { code: 'invalid_save', status: 422, message: '저장 데이터가 올바르지 않습니다' },
  CLOCK_SKEW: { code: 'clock_skew', status: 422, message: '기기 시계가 미래예요' },
  RATE_LIMITED: { code: 'rate_limited', status: 429, message: '잠시 후 다시 시도해 주세요' },
  INTERNAL_ERROR: { code: 'internal_error', status: 500, message: '요청을 처리할 수 없습니다' },
  UNAVAILABLE: { code: 'unavailable', status: 503, message: '현재 서비스를 이용할 수 없습니다' },
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
