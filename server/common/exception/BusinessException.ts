import type { ErrorCode } from './ErrorCode';

interface ExceptionOptions {
  /** 클라이언트에 공개할 수 있는 안내 문구 */
  message?: string;
  data?: unknown;
  /** 재시도까지 남은 초 */
  retryAfter?: number;
}

export class BusinessException extends Error {
  readonly data: unknown;
  readonly retryAfter?: number;

  constructor(
    readonly errorCode: ErrorCode,
    options: ExceptionOptions = {},
  ) {
    super(options.message ?? errorCode.message);
    this.name = 'BusinessException';
    this.data = options.data ?? null;
    this.retryAfter = options.retryAfter;
  }
}
