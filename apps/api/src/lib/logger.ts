import type { FastifyServerOptions } from 'fastify';

import type { Env } from '../config/env.js';

export function createLogger(env: Env): NonNullable<FastifyServerOptions['logger']> {
  if (env.NODE_ENV === 'test') {
    return false;
  }

  return {
    level: env.LOG_LEVEL,

    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-kiosk-token"]',
        'res.headers["set-cookie"]',
        'password',
        'token',
        'secret',
        'otp',
        'code',
        'totp',
        'body.password',
        'body.token',
        'body.otp',
        'body.code',
        'body.totp',
      ],
      censor: '[REDACTED]',
    },

    serializers: {
      req(request) {
        return {
          method: request.method,
          id: request.id,
        };
      },

      res(reply) {
        return {
          statusCode: reply.statusCode,
        };
      },
    },
  };
}
