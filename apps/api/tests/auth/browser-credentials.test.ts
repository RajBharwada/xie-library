import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import { revokeBrowserCredentials } from '../../src/auth/services/browser-credentials.service.js';

function fixture() {
  const query = vi.fn().mockResolvedValue({
    rows: [],
    rowCount: 1,
  });

  const transaction = {
    query,
  } as unknown as DatabaseQueryable;

  return { query, transaction };
}

describe('Transaction-bound browser credential revocation', () => {
  it('does not mutate the database for absent credentials', async () => {
    const f = fixture();

    await revokeBrowserCredentials(f.transaction, {});

    expect(f.query).not.toHaveBeenCalled();
  });

  it('ignores malformed credentials', async () => {
    const f = fixture();

    await revokeBrowserCredentials(f.transaction, {
      sessionToken: 'invalid',
      challengeToken: 'invalid',
    });

    expect(f.query).not.toHaveBeenCalled();
  });

  it('revokes the supplied session using its hash', async () => {
    const f = fixture();
    const token = generateToken();

    await revokeBrowserCredentials(f.transaction, {
      sessionToken: token,
    });

    expect(f.query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('DELETE FROM public.sessions'),
      [hashToken(token)],
    );
  });

  it('cancels the supplied pending challenge using its hash', async () => {
    const f = fixture();
    const token = generateToken();

    await revokeBrowserCredentials(f.transaction, {
      challengeToken: token,
    });

    expect(f.query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('UPDATE public.totp_challenges'),
      [hashToken(token)],
    );
  });

  it('revokes both supplied credentials through one transaction object', async () => {
    const f = fixture();
    const session = generateToken();
    const challenge = generateToken();

    await revokeBrowserCredentials(f.transaction, {
      sessionToken: session,
      challengeToken: challenge,
    });

    expect(f.query).toHaveBeenCalledTimes(2);

    expect(f.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('UPDATE public.totp_challenges'),
      [hashToken(challenge)],
    );

    expect(f.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('DELETE FROM public.sessions'),
      [hashToken(session)],
    );
  });

  it('preserves an explicitly retained session', async () => {
    const f = fixture();
    const token = generateToken();

    await revokeBrowserCredentials(f.transaction, { sessionToken: token }, { sessionToken: token });

    expect(f.query).not.toHaveBeenCalled();
  });

  it('preserves an explicitly retained challenge', async () => {
    const f = fixture();
    const token = generateToken();

    await revokeBrowserCredentials(
      f.transaction,
      { challengeToken: token },
      { challengeToken: token },
    );

    expect(f.query).not.toHaveBeenCalled();
  });

  it('propagates cancellation failure to the transaction owner', async () => {
    const f = fixture();

    f.query.mockRejectedValueOnce(new Error('Synthetic cancellation failure'));

    await expect(
      revokeBrowserCredentials(f.transaction, {
        sessionToken: generateToken(),
        challengeToken: generateToken(),
      }),
    ).rejects.toThrow('Synthetic cancellation failure');

    expect(f.query).toHaveBeenCalledTimes(1);
  });

  it('propagates session revocation failure to the transaction owner', async () => {
    const f = fixture();

    f.query.mockRejectedValueOnce(new Error('Synthetic revocation failure'));

    await expect(
      revokeBrowserCredentials(f.transaction, {
        sessionToken: generateToken(),
      }),
    ).rejects.toThrow('Synthetic revocation failure');
  });

  it('propagates second mutation failure after challenge cancellation', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockRejectedValueOnce(new Error('Synthetic second mutation failure'));

    await expect(
      revokeBrowserCredentials(f.transaction, {
        sessionToken: generateToken(),
        challengeToken: generateToken(),
      }),
    ).rejects.toThrow('Synthetic second mutation failure');

    expect(f.query).toHaveBeenCalledTimes(2);
  });
});
