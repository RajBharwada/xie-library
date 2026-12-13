import type { RuntimeAuthenticationFactory } from '../runtime-app.js';

import { createCoreManagement } from '../core-management/runtime-core-management.js';

import type { AuthPolicy } from '../config/auth-policy.js';
import type { SecurityEnv } from '../config/security-env.js';
import type { Mailer } from '../lib/mail/mailer.js';

import { PostgresStaffRepository } from './repositories/postgres-staff.repository.js';
import { PostgresOtpRepository } from './repositories/postgres-otp.repository.js';
import { PostgresAuthRateLimitRepository } from './repositories/postgres-rate-limit.repository.js';

import { EligibilityService } from './services/eligibility.service.js';
import { AuthRateLimitService } from './services/rate-limit.service.js';
import { OtpIssuanceService } from './services/otp-issuance.service.js';
import { AuthenticationCompletionService } from './services/authentication-completion.service.js';
import { StaffAuthenticationService } from './services/staff-authentication.service.js';

export interface RuntimeAuthenticationConfiguration {
  readonly policy: AuthPolicy;
  readonly security: SecurityEnv;
  readonly mailer: Mailer;
  readonly cooldownMs: number;
}

export function createRuntimeAuthenticationFactory(
  configuration: RuntimeAuthenticationConfiguration,
): RuntimeAuthenticationFactory {
  return (database, env) => {
    const staffRepository = new PostgresStaffRepository(database);

    const otpRepository = new PostgresOtpRepository(database);

    const rateLimiter = new AuthRateLimitService(
      new PostgresAuthRateLimitRepository(database),
      configuration.security.SESSION_SECRET,
    );

    const eligibility = new EligibilityService(staffRepository, configuration.policy);

    const sessions = new StaffAuthenticationService(database, configuration.policy);

    const issuance = new OtpIssuanceService({
      repository: otpRepository,
      eligibility,
      rateLimiter,
      mailer: configuration.mailer,
      otpSecret: configuration.security.OTP_HMAC_SECRET,
      cooldownMs: configuration.cooldownMs,
    });

    const completion = new AuthenticationCompletionService({
      database,
      policy: configuration.policy,
      otpSecret: configuration.security.OTP_HMAC_SECRET,
      encryptionKey: configuration.security.TOTP_ENC_KEY,
      checkRateLimit: (email, ip, now) => rateLimiter.checkVerification(email, ip, now),
    });

    return {
      ...createCoreManagement(database, configuration.security),
      staffAuthentication: sessions,
      staffAuthRoutes: {
        issuance,
        endpoints: {
          completion,
          sessions,
          secureCookies:
            env.NODE_ENV === 'production' || new URL(env.APP_ORIGIN).protocol === 'https:',
        },
      },
    };
  };
}
