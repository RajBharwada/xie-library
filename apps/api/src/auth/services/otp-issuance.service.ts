import { randomUUID } from 'node:crypto';

import { EmailSchema, RequestCodeResponseSchema } from '@xie-library/shared';

import type { RequestCodeResponse } from '@xie-library/shared';

import { AUTH_CONFIG } from '../constants.js';

import { generateOtp, hashOtp } from '../crypto/otp.js';

import type { OtpRepository } from '../repositories/otp.repository.js';

import type { Mailer } from '../../lib/mail/mailer.js';

import { createOtpEmail } from '../../lib/mail/templates/otp-email.js';

import type { EligibilityService } from './eligibility.service.js';

import type { AuthRateLimitService } from './rate-limit.service.js';

export interface OtpIssuanceDependencies {
  readonly repository: OtpRepository;

  readonly eligibility: Pick<EligibilityService, 'check'>;

  readonly rateLimiter: Pick<AuthRateLimitService, 'checkRequest'>;

  readonly mailer: Mailer;

  readonly otpSecret: string;

  readonly cooldownMs: number;

  readonly clock?: () => Date;
}

export class OtpIssuanceService {
  private readonly clock: () => Date;

  constructor(private readonly dependencies: OtpIssuanceDependencies) {
    if (!/^[a-fA-F0-9]{64}$/.test(dependencies.otpSecret)) {
      throw new Error('Invalid OTP HMAC secret');
    }

    if (
      !Number.isSafeInteger(dependencies.cooldownMs) ||
      dependencies.cooldownMs <= 0 ||
      dependencies.cooldownMs > AUTH_CONFIG.OTP.TTL_MS
    ) {
      throw new Error('Invalid OTP resend cooldown');
    }

    this.clock = dependencies.clock ?? (() => new Date());
  }

  async requestCode(email: string, ip: string): Promise<RequestCodeResponse> {
    const normalizedEmail = EmailSchema.parse(email);

    const requestTime = this.getCurrentTime();

    const rateLimit = await this.dependencies.rateLimiter.checkRequest(
      normalizedEmail,
      ip,
      requestTime,
    );

    if (!rateLimit.allowed) {
      return this.genericResponse();
    }

    const eligibility = await this.dependencies.eligibility.check(normalizedEmail);

    if (!eligibility.eligible) {
      return this.genericResponse();
    }

    const issuanceId = randomUUID();

    const code = generateOtp();

    const codeHash = hashOtp(normalizedEmail, code, this.dependencies.otpSecret);

    const message = createOtpEmail(normalizedEmail, code);

    const issuedAt = this.getCurrentTime();

    const expiresAt = new Date(issuedAt.getTime() + AUTH_CONFIG.OTP.TTL_MS);

    const result = await this.dependencies.repository.issue({
      issuanceId,
      staffId: eligibility.staff.id,
      email: normalizedEmail,
      codeHash,
      issuedAt,
      expiresAt,
      cooldownMs: this.dependencies.cooldownMs,
    });

    if (result === 'cooldown_active') {
      return this.genericResponse();
    }

    if (result !== 'issued') {
      throw new Error('Unexpected OTP issuance result');
    }

    try {
      await this.dependencies.mailer.send(message);
    } catch {
      await this.dependencies.repository.invalidateIfCurrent(
        normalizedEmail,
        issuanceId,
        this.getCurrentTime(),
      );
    }

    return this.genericResponse();
  }

  private getCurrentTime(): Date {
    const now = this.clock();

    if (!Number.isFinite(now.getTime())) {
      throw new Error('Invalid authentication time');
    }

    return new Date(now.getTime());
  }

  private genericResponse(): RequestCodeResponse {
    return RequestCodeResponseSchema.parse({
      message: 'If the account is eligible, a verification code will be sent.',
    });
  }
}
