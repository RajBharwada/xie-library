import { describe, expect, it, vi } from 'vitest';

import {
  PostgresOtpRepository,
  type AuthTransactionDatabase,
} from '../../src/auth/repositories/postgres-otp.repository.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

const staffId = '12345678-1234-4234-8234-123456789abc';

const issuanceId = '22345678-1234-4234-8234-123456789abc';

const now = new Date('2026-01-01T00:00:00.000Z');

const input = {
  email: 'staff@xavier.ac.in',
  staffId,
  candidateHash: 'a'.repeat(64),
  now,
  maxAttempts: 5,
};

function fixture() {
  const query = vi.fn();

  const outerQuery = vi.fn();

  const transaction = vi.fn();

  const database = {
    query: outerQuery,
    transaction,
  } as unknown as AuthTransactionDatabase;

  const bound = {
    query,
  } as unknown as DatabaseQueryable;

  const repository = new PostgresOtpRepository(database);

  function prepare(hash = input.candidateHash) {
    query
      .mockResolvedValueOnce({
        rows: [],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: staffId }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [
          {
            issuance_id: issuanceId,
            staff_id: staffId,
            code_hash: hash,
            issued_at: new Date(now.getTime() - 1000),
            expires_at: new Date(now.getTime() + 599000),
            attempts: 0,
            used: false,
            invalidated_at: null,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ now }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [],
        rowCount: 1,
      });
  }

  return {
    query,
    outerQuery,
    transaction,
    bound,
    repository,
    prepare,
  };
}

describe('Transaction-bound OTP consumption', () => {
  it('uses only the supplied transaction', async () => {
    const f = fixture();

    f.prepare();

    expect(await f.repository.consumeInTransaction(f.bound, input)).toBe('consumed');

    expect(f.transaction).not.toHaveBeenCalled();

    expect(f.outerQuery).not.toHaveBeenCalled();

    expect(f.query).toHaveBeenCalledTimes(5);
  });

  it('locks the email before locking staff and person', async () => {
    const f = fixture();

    f.prepare();

    await f.repository.consumeInTransaction(f.bound, input);

    expect(f.query.mock.calls[0]?.[0]).toContain('pg_advisory_xact_lock');

    expect(f.query.mock.calls[1]?.[0]).toContain('FOR UPDATE OF s, p');

    expect(f.query.mock.calls[2]?.[0]).toContain('FOR UPDATE');
  });

  it('records a wrong code inside the supplied transaction', async () => {
    const f = fixture();

    f.prepare('b'.repeat(64));

    expect(await f.repository.consumeInTransaction(f.bound, input)).toBe('invalid');

    expect(f.query.mock.calls[4]?.[0]).toContain('attempts = attempts + 1');

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('propagates mutation failures to the transaction owner', async () => {
    const f = fixture();

    f.prepare();

    f.query.mockReset();

    f.query.mockRejectedValueOnce(new Error('Injected database failure'));

    await expect(f.repository.consumeInTransaction(f.bound, input)).rejects.toThrow(
      'Injected database failure',
    );

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('preserves the standalone consumption interface', async () => {
    const f = fixture();

    f.prepare();

    f.transaction.mockImplementation(
      async (operation: (transaction: DatabaseQueryable) => Promise<unknown>) => operation(f.bound),
    );

    expect(await f.repository.consume(input)).toBe('consumed');

    expect(f.transaction).toHaveBeenCalledTimes(1);

    expect(f.outerQuery).not.toHaveBeenCalled();
  });
});
