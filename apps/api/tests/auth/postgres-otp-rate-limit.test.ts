import { describe, expect, it, vi } from 'vitest';

import {
  PostgresOtpRepository,
  type AuthTransactionDatabase,
} from '../../src/auth/repositories/postgres-otp.repository.js';

import { PostgresAuthRateLimitRepository } from '../../src/auth/repositories/postgres-rate-limit.repository.js';

import type { RateLimitRule } from '../../src/auth/repositories/rate-limit.repository.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

const now = new Date('2026-01-01T00:00:00.000Z');

const staffId = '550e8400-e29b-41d4-a716-446655440000';

const issuanceId = '550e8400-e29b-41d4-a716-446655440001';

const email = 'faculty-test@xavier.ac.in';

const hash = 'a'.repeat(64);

const issueInput = {
  issuanceId,
  staffId,
  email,
  codeHash: hash,
  issuedAt: now,
  expiresAt: new Date(now.getTime() + 600000),
  cooldownMs: 60000,
};

const consumeInput = {
  staffId,
  email,
  candidateHash: hash,
  now,
  maxAttempts: 5,
};

const record = {
  issuance_id: issuanceId,
  staff_id: staffId,
  code_hash: hash,
  issued_at: now,
  expires_at: issueInput.expiresAt,
  attempts: 0,
  used: false,
  invalidated_at: null,
};

const rule: RateLimitRule = {
  scope: 'otp_request_email',
  key: hash,
  limit: 3,
  windowMs: 3600000,
};

function fixture() {
  const query = vi.fn();

  const transaction = {
    query,
  } as DatabaseQueryable;

  const run = vi.fn(async (operation: (tx: DatabaseQueryable) => Promise<unknown>) =>
    operation(transaction),
  );

  const database = {
    query,
    transaction: run,
  } as unknown as AuthTransactionDatabase;

  return {
    query,
    run,
    otp: new PostgresOtpRepository(database),
    rate: new PostgresAuthRateLimitRepository(database),
  };
}

function prepareConsume(f: ReturnType<typeof fixture>, row: Record<string, unknown> | null): void {
  f.query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: staffId }] })
    .mockResolvedValueOnce({
      rows: row === null ? [] : [row],
    })
    .mockResolvedValueOnce({ rows: [{ now }] })
    .mockResolvedValueOnce({ rowCount: 1 });
}

