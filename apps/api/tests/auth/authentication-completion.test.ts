import { describe, expect, it, vi } from 'vitest';

import { hashOtp } from '../../src/auth/crypto/otp.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import { encryptSecret } from '../../src/auth/crypto/encryption.js';

import { decodeTotpSecret, generateTotpCode, totpStep } from '../../src/auth/crypto/totp.js';

import { AuthenticationCompletionService } from '../../src/auth/services/authentication-completion.service.js';

import type { AuthTransactionDatabase } from '../../src/auth/repositories/postgres-otp.repository.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

const staffId = '12345678-1234-4234-8234-123456789abc';

const issuanceId = '22345678-1234-4234-8234-123456789abc';

const email = 'staff@xavier.ac.in';

const otpSecret = 'a'.repeat(64);

const encryptionKey = 'b'.repeat(64);

const encodedSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const now = new Date('2026-01-01T10:00:00.000Z');

const code = '123456';

const client = {
  ip: '192.0.2.10',
  userAgent: 'Test Browser',
};

function fixture(role: 'faculty' | 'librarian' | 'admin' = 'faculty') {
  const query = vi.fn();

  const outerQuery = vi.fn();

  const rateLimit = vi.fn().mockResolvedValue({
    allowed: true,
  });

  const transaction = vi.fn(
    async (operation: (transaction: DatabaseQueryable) => Promise<unknown>) =>
      operation({
        query,
      } as unknown as DatabaseQueryable),
  );

  const database = {
    query: outerQuery,
    transaction,
  } as unknown as AuthTransactionDatabase;

  const row = {
    id: staffId,
    xie_id: 'TEST-STAFF-001',
    full_name: 'Test Staff',
    email,
    role,
    is_active: true,
    person_is_active: true,
    totp_secret_encrypted:
      role === 'faculty'
        ? null
        : encryptSecret(encodedSecret, encryptionKey, `staff-totp:${staffId}`),
    created_at: new Date('2025-01-01T00:00:00.000Z'),
  };

  const service = new AuthenticationCompletionService({
    database,
    policy: {
      allowedDomains: ['xavier.ac.in'],
    },
    otpSecret,
    encryptionKey,
    checkRateLimit: rateLimit,
  });

  function result(rows: unknown[] = [], rowCount = rows.length) {
    return { rows, rowCount };
  }

  function prepareOtp(candidate = code) {
    outerQuery.mockResolvedValueOnce(result([row]));

    query
      .mockResolvedValueOnce(result([], 1))
      .mockResolvedValueOnce(result([{ id: staffId }]))
      .mockResolvedValueOnce(
        result([
          {
            issuance_id: issuanceId,
            staff_id: staffId,
            code_hash: hashOtp(email, candidate, otpSecret),
            issued_at: new Date(now.getTime() - 1000),
            expires_at: new Date(now.getTime() + 599000),
            attempts: 0,
            used: false,
            invalidated_at: null,
          },
        ]),
      )
      .mockResolvedValueOnce(result([{ now }]))
      .mockResolvedValueOnce(result([], 1));
  }

  function prepareCompletion() {
    query
      .mockResolvedValueOnce(result([row]))
      .mockResolvedValueOnce(result([row]))
      .mockResolvedValueOnce(result([{ now }]));
  }

  function prepareTotp(
    token: string,
    lastStep: bigint | null = null,
    consumedAt: Date | null = null,
  ) {
    const challenge = {
      id_hash: hashToken(token),
      staff_id: staffId,
      created_at: new Date(now.getTime() - 1000),
      expires_at: new Date(now.getTime() + 299000),
      attempts: 0,
      consumed_at: consumedAt,
    };

    query
      .mockResolvedValueOnce(result([challenge]))
      .mockResolvedValueOnce(result([row]))
      .mockResolvedValueOnce(result([row]))
      .mockResolvedValueOnce(result([challenge]))
      .mockResolvedValueOnce(result([{ now }]));

    if (consumedAt === null) {
      query.mockResolvedValueOnce(
        result([
          {
            last_used_step: lastStep?.toString() ?? null,
          },
        ]),
      );
    }
  }

  function sql() {
    return query.mock.calls.map((call) => String(call[0]));
  }

  return {
    service,
    row,
    query,
    outerQuery,
    transaction,
    rateLimit,
    prepareOtp,
    prepareCompletion,
    prepareTotp,
    result,
    sql,
  };
}

function currentTotp(): string {
  const secret = decodeTotpSecret(encodedSecret);

  try {
    return generateTotpCode(secret, totpStep(now));
  } finally {
    secret.fill(0);
  }
}

