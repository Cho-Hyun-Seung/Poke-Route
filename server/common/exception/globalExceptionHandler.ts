import type { FastifyInstance, FastifyReply } from 'fastify';
import { MongoError } from 'mongodb';
import { ApiResponse } from '../dto/ApiResponse';
import { BusinessException } from './BusinessException';
import { ErrorCode } from './ErrorCode';

export function sendFailure(reply: FastifyReply, error: BusinessException) {
  if (error.retryAfter !== undefined) reply.header('Retry-After', error.retryAfter);
  return reply
    .code(error.errorCode.status)
    .send(ApiResponse.failure(error.errorCode.code, error.message, error.data));
}

function publicException(error: unknown): BusinessException {
  if (error instanceof BusinessException) return error;
  if (error instanceof MongoError) return new BusinessException(ErrorCode.UNAVAILABLE);
  const status = (error as { statusCode?: number } | null)?.statusCode;
  if (status === 413) return new BusinessException(ErrorCode.TOO_LARGE);
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new BusinessException(ErrorCode.BAD_REQUEST);
  }
  return new BusinessException(ErrorCode.INTERNAL_ERROR);
}

/** 업무·DB·HTTP 오류를 동일한 응답으로 변환하고 내부 오류 메시지는 서버 경계에 둔다. */
export function registerExceptionHandler(app: FastifyInstance) {
  app.setErrorHandler((error, _request, reply) => sendFailure(reply, publicException(error)));
  app.setNotFoundHandler((_request, reply) => sendFailure(reply, new BusinessException(ErrorCode.NOT_FOUND)));
}
