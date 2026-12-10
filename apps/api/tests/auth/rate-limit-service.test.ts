import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { AuthRateLimitService } from '../../src/auth/services/rate-limit.service.js';

import { InMemoryRateLimitRepository } from '../helpers/in-memory-rate-limit-repository.js';

const SECRET = 'a'.repeat(64);
const EMAIL = 'faculty-test@xavier.ac.in';
const IP = '192.0.2.10';
const NOW = new Date('2026-01-01T10:00:00.000Z');

describe('AuthRateLimitService', () => {
  let repository: InMemoryRateLimitRepository;
  let service: AuthRateLimitService;

  beforeEach(() => {
    repository = new InMemoryRateLimitRepository();

    service = new AuthRateLimitService(repository, SECRET);
  });

  it('allows an initial OTP request', async () => {
    await expect(service.checkRequest(EMAIL, IP, NOW)).resolves.toEqual({
      allowed: true,
      retryAfterMs: 0,
    });
  });

  it('enforces the email issuance limit', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      expect((await service.checkRequest(EMAIL, IP, NOW)).allowed).toBe(true);
    }

    expect((await service.checkRequest(EMAIL, IP, NOW)).allowed).toBe(false);
  });

  it('enforces the IP issuance limit across emails', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_IP; i++) {
      expect((await service.checkRequest(`test-${i}@example.com`, IP, NOW)).allowed).toBe(true);
    }

    expect((await service.checkRequest('another@example.com', IP, NOW)).allowed).toBe(false);
  });

  it('enforces email limits across different IP addresses', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      await service.checkRequest(EMAIL, `192.0.2.${i + 1}`, NOW);
    }

    expect((await service.checkRequest(EMAIL, '192.0.2.100', NOW)).allowed).toBe(false);
  });

  it('normalizes email identifiers', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      await service.checkRequest(EMAIL, IP, NOW);
    }

    expect((await service.checkRequest(` ${EMAIL.toUpperCase()} `, IP, NOW)).allowed).toBe(false);
  });

  it('enforces the aggregate email verification limit', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_VERIFICATIONS_PER_EMAIL; i++) {
      expect((await service.checkVerification(EMAIL, IP, NOW)).allowed).toBe(true);
    }

    expect((await service.checkVerification(EMAIL, IP, NOW)).allowed).toBe(false);
  });

  it('enforces the aggregate IP verification limit', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_VERIFICATIONS_PER_IP; i++) {
      expect((await service.checkVerification(`test-${i}@example.com`, IP, NOW)).allowed).toBe(
        true,
      );
    }

    expect((await service.checkVerification('another@example.com', IP, NOW)).allowed).toBe(false);
  });

  it('keeps issuance and verification counters separate', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      await service.checkRequest(EMAIL, IP, NOW);
    }

    expect((await service.checkRequest(EMAIL, IP, NOW)).allowed).toBe(false);

    expect((await service.checkVerification(EMAIL, IP, NOW)).allowed).toBe(true);
  });

  it('allows requests after the rolling window expires', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      await service.checkRequest(EMAIL, IP, NOW);
    }

    const later = new Date(NOW.getTime() + AUTH_CONFIG.OTP.RATE_LIMIT_WINDOW_MS);

    expect((await service.checkRequest(EMAIL, IP, later)).allowed).toBe(true);
  });

  it('returns the remaining retry interval', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL; i++) {
      await service.checkRequest(EMAIL, IP, NOW);
    }

    const result = await service.checkRequest(EMAIL, IP, NOW);

    expect(result.retryAfterMs).toBe(AUTH_CONFIG.OTP.RATE_LIMIT_WINDOW_MS);
  });

  it('charges IP allowance even when email is blocked', async () => {
    for (let i = 0; i < AUTH_CONFIG.OTP.MAX_REQUESTS_PER_IP; i++) {
      await service.checkRequest(EMAIL, IP, NOW);
    }

    expect((await service.checkRequest('different@example.com', IP, NOW)).allowed).toBe(false);
  });

  it('normalizes equivalent IPv6 representations', async () => {
    const consume = vi.spyOn(repository, 'consume');

    await service.checkRequest(EMAIL, '2001:0db8:0000:0000:0000:0000:0000:0001', NOW);

    await service.checkRequest(EMAIL, '2001:db8::1', NOW);

    const first = consume.mock.calls[0]?.[0][0];
    const second = consume.mock.calls[2]?.[0][0];

    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first?.key).toBe(second?.key);
  });

  it('normalizes IPv4-mapped IPv6 addresses', async () => {
    const consume = vi.spyOn(repository, 'consume');

    await service.checkRequest(EMAIL, IP, NOW);

    await service.checkRequest(EMAIL, `::ffff:${IP}`, NOW);

    const first = consume.mock.calls[0]?.[0][0];
    const second = consume.mock.calls[2]?.[0][0];

    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first?.key).toBe(second?.key);
  });

  it('does not send raw identifiers to the repository', async () => {
    const consume = vi.spyOn(repository, 'consume');

    await service.checkRequest(EMAIL, IP, NOW);

    const calls = JSON.stringify(consume.mock.calls);

    expect(calls).not.toContain(EMAIL);
    expect(calls).not.toContain(IP);
  });

  it.each([
    '',
    'invalid-ip',
    '999.999.999.999',
    '192.0.2.10:3000',
    '192.0.2.10,192.0.2.11',
    'fe80::1%eth0',
  ])('rejects invalid IP %#', async (ip) => {
    await expect(service.checkRequest(EMAIL, ip, NOW)).rejects.toThrow();
  });

  it('rejects invalid email addresses', async () => {
    await expect(service.checkRequest('invalid-email', IP, NOW)).rejects.toThrow();
  });

  it('rejects invalid timestamps', async () => {
    await expect(service.checkRequest(EMAIL, IP, new Date('invalid'))).rejects.toThrow();
  });

  it('fails closed when the repository fails', async () => {
    vi.spyOn(repository, 'consume').mockRejectedValue(new Error('Synthetic database failure'));

    await expect(service.checkRequest(EMAIL, IP, NOW)).rejects.toThrow(
      'Synthetic database failure',
    );
  });

  it('enforces limits for concurrent service calls', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => service.checkRequest(EMAIL, IP, NOW)),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(
      AUTH_CONFIG.OTP.MAX_REQUESTS_PER_EMAIL,
    );
  });
});
