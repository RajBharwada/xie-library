import {
  EmailSchema,
  OtpCodeSchema,
  TotpCodeSchema,
  StaffProfileSchema,
  requiresTotp,
} from '@xie-library/shared';

import type { StaffProfile } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import type { AuthPolicy } from '../../config/auth-policy.js';

import { AUTH_CONFIG } from '../constants.js';

import { hashOtp } from '../crypto/otp.js';

import { generateToken, hashToken, isValidToken } from '../crypto/tokens.js';

import { decryptSecret } from '../crypto/encryption.js';

import { decodeTotpSecret, verifyTotpCode } from '../crypto/totp.js';

import {
  PostgresOtpRepository,
  type AuthTransactionDatabase,
} from '../repositories/postgres-otp.repository.js';

import { PostgresStaffRepository } from '../repositories/postgres-staff.repository.js';

import { PostgresSessionRepository } from '../repositories/postgres-session.repository.js';

import { PostgresTotpRepository } from '../repositories/postgres-totp.repository.js';

import type { StaffRecord } from '../repositories/staff.repository.js';

import { EligibilityService } from './eligibility.service.js';

import { createStaffSession } from './session-creation.service.js';

import {
  revokeBrowserCredentials,
  type BrowserCredentials,
} from './browser-credentials.service.js';

export interface AuthenticationClient {
  readonly ip: string;
  readonly userAgent: string | null;
}

export type AuthenticationCompletionResult =
  | {
      readonly status: 'rejected';
    }
  | {
      readonly status: 'authenticated';
      readonly staff: StaffProfile;
      readonly sessionToken: string;
      readonly expiresAt: Date;
    }
  | {
      readonly status: 'totp_required';
      readonly challengeToken: string;
      readonly expiresAt: Date;
    };

export type TotpCompletionResult = Exclude<
  AuthenticationCompletionResult,
  { status: 'totp_required' }
>;

export interface AuthenticationCompletionDependencies {
  readonly database: AuthTransactionDatabase;
  readonly policy: AuthPolicy;
  readonly otpSecret: string;
  readonly encryptionKey: string;
  readonly checkRateLimit: (
    email: string,
    ip: string,
    now: Date,
  ) => Promise<{ readonly allowed: boolean }>;
}

/**
 * Signals a rejected authentication that must roll back
 * previously executed authentication mutations.
 */
class AuthenticationRollback extends Error {
  constructor() {
    super('Authentication rejected');
  }
}

function publicProfile(staff: StaffRecord): StaffProfile {
  return StaffProfileSchema.parse({
    id: staff.id,
    xieId: staff.xieId,
    fullName: staff.fullName,
    email: staff.email,
    role: staff.role,
  });
}

