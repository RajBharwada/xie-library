import type { FastifyReply, FastifyRequest } from 'fastify';

import type { StaffRole } from '@xie-library/shared';

import type { StaffAuthContext, KioskAuthContext } from '../auth/types/context.js';

import { AppError } from '../lib/errors.js';

export function requireStaff(request: FastifyRequest): StaffAuthContext {
  const auth = request.auth;

  if (!auth || auth.kind === 'anonymous') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  if (auth.kind !== 'staff') {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  return auth;
}

export function requireRole(...allowedRoles: StaffRole[]) {
  if (allowedRoles.length === 0) {
    throw new Error('At least one allowed role must be specified');
  }

  return async function authorize(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const auth = requireStaff(request);

    if (!allowedRoles.includes(auth.staff.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied');
    }
  };
}

export function requireKiosk(request: FastifyRequest): KioskAuthContext {
  const auth = request.auth;

  if (!auth || auth.kind === 'anonymous') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  if (auth.kind !== 'kiosk') {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  return auth;
}

export async function requireKioskAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  requireKiosk(request);
}
