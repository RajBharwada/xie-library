import { EmailSchema, OtpCodeSchema, StaffProfileSchema, requiresTotp } from '@xie-library/shared';

import type { StaffProfile } from '@xie-library/shared';

import { AUTH_CONFIG } from '../constants.js';

import { hashOtp } from '../crypto/otp.js';

import type { OtpRepository } from '../repositories/otp.repository.js';

import type { EligibilityService } from './eligibility.service.js';

export type OtpVerificationResult =
  | {
      readonly status: 'rejected';
    }
  | {
      readonly status: 'verified';
      readonly staff: StaffProfile;
      readonly nextStep: 'session' | 'totp';
    };

export interface OtpVerificationDependencies {
  readonly repository: OtpRepository;

  readonly eligibility: Pick<EligibilityService, 'check'>;

  readonly checkRateLimit: (
    email: string,
    ip: string,
    now: Date,
  ) => Promise<{
    readonly allowed: boolean;
  }>;

  readonly otpSecret: string;

  readonly clock?: () => Date;
}

export class OtpVerificationService {
  private readonly clock: () => Date;

  constructor(private readonly dependencies: OtpVerificationDependencies) {
    if (!/^[a-fA-F0-9]{64}$/.test(dependencies.otpSecret)) {
      throw new Error('Invalid OTP HMAC secret');
    }

    this.clock = dependencies.clock ?? (() => new Date());
  }

  async verifyCode(email: string, code: string, ip: string): Promise<OtpVerificationResult> {
    const normalizedEmail = EmailSchema.parse(email);

    const validatedCode = OtpCodeSchema.parse(code);

    const requestTime = this.getCurrentTime();

    const rateLimit = await this.dependencies.checkRateLimit(normalizedEmail, ip, requestTime);

    if (!rateLimit.allowed) {
      return { status: 'rejected' };
    }

    const eligibility = await this.dependencies.eligibility.check(normalizedEmail);

    if (!eligibility.eligible) {
      return { status: 'rejected' };
    }

    const candidateHash = hashOtp(normalizedEmail, validatedCode, this.dependencies.otpSecret);

    const result = await this.dependencies.repository.consume({
      staffId: eligibility.staff.id,
      email: normalizedEmail,
      candidateHash,
      now: this.getCurrentTime(),
      maxAttempts: AUTH_CONFIG.OTP.MAX_ATTEMPTS,
    });

    if (result !== 'consumed') {
      return { status: 'rejected' };
    }

    const currentEligibility = await this.dependencies.eligibility.check(normalizedEmail);

    if (!currentEligibility.eligible || currentEligibility.staff.id !== eligibility.staff.id) {
      return { status: 'rejected' };
    }

    const staff = StaffProfileSchema.parse({
      id: currentEligibility.staff.id,
      xieId: currentEligibility.staff.xieId,
      fullName: currentEligibility.staff.fullName,
      email: currentEligibility.staff.email,
      role: currentEligibility.staff.role,
    });

    return {
      status: 'verified',
      staff,
      nextStep: requiresTotp(staff.role) ? 'totp' : 'session',
    };
  }

  private getCurrentTime(): Date {
    const now = this.clock();

    if (!Number.isFinite(now.getTime())) {
      throw new Error('Invalid authentication time');
    }

    return new Date(now.getTime());
  }
}
