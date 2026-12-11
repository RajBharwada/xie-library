import { beforeEach, describe, expect, it } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { hashOtp } from '../../src/auth/crypto/otp.js';

import type { OtpIssueInput, OtpConsumeInput } from '../../src/auth/repositories/otp.repository.js';

import { InMemoryOtpRepository } from '../helpers/in-memory-otp-repository.js';

const EMAIL = 'faculty-test@xavier.ac.in';

const STAFF_ID = '550e8400-e29b-41d4-a716-446655440000';

const ISSUANCE_ID = '550e8400-e29b-41d4-a716-446655440001';

const SECOND_ID = '550e8400-e29b-41d4-a716-446655440002';

const SECRET = 'a'.repeat(64);

const NOW = new Date('2026-01-01T10:00:00.000Z');

const TTL = AUTH_CONFIG.OTP.TTL_MS;

const COOLDOWN = AUTH_CONFIG.OTP.RESEND_COOLDOWN_MS;

const MAX_ATTEMPTS = AUTH_CONFIG.OTP.MAX_ATTEMPTS;

const CORRECT_HASH = hashOtp(EMAIL, '012345', SECRET);

const WRONG_HASH = hashOtp(EMAIL, '654321', SECRET);

function at(offsetMs: number): Date {
  return new Date(NOW.getTime() + offsetMs);
}

function issueInput(overrides: Partial<OtpIssueInput> = {}): OtpIssueInput {
  return {
    issuanceId: ISSUANCE_ID,
    staffId: STAFF_ID,
    email: EMAIL,
    codeHash: CORRECT_HASH,
    issuedAt: at(0),
    expiresAt: at(TTL),
    cooldownMs: COOLDOWN,
    ...overrides,
  };
}

function consumeInput(overrides: Partial<OtpConsumeInput> = {}): OtpConsumeInput {
  return {
    staffId: STAFF_ID,
    email: EMAIL,
    candidateHash: CORRECT_HASH,
    now: at(0),
    maxAttempts: MAX_ATTEMPTS,
    ...overrides,
  };
}

