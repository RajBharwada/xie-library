import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { runTransaction } from '../../src/lib/database/transaction.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

import type { DatabaseQueryable, TransactionOptions } from '../../src/lib/database/query.js';

import { AppError } from '../../src/lib/errors.js';

function createFixture() {
  const query = vi.fn().mockImplementation(async (input: string | { text: string }) => {
    const text = typeof input === 'string' ? input : input.text;

    return {
      command: text.split(' ')[0],
      rows: [],
      rowCount: 0,
      fields: [],
    };
  });

  const identityQuery = vi.fn().mockResolvedValue({
    rows: [{ valid: true }],
  });

  const release = vi.fn();

  const emitter = new EventEmitter();

  const client = Object.assign(emitter, {
    query: (input: string | { text: string }) =>
      input === DATABASE_IDENTITY_SQL ? identityQuery(input) : query(input),
    release,
  }) as unknown as PoolClient;

  const connect = vi.fn().mockResolvedValue(client);

  const pool = {
    connect,
  } as unknown as Pick<Pool, 'connect'>;

  return {
    pool,
    client,
    query,
    identityQuery,
    release,
    connect,
  };
}

describe('Database transaction manager', () => {
  it('commits successful operations', async () => {
    const fixture = createFixture();

    const result = await runTransaction(fixture.pool, async () => 'success');

    expect(result).toBe('success');

    expect(fixture.query.mock.calls).toEqual([
      ['BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE'],
      ['COMMIT'],
    ]);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('executes parameterized queries', async () => {
    const fixture = createFixture();

    await runTransaction(fixture.pool, async (transaction) => {
      await transaction.query('SELECT $1::text', ['synthetic-value']);
    });

    expect(fixture.query).toHaveBeenCalledWith({
      text: 'SELECT $1::text',
      values: ['synthetic-value'],
      queryMode: 'extended',
    });
  });

  it.each([
    {
      isolationLevel: 'read committed',
      expected: 'READ COMMITTED',
    },
    {
      isolationLevel: 'repeatable read',
      expected: 'REPEATABLE READ',
    },
    {
      isolationLevel: 'serializable',
      expected: 'SERIALIZABLE',
    },
  ] as const)('supports $isolationLevel', async ({ isolationLevel, expected }) => {
    const fixture = createFixture();

    await runTransaction(fixture.pool, async () => undefined, { isolationLevel });

    expect(fixture.query).toHaveBeenNthCalledWith(
      1,
      `BEGIN ISOLATION LEVEL ${expected} READ WRITE`,
    );
  });

  it('supports read-only transactions', async () => {
    const fixture = createFixture();

    await runTransaction(fixture.pool, async () => undefined, { readOnly: true });

    expect(fixture.query).toHaveBeenNthCalledWith(
      1,
      'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY',
    );
  });

  it('rejects invalid isolation levels before connecting', async () => {
    const fixture = createFixture();

    await expect(
      runTransaction(fixture.pool, async () => undefined, {
        isolationLevel: 'invalid',
      } as unknown as TransactionOptions),
    ).rejects.toMatchObject({
      code: 'DATABASE_TRANSACTION_FAILED',
    });

    expect(fixture.connect).not.toHaveBeenCalled();
  });

  it('rejects invalid read-only options', async () => {
    const fixture = createFixture();

    await expect(
      runTransaction(fixture.pool, async () => undefined, {
        readOnly: 'true',
      } as unknown as TransactionOptions),
    ).rejects.toMatchObject({
      code: 'DATABASE_TRANSACTION_FAILED',
    });

    expect(fixture.connect).not.toHaveBeenCalled();
  });

  it('normalizes acquisition failures', async () => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce({
      code: 'ECONNREFUSED',
    });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.release).not.toHaveBeenCalled();
  });

  it('discards connections when BEGIN fails', async () => {
    const fixture = createFixture();

    fixture.query.mockRejectedValueOnce({
      code: 'ECONNRESET',
    });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('rejects an unexpected BEGIN response', async () => {
    const fixture = createFixture();

    fixture.query.mockResolvedValueOnce({
      command: 'SELECT',
    });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_TRANSACTION_FAILED',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('preserves application errors after rollback', async () => {
    const fixture = createFixture();

    const error = new AppError(409, 'ALREADY_EXISTS', 'Record already exists');

    await expect(
      runTransaction(fixture.pool, async () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(fixture.query).toHaveBeenLastCalledWith('ROLLBACK');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('normalizes failed database queries', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: '23505',
        detail: 'private database information',
      });

    await expect(
      runTransaction(fixture.pool, async (transaction) => {
        await transaction.query('INSERT INTO example VALUES ($1)', ['synthetic-value']);
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_CONSTRAINT_VIOLATION',
      message: 'DATABASE_CONSTRAINT_VIOLATION',
    });

    expect(fixture.query).toHaveBeenLastCalledWith('ROLLBACK');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('does not commit a swallowed query failure', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: '23505',
      });

    await expect(
      runTransaction(fixture.pool, async (transaction) => {
        await transaction.query('SELECT $1', [1]).catch(() => undefined);
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_TRANSACTION_FAILED',
    });

    expect(fixture.query).not.toHaveBeenCalledWith('COMMIT');

    expect(fixture.query).toHaveBeenLastCalledWith('ROLLBACK');
  });

  it('discards connections after connection loss', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: 'ECONNRESET',
      });

    await expect(
      runTransaction(fixture.pool, async (transaction) => {
        await transaction.query('SELECT 1');
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('discards connections when rollback fails', async () => {
    const fixture = createFixture();

    const error = new Error('Synthetic operation failure');

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: 'ECONNRESET',
      });

    await expect(
      runTransaction(fixture.pool, async () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('rejects COMMIT returning ROLLBACK', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockResolvedValueOnce({
        command: 'ROLLBACK',
      });

    await expect(runTransaction(fixture.pool, async () => 'not committed')).rejects.toMatchObject({
      code: 'DATABASE_TRANSACTION_FAILED',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(['ECONNRESET', 'ETIMEDOUT', '57P01'])(
    'reports uncertain commit after %s',
    async (code) => {
      const fixture = createFixture();

      fixture.query
        .mockResolvedValueOnce({
          command: 'BEGIN',
        })
        .mockRejectedValueOnce({ code });

      await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
        code: 'DATABASE_COMMIT_UNKNOWN',
        retryable: false,
      });

      expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

      expect(fixture.connect).toHaveBeenCalledTimes(1);
    },
  );

  it('preserves serialization failure at commit', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: '40001',
      });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_CONFLICT',
      retryable: true,
    });

    expect(fixture.connect).toHaveBeenCalledTimes(1);
  });

  it('prevents reuse of completed transactions', async () => {
    const fixture = createFixture();

    let saved: DatabaseQueryable | undefined;

    await runTransaction(fixture.pool, async (transaction) => {
      saved = transaction;
    });

    expect(saved).toBeDefined();

    await expect(saved?.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_CLOSED',
    });
  });

  it('rejects unfinished queries before commit', async () => {
    const fixture = createFixture();

    let completeQuery: (() => void) | undefined;

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            completeQuery = () =>
              resolve({
                command: 'SELECT',
                rows: [],
              });
          }),
      );

    let pending: Promise<unknown> | undefined;

    try {
      await expect(
        runTransaction(fixture.pool, async (transaction) => {
          pending = transaction.query('SELECT 1');
        }),
      ).rejects.toMatchObject({
        code: 'DATABASE_TRANSACTION_FAILED',
      });

      expect(fixture.query).not.toHaveBeenCalledWith('COMMIT');

      expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
    } finally {
      completeQuery?.();

      await pending;
    }
  });
});

describe('Transaction pool acquisition timeouts', () => {
  it.each([
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
  ])('normalizes acquisition timeout: %s', async (message) => {
    const fixture = createFixture();

    const operation = vi.fn().mockResolvedValue(undefined);

    fixture.connect.mockRejectedValueOnce(new Error(message));

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
      message: 'DATABASE_TIMEOUT',
      retryable: false,
    });

    expect(operation).not.toHaveBeenCalled();

    expect(fixture.query).not.toHaveBeenCalled();

    expect(fixture.release).not.toHaveBeenCalled();

    expect(fixture.connect).toHaveBeenCalledTimes(1);
  });

  it('allows a later transaction after acquisition timeout', async () => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce(new Error('timeout exceeded when trying to connect'));

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    const result = await runTransaction(fixture.pool, async () => 'recovered');

    expect(result).toBe('recovered');

    expect(fixture.connect).toHaveBeenCalledTimes(2);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });
});
