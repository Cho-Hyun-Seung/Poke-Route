import type { ApiResponse } from '../../server/common/dto/ApiResponse';

const BASE = (import.meta.env.VITE_API_BASE ?? '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public data: unknown,
    public retryAfterMs?: number,
  ) {
    super(`${status} ${code}`);
  }
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const delay = Number(value) * 1000;
    return Number.isSafeInteger(delay) ? delay : undefined;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toUTCString() !== value) return undefined;
  return Math.max(0, date.getTime() - Date.now());
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('X-Requested-With', 'wildroute');
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers, body, credentials: 'include' });
  } catch (e) {
    throw new ApiError(0, 'network', e);
  }
  if (res.status === 204) return undefined as T;
  const payload: ApiResponse<T> | null = await res.json().catch(() => null);
  if (!res.ok) {
    const error = payload?.success === false ? payload : null;
    throw new ApiError(
      res.status,
      error?.errorCode ?? 'http_error',
      error?.data,
      retryAfterMs(res.headers.get('Retry-After')),
    );
  }
  if (payload?.success !== true || !('data' in payload)) {
    throw new ApiError(res.status, 'invalid_response', null);
  }
  return payload.data;
}