describe('InMemoryOtpRepository', () => {
  let repository: InMemoryOtpRepository;

  beforeEach(() => {
    repository = new InMemoryOtpRepository();
  });

  it('starts without an OTP record', () => {
    expect(repository.inspect(EMAIL)).toBeNull();
  });

  it('creates a new OTP', async () => {
    await expect(repository.issue(issueInput())).resolves.toBe('issued');
  });

  it('initializes the correct record state', async () => {
    await repository.issue(issueInput());

    expect(repository.inspect(EMAIL)).toEqual({
      issuanceId: ISSUANCE_ID,
      staffId: STAFF_ID,
      email: EMAIL,
      codeHash: CORRECT_HASH,
      issuedAt: at(0),
      expiresAt: at(TTL),
      attempts: 0,
      used: false,
      invalidatedAt: null,
    });
  });

  it('rejects verification without a record', async () => {
    await expect(repository.consume(consumeInput())).resolves.toBe('invalid');
  });

  it('consumes a correct OTP', async () => {
    await repository.issue(issueInput());

    await expect(repository.consume(consumeInput())).resolves.toBe('consumed');

    expect(repository.inspect(EMAIL)?.used).toBe(true);
  });

  it('rejects OTP replay', async () => {
    await repository.issue(issueInput());

    await repository.consume(consumeInput());

    await expect(repository.consume(consumeInput())).resolves.toBe('already_used');
  });

  it('increments attempts for incorrect codes', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          candidateHash: WRONG_HASH,
        }),
      ),
    ).resolves.toBe('invalid');

    expect(repository.inspect(EMAIL)?.attempts).toBe(1);
  });

  it('blocks verification after maximum failed attempts', async () => {
    await repository.issue(issueInput());

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await expect(
        repository.consume(
          consumeInput({
            candidateHash: WRONG_HASH,
          }),
        ),
      ).resolves.toBe('invalid');
    }

    await expect(repository.consume(consumeInput())).resolves.toBe('attempts_exceeded');

    expect(repository.inspect(EMAIL)?.attempts).toBe(MAX_ATTEMPTS);
  });

  it('allows a correct code before the attempt limit', async () => {
    await repository.issue(issueInput());

    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      await repository.consume(
        consumeInput({
          candidateHash: WRONG_HASH,
        }),
      );
    }

    await expect(repository.consume(consumeInput())).resolves.toBe('consumed');
  });

  it('rejects a mismatched staff identity', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          staffId: SECOND_ID,
        }),
      ),
    ).resolves.toBe('invalid');

    expect(repository.inspect(EMAIL)?.attempts).toBe(0);
  });

  it('rejects verification before issuance', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          now: at(-1),
        }),
      ),
    ).resolves.toBe('invalid');
  });

  it('accepts a code one millisecond before expiry', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          now: at(TTL - 1),
        }),
      ),
    ).resolves.toBe('consumed');
  });

  it('rejects a code exactly at expiry', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          now: at(TTL),
        }),
      ),
    ).resolves.toBe('expired');
  });

  it('rejects a code after expiry', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.consume(
        consumeInput({
          now: at(TTL + 1),
        }),
      ),
    ).resolves.toBe('expired');
  });

  it('blocks resend before cooldown ends', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.issue(
        issueInput({
          issuanceId: SECOND_ID,
          issuedAt: at(COOLDOWN - 1),
          expiresAt: at(COOLDOWN - 1 + TTL),
        }),
      ),
    ).resolves.toBe('cooldown_active');

    expect(repository.inspect(EMAIL)?.issuanceId).toBe(ISSUANCE_ID);
  });

  it('allows resend exactly at the cooldown boundary', async () => {
    await repository.issue(issueInput());

    await expect(
      repository.issue(
        issueInput({
          issuanceId: SECOND_ID,
          issuedAt: at(COOLDOWN),
          expiresAt: at(COOLDOWN + TTL),
        }),
      ),
    ).resolves.toBe('issued');

    expect(repository.inspect(EMAIL)?.issuanceId).toBe(SECOND_ID);
  });

  it('replaces the old code during resend', async () => {
    await repository.issue(issueInput());

    await repository.issue(
      issueInput({
        issuanceId: SECOND_ID,
        codeHash: WRONG_HASH,
        issuedAt: at(COOLDOWN),
        expiresAt: at(COOLDOWN + TTL),
      }),
    );

    await expect(
      repository.consume(
        consumeInput({
          now: at(COOLDOWN),
        }),
      ),
    ).resolves.toBe('invalid');

    await expect(
      repository.consume(
        consumeInput({
          candidateHash: WRONG_HASH,
          now: at(COOLDOWN),
        }),
      ),
    ).resolves.toBe('consumed');
  });

  it('resets attempts when issuing a replacement', async () => {
    await repository.issue(issueInput());

    await repository.consume(
      consumeInput({
        candidateHash: WRONG_HASH,
      }),
    );

    await repository.issue(
      issueInput({
        issuanceId: SECOND_ID,
        issuedAt: at(COOLDOWN),
        expiresAt: at(COOLDOWN + TTL),
      }),
    );

    expect(repository.inspect(EMAIL)?.attempts).toBe(0);
  });

  it('preserves cooldown after successful consumption', async () => {
    await repository.issue(issueInput());

    await repository.consume(consumeInput());

    await expect(
      repository.issue(
        issueInput({
          issuanceId: SECOND_ID,
          issuedAt: at(1000),
          expiresAt: at(TTL + 1000),
        }),
      ),
    ).resolves.toBe('cooldown_active');
  });

  it('invalidates the current issuance', async () => {
    await repository.issue(issueInput());

    await expect(repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(1000))).resolves.toBe(true);

    expect(repository.inspect(EMAIL)?.invalidatedAt).toEqual(at(1000));
  });

  it('rejects an invalidated OTP', async () => {
    await repository.issue(issueInput());

    await repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0));

    await expect(repository.consume(consumeInput())).resolves.toBe('invalidated');
  });

  it('preserves cooldown after invalidation', async () => {
    await repository.issue(issueInput());

    await repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0));

    await expect(
      repository.issue(
        issueInput({
          issuanceId: SECOND_ID,
        }),
      ),
    ).resolves.toBe('cooldown_active');
  });

  it('does not invalidate a replacement issuance', async () => {
    await repository.issue(issueInput());

    await repository.issue(
      issueInput({
        issuanceId: SECOND_ID,
        issuedAt: at(COOLDOWN),
        expiresAt: at(COOLDOWN + TTL),
      }),
    );

    await expect(
      repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(COOLDOWN + 1)),
    ).resolves.toBe(false);

    expect(repository.inspect(EMAIL)?.invalidatedAt).toBeNull();
  });

  it('does not invalidate consumed records', async () => {
    await repository.issue(issueInput());

    await repository.consume(consumeInput());

    await expect(repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(1000))).resolves.toBe(false);
  });

  it('does not invalidate the same record twice', async () => {
    await repository.issue(issueInput());

    await repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0));

    await expect(repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(1000))).resolves.toBe(false);
  });

  it('returns false when invalidating a missing record', async () => {
    await expect(repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0))).resolves.toBe(false);
  });

  it('retains records before expiry', async () => {
    await repository.issue(issueInput());

    await expect(repository.deleteExpired(at(TTL - 1))).resolves.toBe(0);

    expect(repository.inspect(EMAIL)).not.toBeNull();
  });

  it('deletes records at expiry', async () => {
    await repository.issue(issueInput());

    await expect(repository.deleteExpired(at(TTL))).resolves.toBe(1);

    expect(repository.inspect(EMAIL)).toBeNull();
  });

  it('keeps separate email records isolated', async () => {
    const secondEmail = 'second-test@xavier.ac.in';

    await repository.issue(issueInput());

    await repository.issue(
      issueInput({
        email: secondEmail,
        staffId: SECOND_ID,
        issuanceId: SECOND_ID,
      }),
    );

    await repository.consume(consumeInput());

    expect(repository.inspect(secondEmail)?.used).toBe(false);
  });

  it('protects stored dates from external mutation', async () => {
    const input = issueInput();

    await repository.issue(input);

    input.expiresAt.setTime(0);

    expect(repository.inspect(EMAIL)?.expiresAt).toEqual(at(TTL));
  });

  it('returns independent inspection snapshots', async () => {
    await repository.issue(issueInput());

    const snapshot = repository.inspect(EMAIL);

    if (!snapshot) {
      throw new Error('Missing test record');
    }

    snapshot.used = true;

    snapshot.expiresAt.setTime(0);

    expect(repository.inspect(EMAIL)?.used).toBe(false);

    expect(repository.inspect(EMAIL)?.expiresAt).toEqual(at(TTL));
  });

  it('rejects invalid issuance timestamps', async () => {
    await expect(
      repository.issue(
        issueInput({
          issuedAt: new Date('invalid'),
        }),
      ),
    ).rejects.toThrow('Invalid OTP timestamp');
  });

  it('rejects malformed stored hashes', async () => {
    await expect(
      repository.issue(
        issueInput({
          codeHash: 'invalid',
        }),
      ),
    ).rejects.toThrow('Invalid OTP issuance input');
  });

  it('rejects malformed candidate hashes', async () => {
    await expect(
      repository.consume(
        consumeInput({
          candidateHash: 'invalid',
        }),
      ),
    ).rejects.toThrow('Invalid OTP consumption input');
  });

  it('rejects invalid attempt limits', async () => {
    await expect(
      repository.consume(
        consumeInput({
          maxAttempts: 0,
        }),
      ),
    ).rejects.toThrow('Invalid OTP consumption input');
  });
});

