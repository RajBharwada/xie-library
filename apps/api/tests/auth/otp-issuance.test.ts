import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { hashOtp } from '../../src/auth/crypto/otp.js';

import type { OtpRepository } from '../../src/auth/repositories/otp.repository.js';

import type { EligibilityService } from '../../src/auth/services/eligibility.service.js';

import type { AuthRateLimitService } from '../../src/auth/services/rate-limit.service.js';

import { OtpIssuanceService } from '../../src/auth/services/otp-issuance.service.js';

import { MailDeliveryError } from '../../src/lib/mail/mailer.js';

import { createMockMailer } from '../helpers/mock-mailer.js';

import { createMockStaff } from '../helpers/mock-staff-repository.js';

const EMAIL = 'faculty-test@xavier.ac.in';

const IP = '192.0.2.10';

const SECRET = 'a'.repeat(64);

const NOW = new Date('2026-01-01T10:00:00.000Z');

const COOLDOWN_MS = 60_000;

const GENERIC_RESPONSE = {
  message: 'If the account is eligible, a verification code will be sent.',
};

function createRepository() {
  return {
    issue: vi.fn<OtpRepository['issue']>().mockResolvedValue('issued'),

    consume: vi.fn<OtpRepository['consume']>().mockResolvedValue('invalid'),

    invalidateIfCurrent: vi.fn<OtpRepository['invalidateIfCurrent']>().mockResolvedValue(true),

    deleteExpired: vi.fn<OtpRepository['deleteExpired']>().mockResolvedValue(0),
  } satisfies OtpRepository;
}

function createEligibility() {
  return {
    check: vi.fn<EligibilityService['check']>().mockResolvedValue({
      eligible: true,
      staff: createMockStaff(),
    }),
  };
}

function createRateLimiter() {
  return {
    checkRequest: vi.fn<AuthRateLimitService['checkRequest']>().mockResolvedValue({
      allowed: true,
      retryAfterMs: 0,
    }),
  };
}

