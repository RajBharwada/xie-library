import { isIP } from 'node:net';

import { StaffProfileSchema } from '@xie-library/shared';

import { AUTH_CONFIG } from '../constants.js';
import { generateToken, hashToken } from '../crypto/tokens.js';

import type { SessionRepository } from '../repositories/session.repository.js';
import type { StaffRecord } from '../repositories/staff.repository.js';

const SESSION_LIFETIME_MS = AUTH_CONFIG.SESSION.ABSOLUTE_TIMEOUT_MS;

export interface SessionCreationInput {
  staff: StaffRecord;
  now: Date;
  ip: string | null;
  userAgent: string | null;
}

export interface CreatedStaffSession {
  token: string;
  expiresAt: Date;
}

/**
 * The repository must be bound to the authentication transaction.
 * The caller must establish eligibility and required authentication
 * factors before invoking this operation.
 *
 * The returned token must not be exposed until the transaction commits.
 */
export async function createStaffSession(
  repository: SessionRepository,
  input: SessionCreationInput,
): Promise<CreatedStaffSession> {
  const profile = StaffProfileSchema.parse({
    id: input.staff.id,
    xieId: input.staff.xieId,
    fullName: input.staff.fullName,
    email: input.staff.email,
    role: input.staff.role,
  });

  if (input.staff.isActive !== true || input.staff.personIsActive !== true) {
    throw new Error('Session account is ineligible');
  }

  if (!(input.now instanceof Date) || !Number.isFinite(input.now.getTime())) {
    throw new Error('Invalid session creation timestamp');
  }

  if (input.ip !== null && (isIP(input.ip) === 0 || input.ip.includes('%'))) {
    throw new Error('Invalid session client address');
  }

  if (
    input.userAgent !== null &&
    (typeof input.userAgent !== 'string' ||
      [...input.userAgent].length > 2048 ||
      [...input.userAgent].some((character) => {
        const code = character.charCodeAt(0);
        return code <= 31 || code === 127;
      }))
  ) {
    throw new Error('Invalid session client metadata');
  }

  const createdAt = new Date(input.now.getTime());

  const expiresAt = new Date(createdAt.getTime() + SESSION_LIFETIME_MS);

  if (!Number.isFinite(expiresAt.getTime())) {
    throw new Error('Invalid session expiration');
  }

  const token = generateToken();

  await repository.create({
    idHash: hashToken(token),
    staffId: profile.id,
    createdAt,
    lastSeen: new Date(createdAt.getTime()),
    expiresAt,
    ip: input.ip,
    userAgent: input.userAgent,
  });

  return {
    token,
    expiresAt: new Date(expiresAt.getTime()),
  };
}