describe('Concurrent OTP repository operations', () => {
  let repository: InMemoryOtpRepository;

  beforeEach(() => {
    repository = new InMemoryOtpRepository();
  });

  it('permits only one simultaneous issuance', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => repository.issue(issueInput())),
    );

    expect(results.filter((result) => result === 'issued')).toHaveLength(1);

    expect(results.filter((result) => result === 'cooldown_active')).toHaveLength(19);
  });

  it('permits only one simultaneous consumption', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all(
      Array.from({ length: 20 }, () => repository.consume(consumeInput())),
    );

    expect(results.filter((result) => result === 'consumed')).toHaveLength(1);

    expect(results.filter((result) => result === 'already_used')).toHaveLength(19);
  });

  it('does not exceed the failed attempt limit', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        repository.consume(
          consumeInput({
            candidateHash: WRONG_HASH,
          }),
        ),
      ),
    );

    expect(results.filter((result) => result === 'invalid')).toHaveLength(MAX_ATTEMPTS);

    expect(results.filter((result) => result === 'attempts_exceeded')).toHaveLength(
      20 - MAX_ATTEMPTS,
    );

    expect(repository.inspect(EMAIL)?.attempts).toBe(MAX_ATTEMPTS);
  });

  it('permits only one simultaneous invalidation', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all(
      Array.from({ length: 20 }, () => repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0))),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('protects a replacement from stale invalidation', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all([
      repository.issue(
        issueInput({
          issuanceId: SECOND_ID,
          issuedAt: at(COOLDOWN),
          expiresAt: at(COOLDOWN + TTL),
        }),
      ),

      repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(COOLDOWN)),
    ]);

    expect(results).toEqual(['issued', false]);

    expect(repository.inspect(EMAIL)?.issuanceId).toBe(SECOND_ID);

    expect(repository.inspect(EMAIL)?.invalidatedAt).toBeNull();
  });

  it('preserves successful consumption against invalidation', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all([
      repository.consume(consumeInput()),

      repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0)),
    ]);

    expect(results).toEqual(['consumed', false]);
  });

  it('rejects consumption when invalidation occurs first', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all([
      repository.invalidateIfCurrent(EMAIL, ISSUANCE_ID, at(0)),

      repository.consume(consumeInput()),
    ]);

    expect(results).toEqual([true, 'invalidated']);
  });

  it('permits only one replacement at the cooldown boundary', async () => {
    await repository.issue(issueInput());

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        repository.issue(
          issueInput({
            issuanceId: SECOND_ID,
            issuedAt: at(COOLDOWN),
            expiresAt: at(COOLDOWN + TTL),
          }),
        ),
      ),
    );

    expect(results.filter((result) => result === 'issued')).toHaveLength(1);

    expect(results.filter((result) => result === 'cooldown_active')).toHaveLength(19);
  });
});
