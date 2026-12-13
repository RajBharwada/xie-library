import { describe, expect, it, vi } from 'vitest';

import { loadAuthPolicy } from '../../src/config/auth-policy.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import { AuthenticationCompletionService } from '../../src/auth/services/authentication-completion.service.js';

import type { AuthTransactionDatabase } from '../../src/auth/repositories/postgres-otp.repository.js';

function setup() {
  const query = vi.fn().mockResolvedValue({
    rows: [],
    rowCount: 1,
  });

  const transaction = vi.fn(async (operation) => operation({ query }));

  const database = {
    query,
    transaction,
  } as unknown as AuthTransactionDatabase;

  const service = new AuthenticationCompletionService({
    database,
    policy: loadAuthPolicy({}),
    otpSecret: '22'.repeat(32),
    encryptionKey: '33'.repeat(32),
    checkRateLimit: async () => ({ allowed: true }),
  });

  return { service, query, transaction };
}

describe('Authentication challenge cancellation', () => {
  it.each([null, undefined, '', 'invalid-token', 123, {}])(
    'ignores malformed challenge tokens',
    async (token) => {
      const { service, query, transaction } = setup();

      await service.cancelChallenge(token);

      expect(transaction).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('invalidates only the supplied challenge hash', async () => {
    const { service, query, transaction } = setup();

    const token = generateToken();

    await service.cancelChallenge(token);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);

    const [sql, values] = query.mock.calls[0]!;

    expect(sql).toContain('UPDATE public.totp_challenges');
    expect(sql).toContain('WHERE id_hash = $1');
    expect(sql).toContain('AND consumed_at IS NULL');
    expect(values).toEqual([hashToken(token)]);
    expect(values).not.toContain(token);
  });

  it('accepts cancellation of an absent challenge', async () => {
    const { service, query } = setup();

    query.mockResolvedValue({
      rows: [],
      rowCount: 0,
    });

    await expect(service.cancelChallenge(generateToken())).resolves.toBeUndefined();
  });

  it('propagates database failures', async () => {
    const { service, query } = setup();

    query.mockRejectedValue(new Error('Synthetic database failure'));

    await expect(service.cancelChallenge(generateToken())).rejects.toThrow(
      'Synthetic database failure',
    );
  });
});