describe('PostgreSQL OTP persistence', () => {
  it('issues an OTP inside a transaction', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: staffId }] })
      .mockResolvedValueOnce({ rows: [{ now }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    await expect(f.otp.issue(issueInput)).resolves.toBe('issued');

    expect(f.run).toHaveBeenCalledTimes(1);

    expect(f.query).toHaveBeenNthCalledWith(
      4,
      expect.stringContaining('ON CONFLICT (email)'),
      expect.any(Array),
    );
  });

  it('preserves an active resend cooldown', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: staffId }] })
      .mockResolvedValueOnce({ rows: [{ now }] })
      .mockResolvedValueOnce({ rowCount: 0 });

    await expect(f.otp.issue(issueInput)).resolves.toBe('cooldown_active');
  });

  it('rejects an invalid lifetime before opening a transaction', async () => {
    const f = fixture();

    await expect(
      f.otp.issue({
        ...issueInput,
        expiresAt: now,
      }),
    ).rejects.toThrow();

    expect(f.run).not.toHaveBeenCalled();
  });

  it('consumes a valid OTP exactly once per successful transaction', async () => {
    const f = fixture();

    prepareConsume(f, record);

    await expect(f.otp.consume(consumeInput)).resolves.toBe('consumed');

    expect(f.query).toHaveBeenNthCalledWith(5, expect.stringContaining('SET used = TRUE'), [
      email,
      issuanceId,
    ]);
  });

  it('increments attempts for an incorrect OTP', async () => {
    const f = fixture();

    prepareConsume(f, record);

    await expect(
      f.otp.consume({
        ...consumeInput,
        candidateHash: 'b'.repeat(64),
      }),
    ).resolves.toBe('invalid');

    expect(f.query).toHaveBeenNthCalledWith(5, expect.stringContaining('attempts = attempts + 1'), [
      email,
      issuanceId,
    ]);
  });

  it.each([
    ['already_used', { used: true }],
    ['expired', { expires_at: now }],
    ['attempts_exceeded', { attempts: 5 }],
    ['invalidated', { invalidated_at: now }],
  ])('rejects OTP state %s without mutation', async (outcome, patch) => {
    const f = fixture();

    prepareConsume(f, { ...record, ...patch });

    await expect(f.otp.consume(consumeInput)).resolves.toBe(outcome);

    expect(f.query).toHaveBeenCalledTimes(4);
  });

  it('rejects an OTP belonging to another staff identity', async () => {
    const f = fixture();

    prepareConsume(f, {
      ...record,
      staff_id: issuanceId,
    });

    await expect(f.otp.consume(consumeInput)).resolves.toBe('invalid');

    expect(f.query).toHaveBeenCalledTimes(3);
  });

  it('invalidates only the matching issuance', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rowCount: 1 });

    await expect(f.otp.invalidateIfCurrent(email, issuanceId, now)).resolves.toBe(true);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('issuance_id = $2::uuid'), [
      email,
      issuanceId,
    ]);
  });

  it('preserves replaced or consumed OTP records', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rowCount: 0 });

    await expect(f.otp.invalidateIfCurrent(email, issuanceId, now)).resolves.toBe(false);
  });
});

describe('PostgreSQL persistent rate limiting', () => {
  it('records an event when the rolling window permits it', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ now }] })
      .mockResolvedValueOnce({ rows: [{ count: 2 }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    await expect(f.rate.consume([rule], now)).resolves.toEqual({
      allowed: true,
      retryAfterMs: 0,
    });
  });

  it('returns a retry boundary without inserting a denied event', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ now }] })
      .mockResolvedValueOnce({ rows: [{ count: 3 }] })
      .mockResolvedValueOnce({
        rows: [{ retry_after_ms: '1500' }],
      });

    await expect(f.rate.consume([rule], now)).resolves.toEqual({
      allowed: false,
      retryAfterMs: 1500,
    });

    expect(f.query).toHaveBeenCalledTimes(4);
  });

  it('does not insert any events if one supplied rule denies', async () => {
    const f = fixture();

    const ipRule: RateLimitRule = {
      ...rule,
      scope: 'otp_request_ip',
    };

    f.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ now }] })
      .mockResolvedValueOnce({ rows: [{ count: 0 }] })
      .mockResolvedValueOnce({ rows: [{ count: 3 }] })
      .mockResolvedValueOnce({
        rows: [{ retry_after_ms: '2000' }],
      });

    await expect(f.rate.consume([ipRule, rule], now)).resolves.toEqual({
      allowed: false,
      retryAfterMs: 2000,
    });

    expect(f.query).toHaveBeenCalledTimes(6);

    expect(f.query).toHaveBeenNthCalledWith(1, expect.stringContaining('pg_advisory_xact_lock'), [
      `xie:auth-rate-limit:${rule.scope}:${rule.key}`,
    ]);
  });

  it('rejects an empty rule set', async () => {
    const f = fixture();

    await expect(f.rate.consume([], now)).rejects.toThrow();

    expect(f.run).not.toHaveBeenCalled();
  });

  it('rejects duplicate rule identities', async () => {
    const f = fixture();

    await expect(f.rate.consume([rule, rule], now)).rejects.toThrow();

    expect(f.run).not.toHaveBeenCalled();
  });

  it('rejects malformed rate-limit hashes', async () => {
    const f = fixture();

    await expect(f.rate.consume([{ ...rule, key: email }], now)).rejects.toThrow();

    expect(f.run).not.toHaveBeenCalled();
  });
});