async function databaseTime(transaction: DatabaseQueryable): Promise<Date> {
  const result = await transaction.query<{ now: Date }>('SELECT clock_timestamp() AS now');

  const now = result.rows[0]?.now;

  if (result.rows.length !== 1 || !(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error('Authentication database clock unavailable');
  }

  return new Date(now.getTime());
}

/**
 * Internal authentication results contain raw opaque tokens.
 * HTTP adapters must explicitly construct public responses
 * and transport tokens exclusively through secure cookies.
 */
export class AuthenticationCompletionService {
  private readonly otp: PostgresOtpRepository;

  private readonly eligibility: EligibilityService;

  constructor(private readonly dependencies: AuthenticationCompletionDependencies) {
    if (
      !/^[a-fA-F0-9]{64}$/.test(dependencies.otpSecret) ||
      !/^[a-fA-F0-9]{64}$/.test(dependencies.encryptionKey)
    ) {
      throw new Error('Invalid authentication cryptographic configuration');
    }

    this.otp = new PostgresOtpRepository(dependencies.database);

    this.eligibility = new EligibilityService(
      new PostgresStaffRepository(dependencies.database),
      dependencies.policy,
    );
  }

  async verifyCode(
    emailInput: string,
    codeInput: string,
    client: AuthenticationClient,
    browser: BrowserCredentials = {},
  ): Promise<AuthenticationCompletionResult> {
    const email = EmailSchema.parse(emailInput);

    const code = OtpCodeSchema.parse(codeInput);

    // Rate-limit accounting is intentionally independent
    // of the authentication completion transaction.
    const rateLimit = await this.dependencies.checkRateLimit(email, client.ip, new Date());

    if (!rateLimit.allowed) {
      return { status: 'rejected' };
    }

    const initial = await this.eligibility.check(email);

    if (!initial.eligible) {
      return { status: 'rejected' };
    }

    const candidateHash = hashOtp(email, code, this.dependencies.otpSecret);

    try {
      return await this.dependencies.database.transaction(
        async (transaction): Promise<AuthenticationCompletionResult> => {
          const consumed = await this.otp.consumeInTransaction(transaction, {
            email,
            staffId: initial.staff.id,
            candidateHash,
            now: new Date(),
            maxAttempts: AUTH_CONFIG.OTP.MAX_ATTEMPTS,
          });

          // A wrong OTP may have incremented the attempt count.
          // Return normally so that failure accounting commits.
          if (consumed !== 'consumed') {
            return { status: 'rejected' };
          }

          const repository = new PostgresStaffRepository(transaction);

          // OTP consumption already holds staff/person locks.
          const staff = await repository.findByIdForUpdate(initial.staff.id);

          if (staff === null || staff.email !== email) {
            throw new AuthenticationRollback();
          }

          const current = await new EligibilityService(repository, this.dependencies.policy).check(
            email,
          );

          if (!current.eligible || current.staff.id !== staff.id) {
            throw new AuthenticationRollback();
          }

          const now = await databaseTime(transaction);

          if (requiresTotp(staff.role)) {
            if (staff.totpSecretEncrypted === null) {
              throw new AuthenticationRollback();
            }

            // Fail closed if the enrolled secret cannot be
            // decrypted using the account-bound context.
            const secret = decryptSecret(
              staff.totpSecretEncrypted,
              this.dependencies.encryptionKey,
              `staff-totp:${staff.id}`,
            );

            const decoded = decodeTotpSecret(secret);
            decoded.fill(0);

            const challengeToken = generateToken();

            await new PostgresTotpRepository(transaction).replacePending(
              staff.id,
              hashToken(challengeToken),
              now,
            );

            await revokeBrowserCredentials(transaction, browser, { challengeToken });

            return {
              status: 'totp_required',
              challengeToken,
              expiresAt: new Date(now.getTime() + AUTH_CONFIG.TOTP.CHALLENGE_TTL_MS),
            };
          }

          return this.createSession(transaction, staff, now, client, browser);
        },
      );
    } catch (error) {
      if (error instanceof AuthenticationRollback) {
        return { status: 'rejected' };
      }

      throw error;
    }
  }

  async verifyTotp(
    challengeToken: string,
    codeInput: string,
    client: AuthenticationClient,
    browser: BrowserCredentials = {},
  ): Promise<TotpCompletionResult> {
    const parsed = TotpCodeSchema.safeParse(codeInput);

    if (!parsed.success || typeof challengeToken !== 'string' || !isValidToken(challengeToken)) {
      return { status: 'rejected' };
    }

    const idHash = hashToken(challengeToken);

    return this.dependencies.database.transaction(
      async (transaction): Promise<TotpCompletionResult> => {
        const challenges = new PostgresTotpRepository(transaction);

        // Initial lookup does not lock the challenge.
        // Staff/person locks must be acquired first.
        const observed = await challenges.find(idHash);

        if (observed === null) {
          return { status: 'rejected' };
        }

        const staffRepository = new PostgresStaffRepository(transaction);

        const staff = await staffRepository.findByIdForUpdate(observed.staffId);

        if (staff === null || !requiresTotp(staff.role) || staff.totpSecretEncrypted === null) {
          return { status: 'rejected' };
        }

        const eligibility = await new EligibilityService(
          staffRepository,
          this.dependencies.policy,
        ).check(staff.email);

        if (!eligibility.eligible || eligibility.staff.id !== staff.id) {
          return { status: 'rejected' };
        }

        const challenge = await challenges.findAndLock(idHash);

        if (challenge === null || challenge.staffId !== staff.id) {
          return { status: 'rejected' };
        }

        const now = await databaseTime(transaction);

        if (
          challenge.consumedAt !== null ||
          challenge.attempts >= AUTH_CONFIG.TOTP.MAX_ATTEMPTS ||
          challenge.createdAt > now ||
          challenge.expiresAt <= now
        ) {
          return { status: 'rejected' };
        }

        const secret = decryptSecret(
          staff.totpSecretEncrypted,
          this.dependencies.encryptionKey,
          `staff-totp:${staff.id}`,
        );

        const lastUsedStep = await challenges.readLastUsedStep(staff.id);

        const verified = verifyTotpCode(secret, parsed.data, now, lastUsedStep);

        if (verified.kind !== 'verified') {
          const recorded = await challenges.recordFailure(idHash, staff.id, now);

          if (!recorded) {
            throw new Error('TOTP failure accounting rejected');
          }

          return { status: 'rejected' };
        }

        if (!(await challenges.advanceLastUsedStep(staff.id, verified.step))) {
          throw new Error('TOTP replay-state update rejected');
        }

        if (!(await challenges.consume(idHash, staff.id, now))) {
          throw new Error('TOTP challenge consumption rejected');
        }

        return this.createSession(transaction, staff, now, client, browser);
      },
    );
  }

  async revokeBrowser(credentials: BrowserCredentials): Promise<void> {
    await this.dependencies.database.transaction(async (transaction) => {
      await revokeBrowserCredentials(transaction, credentials);
    });
  }

  async cancelChallenge(token: unknown): Promise<void> {
    if (typeof token !== 'string' || !isValidToken(token)) {
      return;
    }

    await this.revokeBrowser({ challengeToken: token });
  }

  private async createSession(
    transaction: DatabaseQueryable,
    staff: StaffRecord,
    now: Date,
    client: AuthenticationClient,
    browser: BrowserCredentials,
  ): Promise<Extract<AuthenticationCompletionResult, { status: 'authenticated' }>> {
    const session = await createStaffSession(new PostgresSessionRepository(transaction), {
      staff,
      now,
      ip: client.ip,
      userAgent: client.userAgent,
    });

    await revokeBrowserCredentials(transaction, browser, { sessionToken: session.token });

    return {
      status: 'authenticated',
      staff: publicProfile(staff),
      sessionToken: session.token,
      expiresAt: session.expiresAt,
    };
  }
}
