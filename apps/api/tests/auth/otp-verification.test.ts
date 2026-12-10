import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { hashOtp } from '../../src/auth/crypto/otp.js';

import type { OtpRepository } from '../../src/auth/repositories/otp.repository.js';

import type { EligibilityService } from '../../src/auth/services/eligibility.service.js';

import { OtpVerificationService } from '../../src/auth/services/otp-verification.service.js';

import type { OtpVerificationDependencies } from '../../src/auth/services/otp-verification.service.js';

import { createMockStaff } from '../helpers/mock-staff-repository.js';

const EMAIL = 'faculty-test@xavier.ac.in';

const IP = '192.0.2.10';

const CODE = '012345';

const SECRET = 'a'.repeat(64);

const NOW = new Date('2026-01-01T10:00:00.000Z');

function createRepository() {
  return {
    issue: vi.fn<OtpRepository['issue']>().mockResolvedValue('issued'),

    consume: vi.fn<OtpRepository['consume']>().mockResolvedValue('consumed'),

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
  return vi.fn<OtpVerificationDependencies['checkRateLimit']>().mockResolvedValue({
    allowed: true,
  });
}

describe('OtpVerificationService', () => {
  let repository: ReturnType<typeof createRepository>;

  let eligibility: ReturnType<typeof createEligibility>;

  let checkRateLimit: ReturnType<typeof createRateLimiter>;

  let service: OtpVerificationService;

  beforeEach(() => {
    repository = createRepository();

    eligibility = createEligibility();

    checkRateLimit = createRateLimiter();

    service = new OtpVerificationService({
      repository,
      eligibility,
      checkRateLimit,
      otpSecret: SECRET,
      clock: () => NOW,
    });
  });

  it('verifies a valid faculty OTP', async () => {
    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'session',
    });
  });

  it.each(['admin', 'librarian'] as const)('requires TOTP for %s', async (role) => {
    eligibility.check.mockResolvedValue({
      eligible: true,
      staff: createMockStaff({ role }),
    });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'totp',
    });
  });

  it('normalizes the email address', async () => {
    await service.verifyCode(` ${EMAIL.toUpperCase()} `, CODE, IP);

    expect(checkRateLimit).toHaveBeenCalledWith(EMAIL, IP, NOW);

    expect(repository.consume).toHaveBeenCalledWith(
      expect.objectContaining({
        email: EMAIL,
      }),
    );
  });

  it('passes only the candidate HMAC', async () => {
    await service.verifyCode(EMAIL, CODE, IP);

    const input = repository.consume.mock.calls[0]?.[0];

    expect(input?.candidateHash).toBe(hashOtp(EMAIL, CODE, SECRET));

    expect(input).not.toHaveProperty('code');
  });

  it('binds consumption to the staff identity', async () => {
    await service.verifyCode(EMAIL, CODE, IP);

    expect(repository.consume).toHaveBeenCalledWith(
      expect.objectContaining({
        staffId: createMockStaff().id,
      }),
    );
  });

  it('passes the configured attempt limit', async () => {
    await service.verifyCode(EMAIL, CODE, IP);

    expect(repository.consume).toHaveBeenCalledWith(
      expect.objectContaining({
        maxAttempts: AUTH_CONFIG.OTP.MAX_ATTEMPTS,
        now: NOW,
      }),
    );
  });

  it('checks rate limits before eligibility', async () => {
    await service.verifyCode(EMAIL, CODE, IP);

    expect(checkRateLimit.mock.invocationCallOrder[0]).toBeLessThan(
      eligibility.check.mock.invocationCallOrder[0]!,
    );
  });

  it('rejects rate-limited requests', async () => {
    checkRateLimit.mockResolvedValue({
      allowed: false,
    });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toEqual({
      status: 'rejected',
    });

    expect(eligibility.check).not.toHaveBeenCalled();

    expect(repository.consume).not.toHaveBeenCalled();
  });

  it.each(['invalid', 'expired', 'attempts_exceeded', 'already_used', 'invalidated'] as const)(
    'generically rejects repository result %s',
    async (result) => {
      repository.consume.mockResolvedValue(result);

      await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toEqual({
        status: 'rejected',
      });

      expect(eligibility.check).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    'account_not_found',
    'account_inactive',
    'person_inactive',
    'domain_not_allowed',
    'role_domain_not_allowed',
    'invalid_role',
    'account_email_mismatch',
  ] as const)('rejects ineligible account: %s', async (reason) => {
    eligibility.check.mockResolvedValue({
      eligible: false,
      reason,
    });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toEqual({
      status: 'rejected',
    });

    expect(repository.consume).not.toHaveBeenCalled();
  });

  it('rechecks eligibility after consumption', async () => {
    await service.verifyCode(EMAIL, CODE, IP);

    expect(eligibility.check).toHaveBeenCalledTimes(2);
  });

  it('rejects an account deactivated during verification', async () => {
    eligibility.check
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff(),
      })
      .mockResolvedValueOnce({
        eligible: false,
        reason: 'account_inactive',
      });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('rejects a changed staff identity', async () => {
    eligibility.check
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff(),
      })
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff({
          id: '550e8400-e29b-41d4-a716-446655440001',
        }),
      });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('uses the latest role for the next authentication stage', async () => {
    eligibility.check
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff({
          role: 'faculty',
        }),
      })
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff({
          role: 'admin',
        }),
      });

    await expect(service.verifyCode(EMAIL, CODE, IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'totp',
      staff: {
        role: 'admin',
      },
    });
  });

  it('returns only safe staff profile fields', async () => {
    eligibility.check.mockResolvedValue({
      eligible: true,
      staff: createMockStaff({
        totpSecretEncrypted: 'synthetic-secret',
      }),
    });

    const result = await service.verifyCode(EMAIL, CODE, IP);

    expect(result.status).toBe('verified');

    if (result.status !== 'verified') {
      throw new Error('Expected verification');
    }

    expect(Object.keys(result.staff).sort()).toEqual(['email', 'fullName', 'id', 'role', 'xieId']);

    expect(result).not.toHaveProperty('token');

    expect(result).not.toHaveProperty('session');
  });

  it('fails closed on repository errors', async () => {
    repository.consume.mockRejectedValue(new Error('Synthetic database failure'));

    await expect(service.verifyCode(EMAIL, CODE, IP)).rejects.toThrow('Synthetic database failure');
  });

  it('fails closed on rate-limit errors', async () => {
    checkRateLimit.mockRejectedValue(new Error('Synthetic rate-limit failure'));

    await expect(service.verifyCode(EMAIL, CODE, IP)).rejects.toThrow(
      'Synthetic rate-limit failure',
    );

    expect(repository.consume).not.toHaveBeenCalled();
  });

  it('fails closed on eligibility errors', async () => {
    eligibility.check.mockRejectedValue(new Error('Synthetic eligibility failure'));

    await expect(service.verifyCode(EMAIL, CODE, IP)).rejects.toThrow(
      'Synthetic eligibility failure',
    );

    expect(repository.consume).not.toHaveBeenCalled();
  });

  it('fails closed if eligibility revalidation fails', async () => {
    eligibility.check
      .mockResolvedValueOnce({
        eligible: true,
        staff: createMockStaff(),
      })
      .mockRejectedValueOnce(new Error('Synthetic revalidation failure'));

    await expect(service.verifyCode(EMAIL, CODE, IP)).rejects.toThrow(
      'Synthetic revalidation failure',
    );
  });

  it('rejects malformed email addresses', async () => {
    await expect(service.verifyCode('invalid-email', CODE, IP)).rejects.toThrow();

    expect(repository.consume).not.toHaveBeenCalled();
  });

  it.each(['', '12345', '1234567', 'abcdef', '123 45', '-12345'])(
    'rejects malformed OTP %#',
    async (code) => {
      await expect(service.verifyCode(EMAIL, code, IP)).rejects.toThrow();

      expect(repository.consume).not.toHaveBeenCalled();
    },
  );

  it('rejects an invalid HMAC secret', () => {
    expect(
      () =>
        new OtpVerificationService({
          repository,
          eligibility,
          checkRateLimit,
          otpSecret: 'invalid',
        }),
    ).toThrow('Invalid OTP HMAC secret');
  });

  it('rejects an invalid clock', async () => {
    const invalidClockService = new OtpVerificationService({
      repository,
      eligibility,
      checkRateLimit,
      otpSecret: SECRET,
      clock: () => new Date('invalid'),
    });

    await expect(invalidClockService.verifyCode(EMAIL, CODE, IP)).rejects.toThrow(
      'Invalid authentication time',
    );
  });
});