describe('OtpIssuanceService', () => {
  let repository: ReturnType<typeof createRepository>;

  let eligibility: ReturnType<typeof createEligibility>;

  let rateLimiter: ReturnType<typeof createRateLimiter>;

  let mailer: ReturnType<typeof createMockMailer>;

  let service: OtpIssuanceService;

  beforeEach(() => {
    repository = createRepository();

    eligibility = createEligibility();

    rateLimiter = createRateLimiter();

    mailer = createMockMailer();

    service = new OtpIssuanceService({
      repository,
      eligibility,
      rateLimiter,
      mailer,
      otpSecret: SECRET,
      cooldownMs: COOLDOWN_MS,
      clock: () => NOW,
    });
  });

  it('returns the generic response', async () => {
    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);
  });

  it('issues exactly one OTP', async () => {
    await service.requestCode(EMAIL, IP);

    expect(repository.issue).toHaveBeenCalledTimes(1);
  });

  it('sends exactly one verification email', async () => {
    await service.requestCode(EMAIL, IP);

    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('normalizes email addresses', async () => {
    await service.requestCode(` ${EMAIL.toUpperCase()} `, IP);

    expect(eligibility.check).toHaveBeenCalledWith(EMAIL);

    expect(repository.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        email: EMAIL,
      }),
    );
  });

  it('binds the OTP to the eligible staff ID', async () => {
    await service.requestCode(EMAIL, IP);

    expect(repository.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        staffId: createMockStaff().id,
      }),
    );
  });

  it('generates a valid issuance UUID', async () => {
    await service.requestCode(EMAIL, IP);

    const input = repository.issue.mock.calls[0]?.[0];

    expect(input?.issuanceId).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
  });

  it('stores the HMAC of the delivered code', async () => {
    await service.requestCode(EMAIL, IP);

    const input = repository.issue.mock.calls[0]?.[0];

    const message = mailer.send.mock.calls[0]?.[0];

    const code = message?.text.match(/Your verification code is: ([0-9]{6})/)?.[1];

    expect(code).toBeDefined();

    if (!code) {
      throw new Error('Missing test OTP');
    }

    expect(input?.codeHash).toBe(hashOtp(EMAIL, code, SECRET));

    expect(input?.codeHash).not.toBe(code);

    expect(input).not.toHaveProperty('code');
  });

  it('sets the correct expiry time', async () => {
    await service.requestCode(EMAIL, IP);

    expect(repository.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        issuedAt: NOW,

        expiresAt: new Date(NOW.getTime() + AUTH_CONFIG.OTP.TTL_MS),

        cooldownMs: COOLDOWN_MS,
      }),
    );
  });

  it('checks rate limits before eligibility', async () => {
    await service.requestCode(EMAIL, IP);

    expect(rateLimiter.checkRequest.mock.invocationCallOrder[0]).toBeLessThan(
      eligibility.check.mock.invocationCallOrder[0]!,
    );
  });

  it('persists the OTP before sending email', async () => {
    await service.requestCode(EMAIL, IP);

    expect(repository.issue.mock.invocationCallOrder[0]).toBeLessThan(
      mailer.send.mock.invocationCallOrder[0]!,
    );
  });

  it('blocks rate-limited requests', async () => {
    rateLimiter.checkRequest.mockResolvedValue({
      allowed: false,
      retryAfterMs: 60_000,
    });

    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(eligibility.check).not.toHaveBeenCalled();

    expect(repository.issue).not.toHaveBeenCalled();

    expect(mailer.send).not.toHaveBeenCalled();
  });

  it.each([
    'account_not_found',
    'account_inactive',
    'person_inactive',
    'domain_not_allowed',
    'role_domain_not_allowed',
    'invalid_role',
    'account_email_mismatch',
  ] as const)('returns a generic response for %s', async (reason) => {
    eligibility.check.mockResolvedValue({
      eligible: false,
      reason,
    });

    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(repository.issue).not.toHaveBeenCalled();

    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('does not send during the resend cooldown', async () => {
    repository.issue.mockResolvedValue('cooldown_active');

    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('invalidates the matching OTP after SMTP failure', async () => {
    mailer.send.mockRejectedValue(new MailDeliveryError());

    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    const input = repository.issue.mock.calls[0]?.[0];

    expect(repository.invalidateIfCurrent).toHaveBeenCalledWith(EMAIL, input?.issuanceId, NOW);
  });

  it('accepts conditional invalidation returning false', async () => {
    mailer.send.mockRejectedValue(new MailDeliveryError());

    repository.invalidateIfCurrent.mockResolvedValue(false);

    await expect(service.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);
  });

  it('does not invalidate successfully delivered OTPs', async () => {
    await service.requestCode(EMAIL, IP);

    expect(repository.invalidateIfCurrent).not.toHaveBeenCalled();
  });

  it('fails closed on repository errors', async () => {
    repository.issue.mockRejectedValue(new Error('Synthetic database failure'));

    await expect(service.requestCode(EMAIL, IP)).rejects.toThrow('Synthetic database failure');

    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('fails closed when invalidation fails', async () => {
    mailer.send.mockRejectedValue(new MailDeliveryError());

    repository.invalidateIfCurrent.mockRejectedValue(new Error('Synthetic invalidation failure'));

    await expect(service.requestCode(EMAIL, IP)).rejects.toThrow('Synthetic invalidation failure');
  });

  it('fails closed on eligibility errors', async () => {
    eligibility.check.mockRejectedValue(new Error('Synthetic eligibility failure'));

    await expect(service.requestCode(EMAIL, IP)).rejects.toThrow('Synthetic eligibility failure');

    expect(repository.issue).not.toHaveBeenCalled();
  });

  it('fails closed on rate-limit errors', async () => {
    rateLimiter.checkRequest.mockRejectedValue(new Error('Synthetic rate-limit failure'));

    await expect(service.requestCode(EMAIL, IP)).rejects.toThrow('Synthetic rate-limit failure');

    expect(eligibility.check).not.toHaveBeenCalled();
  });

  it('rejects invalid email addresses', async () => {
    await expect(service.requestCode('invalid-email', IP)).rejects.toThrow();

    expect(repository.issue).not.toHaveBeenCalled();
  });

  it('rejects invalid OTP secrets', () => {
    expect(
      () =>
        new OtpIssuanceService({
          repository,
          eligibility,
          rateLimiter,
          mailer,
          otpSecret: 'invalid',
          cooldownMs: COOLDOWN_MS,
        }),
    ).toThrow('Invalid OTP HMAC secret');
  });

  it.each([0, -1, 1.5, Number.NaN, AUTH_CONFIG.OTP.TTL_MS + 1])(
    'rejects invalid cooldown %#',
    (cooldownMs) => {
      expect(
        () =>
          new OtpIssuanceService({
            repository,
            eligibility,
            rateLimiter,
            mailer,
            otpSecret: SECRET,
            cooldownMs,
          }),
      ).toThrow('Invalid OTP resend cooldown');
    },
  );

  it('rejects an invalid clock value', async () => {
    const invalidClockService = new OtpIssuanceService({
      repository,
      eligibility,
      rateLimiter,
      mailer,
      otpSecret: SECRET,
      cooldownMs: COOLDOWN_MS,
      clock: () => new Date('invalid'),
    });

    await expect(invalidClockService.requestCode(EMAIL, IP)).rejects.toThrow(
      'Invalid authentication time',
    );
  });
});
