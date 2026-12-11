import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { hashOtp } from '../../src/auth/crypto/otp.js';

import { EligibilityService } from '../../src/auth/services/eligibility.service.js';

import { AuthRateLimitService } from '../../src/auth/services/rate-limit.service.js';

import { OtpIssuanceService } from '../../src/auth/services/otp-issuance.service.js';

import { OtpVerificationService } from '../../src/auth/services/otp-verification.service.js';

import { loadAuthPolicy } from '../../src/config/auth-policy.js';

import { InMemoryOtpRepository } from '../helpers/in-memory-otp-repository.js';

import { InMemoryRateLimitRepository } from '../helpers/in-memory-rate-limit-repository.js';

import { createMockStaff, createMockStaffRepository } from '../helpers/mock-staff-repository.js';

import { createMockMailer } from '../helpers/mock-mailer.js';

const EMAIL = 'faculty-test@xavier.ac.in';

const IP = '192.0.2.10';

const SECRET = 'a'.repeat(64);

const RATE_SECRET = 'b'.repeat(64);

const START = Date.parse('2026-01-01T10:00:00.000Z');

const CONFIG = AUTH_CONFIG.OTP;

const GENERIC_RESPONSE = {
  message: 'If the account is eligible, a verification code will be sent.',
};

describe('OTP service integration', () => {
  let currentTime: number;

  let repository: InMemoryOtpRepository;

  let rateRepository: InMemoryRateLimitRepository;

  let staffRepository: ReturnType<typeof createMockStaffRepository>;

  let mailer: ReturnType<typeof createMockMailer>;

  let rateLimiter: AuthRateLimitService;

  let issuance: OtpIssuanceService;

  let verification: OtpVerificationService;

  function advance(milliseconds: number): void {
    currentTime += milliseconds;
  }

  function clock(): Date {
    return new Date(currentTime);
  }

  function deliveredCode(index = 0): string {
    const message = mailer.send.mock.calls[index]?.[0];

    if (!message) {
      throw new Error('Missing test email');
    }

    const match = /Your verification code is: ([0-9]{6})/.exec(message.text);

    if (!match?.[1]) {
      throw new Error('Missing verification code');
    }

    return match[1];
  }

  function incorrectCode(code: string): string {
    return code === '000000' ? '111111' : '000000';
  }

  beforeEach(() => {
    currentTime = START;

    repository = new InMemoryOtpRepository();

    rateRepository = new InMemoryRateLimitRepository();

    staffRepository = createMockStaffRepository(createMockStaff());

    mailer = createMockMailer();

    const eligibility = new EligibilityService(staffRepository, loadAuthPolicy({}));

    rateLimiter = new AuthRateLimitService(rateRepository, RATE_SECRET);

    issuance = new OtpIssuanceService({
      repository,
      eligibility,
      rateLimiter,
      mailer,
      otpSecret: SECRET,
      cooldownMs: CONFIG.RESEND_COOLDOWN_MS,
      clock,
    });

    verification = new OtpVerificationService({
      repository,
      eligibility,
      checkRateLimit: (email, ip, now) => rateLimiter.checkVerification(email, ip, now),
      otpSecret: SECRET,
      clock,
    });
  });

  it('completes faculty email verification', async () => {
    await expect(issuance.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    const code = deliveredCode();

    await expect(verification.verifyCode(EMAIL, code, IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'session',
      staff: {
        email: EMAIL,
        role: 'faculty',
      },
    });

    expect(repository.inspect(EMAIL)?.used).toBe(true);
  });

  it.each(['admin', 'librarian'] as const)('requires TOTP for %s', async (role) => {
    staffRepository.findByEmail.mockResolvedValue(createMockStaff({ role }));

    await issuance.requestCode(EMAIL, IP);

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'totp',
      staff: { role },
    });
  });

  it('stores the HMAC instead of the plaintext OTP', async () => {
    await issuance.requestCode(EMAIL, IP);

    const code = deliveredCode();

    const record = repository.inspect(EMAIL);

    expect(record?.codeHash).toBe(hashOtp(EMAIL, code, SECRET));

    expect(record?.codeHash).not.toBe(code);

    expect(record).not.toHaveProperty('code');

    expect(record).not.toHaveProperty('otp');
  });

  it('normalizes email throughout the lifecycle', async () => {
    await issuance.requestCode(` ${EMAIL.toUpperCase()} `, IP);

    expect(mailer.send.mock.calls[0]?.[0].to).toBe(EMAIL);

    await expect(
      verification.verifyCode(EMAIL.toUpperCase(), deliveredCode(), IP),
    ).resolves.toMatchObject({
      status: 'verified',
    });
  });

  it('rejects replay of a consumed OTP', async () => {
    await issuance.requestCode(EMAIL, IP);

    const code = deliveredCode();

    await verification.verifyCode(EMAIL, code, IP);

    await expect(verification.verifyCode(EMAIL, code, IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('rejects an incorrect OTP and increments attempts', async () => {
    await issuance.requestCode(EMAIL, IP);

    await expect(
      verification.verifyCode(EMAIL, incorrectCode(deliveredCode()), IP),
    ).resolves.toEqual({
      status: 'rejected',
    });

    expect(repository.inspect(EMAIL)?.attempts).toBe(1);
  });

  it('blocks a correct OTP after five incorrect attempts', async () => {
    await issuance.requestCode(EMAIL, IP);

    const code = deliveredCode();

    for (let i = 0; i < CONFIG.MAX_ATTEMPTS; i++) {
      await verification.verifyCode(EMAIL, incorrectCode(code), IP);
    }

    await expect(verification.verifyCode(EMAIL, code, IP)).resolves.toEqual({
      status: 'rejected',
    });

    expect(repository.inspect(EMAIL)?.attempts).toBe(CONFIG.MAX_ATTEMPTS);
  });

  it('accepts an OTP immediately before expiry', async () => {
    await issuance.requestCode(EMAIL, IP);

    advance(CONFIG.TTL_MS - 1);

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toMatchObject({
      status: 'verified',
    });
  });

  it('rejects an OTP exactly at expiry', async () => {
    await issuance.requestCode(EMAIL, IP);

    advance(CONFIG.TTL_MS);

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('rejects an OTP after expiry', async () => {
    await issuance.requestCode(EMAIL, IP);

    advance(CONFIG.TTL_MS + 1);

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('does not send another email during cooldown', async () => {
    await issuance.requestCode(EMAIL, IP);

    const original = repository.inspect(EMAIL)?.issuanceId;

    advance(CONFIG.RESEND_COOLDOWN_MS - 1);

    await expect(issuance.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(mailer.send).toHaveBeenCalledTimes(1);

    expect(repository.inspect(EMAIL)?.issuanceId).toBe(original);
  });

  it('replaces the issuance at the cooldown boundary', async () => {
    await issuance.requestCode(EMAIL, IP);

    const original = repository.inspect(EMAIL)?.issuanceId;

    advance(CONFIG.RESEND_COOLDOWN_MS);

    await issuance.requestCode(EMAIL, IP);

    expect(mailer.send).toHaveBeenCalledTimes(2);

    expect(repository.inspect(EMAIL)?.issuanceId).not.toBe(original);

    const replacementCode = deliveredCode(1);

    expect(repository.inspect(EMAIL)?.codeHash).toBe(hashOtp(EMAIL, replacementCode, SECRET));

    await expect(verification.verifyCode(EMAIL, replacementCode, IP)).resolves.toMatchObject({
      status: 'verified',
    });
  });

  it('enforces the hourly email issuance limit', async () => {
    for (let i = 0; i < CONFIG.MAX_REQUESTS_PER_EMAIL; i++) {
      await issuance.requestCode(EMAIL, IP);

      advance(CONFIG.RESEND_COOLDOWN_MS);
    }

    await expect(issuance.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(mailer.send).toHaveBeenCalledTimes(CONFIG.MAX_REQUESTS_PER_EMAIL);
  });

  it('enforces the IP request limit across email addresses', async () => {
    for (let i = 0; i < CONFIG.MAX_REQUESTS_PER_IP; i++) {
      await issuance.requestCode(`unknown-${i}@xavier.ac.in`, IP);
    }

    await issuance.requestCode(EMAIL, IP);

    expect(mailer.send).not.toHaveBeenCalled();

    expect(repository.inspect(EMAIL)).toBeNull();
  });

  it('counts email-blocked requests against the IP allowance', async () => {
    for (let i = 0; i < CONFIG.MAX_REQUESTS_PER_IP; i++) {
      await issuance.requestCode(EMAIL, IP);
    }

    const secondEmail = 'second-test@xavier.ac.in';

    staffRepository.findByEmail.mockResolvedValue(
      createMockStaff({
        email: secondEmail,
      }),
    );

    await issuance.requestCode(secondEmail, IP);

    expect(repository.inspect(secondEmail)).toBeNull();

    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('preserves the verification limit across resends', async () => {
    await issuance.requestCode(EMAIL, IP);

    const firstCode = deliveredCode();

    for (let i = 0; i < CONFIG.MAX_ATTEMPTS; i++) {
      await verification.verifyCode(EMAIL, incorrectCode(firstCode), IP);
    }

    advance(CONFIG.RESEND_COOLDOWN_MS);

    await issuance.requestCode(EMAIL, IP);

    const secondCode = deliveredCode(1);

    for (let i = 0; i < CONFIG.MAX_VERIFICATIONS_PER_EMAIL - CONFIG.MAX_ATTEMPTS; i++) {
      await verification.verifyCode(EMAIL, incorrectCode(secondCode), IP);
    }

    advance(CONFIG.RESEND_COOLDOWN_MS);

    await issuance.requestCode(EMAIL, IP);

    expect(repository.inspect(EMAIL)?.attempts).toBe(0);

    await expect(verification.verifyCode(EMAIL, deliveredCode(2), IP)).resolves.toEqual({
      status: 'rejected',
    });

    expect(repository.inspect(EMAIL)?.attempts).toBe(0);

    expect(repository.inspect(EMAIL)?.used).toBe(false);
  });

  it('allows issuance after the rolling window expires', async () => {
    for (let i = 0; i < CONFIG.MAX_REQUESTS_PER_EMAIL; i++) {
      await issuance.requestCode(EMAIL, IP);
    }

    advance(CONFIG.RATE_LIMIT_WINDOW_MS);

    await issuance.requestCode(EMAIL, IP);

    expect(mailer.send).toHaveBeenCalledTimes(2);
  });

  it('returns the same response for an unknown account', async () => {
    staffRepository.findByEmail.mockResolvedValue(null);

    await expect(issuance.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(mailer.send).not.toHaveBeenCalled();

    expect(repository.inspect(EMAIL)).toBeNull();
  });

  it.each([{ isActive: false }, { personIsActive: false }])(
    'rejects verification after account deactivation: %j',
    async (overrides) => {
      await issuance.requestCode(EMAIL, IP);

      staffRepository.findByEmail.mockResolvedValue(createMockStaff(overrides));

      await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toEqual({
        status: 'rejected',
      });

      expect(repository.inspect(EMAIL)?.used).toBe(false);
    },
  );

  it('enforces a role change between issuance and verification', async () => {
    await issuance.requestCode(EMAIL, IP);

    staffRepository.findByEmail.mockResolvedValue(
      createMockStaff({
        role: 'admin',
      }),
    );

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toMatchObject({
      status: 'verified',
      nextStep: 'totp',
      staff: {
        role: 'admin',
      },
    });
  });

  it('invalidates an OTP when email delivery fails', async () => {
    mailer.send.mockRejectedValueOnce(new Error('Synthetic SMTP failure'));

    await expect(issuance.requestCode(EMAIL, IP)).resolves.toEqual(GENERIC_RESPONSE);

    expect(repository.inspect(EMAIL)?.invalidatedAt).toEqual(clock());

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).resolves.toEqual({
      status: 'rejected',
    });
  });

  it('protects a replacement against delayed SMTP failure', async () => {
    let rejectDelivery!: (reason: Error) => void;

    let notifyStarted!: () => void;

    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });

    const delayedDelivery = new Promise<void>((_resolve, reject) => {
      rejectDelivery = reject;
    });

    mailer.send.mockImplementationOnce(() => {
      notifyStarted();

      return delayedDelivery;
    });

    const firstRequest = issuance.requestCode(EMAIL, IP);

    await started;

    const firstId = repository.inspect(EMAIL)?.issuanceId;

    advance(CONFIG.RESEND_COOLDOWN_MS);

    await issuance.requestCode(EMAIL, IP);

    const replacement = repository.inspect(EMAIL);

    expect(replacement?.issuanceId).not.toBe(firstId);

    rejectDelivery(new Error('Delayed SMTP failure'));

    await expect(firstRequest).resolves.toEqual(GENERIC_RESPONSE);

    expect(repository.inspect(EMAIL)?.invalidatedAt).toBeNull();

    expect(repository.inspect(EMAIL)?.issuanceId).toBe(replacement?.issuanceId);

    await expect(verification.verifyCode(EMAIL, deliveredCode(1), IP)).resolves.toMatchObject({
      status: 'verified',
    });
  });

  it('sends only one email for competing issuance requests', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => issuance.requestCode(EMAIL, IP)),
    );

    expect(results).toHaveLength(20);

    for (const result of results) {
      expect(result).toEqual(GENERIC_RESPONSE);
    }

    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('verifies only one competing consumption request', async () => {
    await issuance.requestCode(EMAIL, IP);

    const code = deliveredCode();

    const results = await Promise.all(
      Array.from({ length: 20 }, () => verification.verifyCode(EMAIL, code, IP)),
    );

    expect(results.filter((result) => result.status === 'verified')).toHaveLength(1);

    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(19);
  });

  it('fails closed when the OTP repository is unavailable', async () => {
    await issuance.requestCode(EMAIL, IP);

    vi.spyOn(repository, 'consume').mockRejectedValueOnce(new Error('Synthetic database failure'));

    await expect(verification.verifyCode(EMAIL, deliveredCode(), IP)).rejects.toThrow(
      'Synthetic database failure',
    );

    expect(repository.inspect(EMAIL)?.used).toBe(false);
  });

  it('fails closed when rate-limit persistence is unavailable', async () => {
    vi.spyOn(rateRepository, 'consume').mockRejectedValueOnce(
      new Error('Synthetic rate-limit failure'),
    );

    await expect(issuance.requestCode(EMAIL, IP)).rejects.toThrow('Synthetic rate-limit failure');

    expect(mailer.send).not.toHaveBeenCalled();

    expect(repository.inspect(EMAIL)).toBeNull();
  });

  it('does not return session credentials after OTP verification', async () => {
    await issuance.requestCode(EMAIL, IP);

    const result = await verification.verifyCode(EMAIL, deliveredCode(), IP);

    expect(result.status).toBe('verified');

    expect(result).not.toHaveProperty('token');

    expect(result).not.toHaveProperty('session');

    expect(result).not.toHaveProperty('cookie');

    expect(result).not.toHaveProperty('codeHash');
  });
});
