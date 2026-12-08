import type { FastifyReply } from 'fastify';
import type { Config } from '../../config';

export function setSessionCookie(reply: FastifyReply, config: Config, token: string) {
  reply.setCookie('wr_session', token, {
    path: '/api',
    httpOnly: true,
    secure: config.secure,
    sameSite: config.sameSite,
    maxAge: token ? config.sessionTtlDays * 86400 : 0,
  });
}
