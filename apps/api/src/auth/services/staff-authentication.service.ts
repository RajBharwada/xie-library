import { StaffProfileSchema } from '@xie-library/shared';

import type { StaffProfile } from '@xie-library/shared';

import type { AuthPolicy } from '../../config/auth-policy.js';

import { AUTH_CONFIG } from '../constants.js';

import { hashToken, isValidToken } from '../crypto/tokens.js';

import type { AuthTransactionDatabase } from '../repositories/postgres-otp.repository.js';

import { PostgresStaffRepository } from '../repositories/postgres-staff.repository.js';

import { PostgresSessionRepository } from '../repositories/postgres-session.repository.js';

import { EligibilityService } from './eligibility.service.js';

export interface AuthenticatedStaffSession {
  readonly staff: StaffProfile;
  readonly sessionIdHash: string;
}

export class StaffAuthenticationService {
  constructor(
    private readonly database: AuthTransactionDatabase,
    private readonly policy: AuthPolicy,
  ) {}

  async authenticate(token: unknown): Promise<AuthenticatedStaffSession | null> {
    if (typeof token !== 'string' || !isValidToken(token)) {
      return null;
    }

    const sessionIdHash = hashToken(token);

    return this.database.transaction(async (transaction) => {
      const sessions = new PostgresSessionRepository(transaction);

      const observed = await sessions.findByHash(sessionIdHash);

      if (observed === null) {
        return null;
      }

      const staffRepository = new PostgresStaffRepository(transaction);

      // Follow the same staff/person-first locking
      // convention as authentication completion.
      const staff = await staffRepository.findByIdForUpdate(observed.staffId);

      if (staff === null) {
        return null;
      }

      const eligibility = await new EligibilityService(staffRepository, this.policy).check(
        staff.email,
      );

      if (!eligibility.eligible || eligibility.staff.id !== staff.id) {
        return null;
      }

      const timestamp = await transaction.query<{ now: Date }>('SELECT clock_timestamp() AS now');

      const now = timestamp.rows[0]?.now;

      if (
        timestamp.rows.length !== 1 ||
        !(now instanceof Date) ||
        !Number.isFinite(now.getTime())
      ) {
        throw new Error('Session database clock unavailable');
      }

      const idleCutoff = new Date(now.getTime() - AUTH_CONFIG.SESSION.IDLE_TIMEOUT_MS);

      if (
        observed.createdAt > now ||
        observed.expiresAt <= now ||
        observed.lastSeen <= idleCutoff
      ) {
        return null;
      }

      if (!(await sessions.touchIfValid(sessionIdHash, now, idleCutoff))) {
        return null;
      }

      return {
        staff: StaffProfileSchema.parse({
          id: staff.id,
          xieId: staff.xieId,
          fullName: staff.fullName,
          email: staff.email,
          role: staff.role,
        }),
        sessionIdHash,
      };
    });
  }

  async logout(token: unknown): Promise<void> {
    if (typeof token !== 'string' || !isValidToken(token)) {
      return;
    }

    await new PostgresSessionRepository(this.database).deleteByHash(hashToken(token));
  }
}
