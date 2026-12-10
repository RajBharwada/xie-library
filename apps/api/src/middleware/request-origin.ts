import type { FastifyReply, FastifyRequest } from 'fastify';

import { isAllowedOrigin, parseAppOrigin } from '../config/origin-policy.js';

import { AppError } from '../lib/errors.js';

export function requireTrustedOrigin(configuredOrigin: string) {
  const allowedOrigin = parseAppOrigin(configuredOrigin);

  return async function validateOrigin(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const origin = request.headers.origin;

    if (!isAllowedOrigin(origin, allowedOrigin)) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed');
    }
  };
}