describe('Atomic staff authentication completion', () => {
  it('rejects rate-limited OTP verification before database work', async () => {
    const f = fixture();

    f.rateLimit.mockResolvedValueOnce({ allowed: false });

    expect(await f.service.verifyCode(email, code, client)).toEqual({ status: 'rejected' });

    expect(f.outerQuery).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('rejects an unknown account without consuming an OTP', async () => {
    const f = fixture();

    f.outerQuery.mockResolvedValueOnce(f.result());

    expect(await f.service.verifyCode(email, code, client)).toEqual({ status: 'rejected' });

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('creates a faculty session in the OTP transaction', async () => {
    const f = fixture();

    f.prepareOtp();
    f.prepareCompletion();

    f.query.mockResolvedValueOnce(f.result([], 1));

    const result = await f.service.verifyCode(email, code, client);

    expect(result.status).toBe('authenticated');

    if (result.status !== 'authenticated') {
      throw new Error('Expected authenticated result');
    }

    expect(result.staff.role).toBe('faculty');

    expect(f.transaction).toHaveBeenCalledTimes(1);

    expect(f.sql()[4]).toContain('SET used = TRUE');

    expect(f.sql()[8]).toContain('INSERT INTO public.sessions');

    expect(f.query.mock.calls[8]?.[1]?.[0]).toBe(hashToken(result.sessionToken));

    expect(JSON.stringify(f.query.mock.calls)).not.toContain(result.sessionToken);
  });

  it('persists a wrong OTP attempt without creating a session', async () => {
    const f = fixture();

    f.prepareOtp('654321');

    expect(await f.service.verifyCode(email, code, client)).toEqual({ status: 'rejected' });

    expect(f.sql()[4]).toContain('attempts = attempts + 1');

    expect(f.query).toHaveBeenCalledTimes(5);
  });

  it.each(['librarian', 'admin'] as const)(
    'creates a challenge instead of a session for %s',
    async (role) => {
      const f = fixture(role);

      f.prepareOtp();
      f.prepareCompletion();

      f.query
        .mockResolvedValueOnce(f.result([{ id: staffId }]))
        .mockResolvedValueOnce(f.result([], 0))
        .mockResolvedValueOnce(f.result([], 1));

      const result = await f.service.verifyCode(email, code, client);

      expect(result.status).toBe('totp_required');

      if (result.status !== 'totp_required') {
        throw new Error('Expected TOTP challenge');
      }

      expect(result.expiresAt.getTime() - now.getTime()).toBe(300000);

      expect(f.sql().join('\n')).not.toContain('INSERT INTO public.sessions');

      expect(f.sql()[10]).toContain('INSERT INTO public.totp_challenges');

      expect(f.query.mock.calls[10]?.[1]?.[0]).toBe(hashToken(result.challengeToken));
    },
  );

  it('rejects privileged authentication without TOTP enrollment', async () => {
    const f = fixture('admin');

    f.row.totp_secret_encrypted = null;

    f.prepareOtp();
    f.prepareCompletion();

    expect(await f.service.verifyCode(email, code, client)).toEqual({ status: 'rejected' });

    expect(f.sql().join('\n')).not.toContain('INSERT INTO public.sessions');

    expect(f.sql().join('\n')).not.toContain('INSERT INTO public.totp_challenges');
  });

  it('propagates session persistence failure to the transaction owner', async () => {
    const f = fixture();

    f.prepareOtp();
    f.prepareCompletion();

    f.query.mockRejectedValueOnce(new Error('Injected session failure'));

    await expect(f.service.verifyCode(email, code, client)).rejects.toThrow(
      'Injected session failure',
    );
  });

  it('rejects malformed TOTP challenge credentials', async () => {
    const f = fixture('admin');

    expect(await f.service.verifyTotp('invalid', '123456', client)).toEqual({ status: 'rejected' });

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('completes TOTP with replay advancement and challenge consumption', async () => {
    const f = fixture('admin');

    const token = generateToken();

    f.prepareTotp(token);

    f.query
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1));

    const result = await f.service.verifyTotp(token, currentTotp(), client);

    expect(result.status).toBe('authenticated');

    expect(f.sql()[1]).toContain('FOR UPDATE OF s, p');

    expect(f.sql()[3]).toContain('FOR UPDATE');

    expect(f.sql()[6]).toContain('SET totp_last_used_step');

    expect(f.sql()[7]).toContain('SET consumed_at');

    expect(f.sql()[8]).toContain('INSERT INTO public.sessions');

    expect(f.transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects a replayed TOTP and records the failed attempt', async () => {
    const f = fixture('admin');

    const token = generateToken();

    f.prepareTotp(token, totpStep(now) + 1n);

    f.query.mockResolvedValueOnce(f.result([], 1));

    expect(await f.service.verifyTotp(token, currentTotp(), client)).toEqual({
      status: 'rejected',
    });

    expect(f.sql()[6]).toContain('attempts = attempts + 1');

    expect(f.sql().join('\n')).not.toContain('INSERT INTO public.sessions');
  });

  it('rejects an already consumed challenge', async () => {
    const f = fixture('admin');

    const token = generateToken();

    f.prepareTotp(token, null, now);

    expect(await f.service.verifyTotp(token, currentTotp(), client)).toEqual({
      status: 'rejected',
    });

    expect(f.query).toHaveBeenCalledTimes(5);
  });

  it('does not create a session when replay-state advancement fails', async () => {
    const f = fixture('admin');

    const token = generateToken();

    f.prepareTotp(token);

    f.query.mockResolvedValueOnce(f.result([], 0));

    await expect(f.service.verifyTotp(token, currentTotp(), client)).rejects.toThrow(
      'TOTP replay-state update rejected',
    );

    expect(f.sql().join('\n')).not.toContain('INSERT INTO public.sessions');
  });

  it('propagates a TOTP session failure after preceding mutations', async () => {
    const f = fixture('admin');

    const token = generateToken();

    f.prepareTotp(token);

    f.query
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockRejectedValueOnce(new Error('Injected TOTP session failure'));

    await expect(f.service.verifyTotp(token, currentTotp(), client)).rejects.toThrow(
      'Injected TOTP session failure',
    );

    expect(f.transaction).toHaveBeenCalledTimes(1);
  });
});

describe('Atomic browser credential replacement', () => {
  it('replaces previous credentials inside faculty OTP completion', async () => {
    const f = fixture();
    const previousSession = generateToken();
    const previousChallenge = generateToken();

    f.prepareOtp();
    f.prepareCompletion();

    f.query
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1));

    const result = await f.service.verifyCode(email, code, client, {
      sessionToken: previousSession,
      challengeToken: previousChallenge,
    });

    expect(result.status).toBe('authenticated');
    expect(f.transaction).toHaveBeenCalledTimes(1);

    expect(f.sql()[8]).toContain('INSERT INTO public.sessions');
    expect(f.sql()[9]).toContain('UPDATE public.totp_challenges');
    expect(f.sql()[10]).toContain('DELETE FROM public.sessions');

    expect(f.query.mock.calls[9]?.[1]).toEqual([hashToken(previousChallenge)]);

    expect(f.query.mock.calls[10]?.[1]).toEqual([hashToken(previousSession)]);
  });

  it('propagates replacement failure after creating a session', async () => {
    const f = fixture();

    f.prepareOtp();
    f.prepareCompletion();

    f.query
      .mockResolvedValueOnce(f.result([], 1))
      .mockRejectedValueOnce(new Error('Synthetic previous-session revocation failure'));

    await expect(
      f.service.verifyCode(email, code, client, {
        sessionToken: generateToken(),
      }),
    ).rejects.toThrow('Synthetic previous-session revocation failure');

    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.sql()[8]).toContain('INSERT INTO public.sessions');
    expect(f.sql()[9]).toContain('DELETE FROM public.sessions');
  });

  it('does not revoke browser credentials after rejected OTP', async () => {
    const f = fixture();

    f.prepareOtp('654321');

    expect(
      await f.service.verifyCode(email, code, client, {
        sessionToken: generateToken(),
        challengeToken: generateToken(),
      }),
    ).toEqual({ status: 'rejected' });

    expect(f.query).toHaveBeenCalledTimes(5);
    expect(f.sql().join(' ')).not.toContain('DELETE FROM public.sessions');
    expect(f.sql().join(' ')).not.toContain('UPDATE public.totp_challenges');
  });

  it('replaces previous credentials during privileged challenge issuance', async () => {
    const f = fixture('admin');

    f.prepareOtp();
    f.prepareCompletion();

    f.query
      .mockResolvedValueOnce(f.result([{ id: staffId }]))
      .mockResolvedValueOnce(f.result([], 0))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1));

    const previousSession = generateToken();
    const previousChallenge = generateToken();

    const result = await f.service.verifyCode(email, code, client, {
      sessionToken: previousSession,
      challengeToken: previousChallenge,
    });

    expect(result.status).toBe('totp_required');
    expect(f.transaction).toHaveBeenCalledTimes(1);

    expect(f.sql()[10]).toContain('INSERT INTO public.totp_challenges');

    expect(f.query.mock.calls[11]?.[1]).toEqual([hashToken(previousChallenge)]);

    expect(f.query.mock.calls[12]?.[1]).toEqual([hashToken(previousSession)]);
  });

  it('replaces the previous session during TOTP completion', async () => {
    const f = fixture('admin');

    const challenge = generateToken();
    const previousSession = generateToken();

    f.prepareTotp(challenge);

    f.query
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 1))
      .mockResolvedValueOnce(f.result([], 0))
      .mockResolvedValueOnce(f.result([], 1));

    const result = await f.service.verifyTotp(challenge, currentTotp(), client, {
      sessionToken: previousSession,
      challengeToken: challenge,
    });

    expect(result.status).toBe('authenticated');
    expect(f.transaction).toHaveBeenCalledTimes(1);

    expect(f.sql()[8]).toContain('INSERT INTO public.sessions');

    expect(f.query.mock.calls[10]?.[1]).toEqual([hashToken(previousSession)]);
  });

  it('revokes both browser credentials through one logout transaction', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce(f.result([], 1)).mockResolvedValueOnce(f.result([], 1));

    const sessionToken = generateToken();
    const challengeToken = generateToken();

    await f.service.revokeBrowser({
      sessionToken,
      challengeToken,
    });

    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.outerQuery).not.toHaveBeenCalled();

    expect(f.query.mock.calls[0]?.[1]).toEqual([hashToken(challengeToken)]);

    expect(f.query.mock.calls[1]?.[1]).toEqual([hashToken(sessionToken)]);
  });
});
