import type { FastifyRequest } from 'fastify';

import { hashToken } from '../auth/crypto/tokens.js';

import { parseKioskAuthorization } from '../auth/services/kiosk-authentication.service.js';

import { requireKiosk } from '../middleware/authorization.js';
import { AppError } from '../lib/errors.js';

export interface AuthenticatedAttendanceDevice {
  readonly deviceId: string;
  readonly credentialHash: string;
}

export function requireAuthenticatedAttendanceDevice(
  request: FastifyRequest,
): AuthenticatedAttendanceDevice {
  const auth = requireKiosk(request);

  const authorizationHeaders = request.raw.rawHeaders.filter(
    (value, index) => index % 2 === 0 && value.toLowerCase() === 'authorization',
  );

  if (authorizationHeaders.length !== 1) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  const token = parseKioskAuthorization(request.headers.authorization);

  if (token === null) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  return {
    deviceId: auth.deviceId,
    credentialHash: hashToken(token),
  };
}
