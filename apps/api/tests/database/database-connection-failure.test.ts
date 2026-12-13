import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { normalizeDatabaseError } from '../../src/lib/database/errors.js';

import { runTransaction } from '../../src/lib/database/transaction.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

function createFixture() {
  const emitter = new EventEmitter();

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
    emitter,
    query,
    identityQuery,
    release,
    connect,
    pool,
  };
}

describe('Database connection failure regression', () => {
  it.each(['25P03', '57P05'])('normalizes termination timeout %s', (code) => {
    const error = normalizeDatabaseError({
      code,
      message: 'Synthetic private detail',
    });

    expect(error).toMatchObject({
      code: 'DATABASE_TIMEOUT',
      message: 'DATABASE_TIMEOUT',
      retryable: false,
    });
  });

  it('handles asynchronous idle transaction termination', async () => {
    const fixture = createFixture();

    await expect(
      runTransaction(fixture.pool, async (transaction) => {
        fixture.emitter.emit('error', {
          code: '25P03',
        });

        await transaction.query('SELECT 1');
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    expect(fixture.query).not.toHaveBeenCalledWith('COMMIT');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('rejects a successful callback after connection loss', async () => {
    const fixture = createFixture();

    await expect(
      runTransaction(fixture.pool, async () => {
        fixture.emitter.emit('error', {
          code: 'ECONNRESET',
        });

        return 'must not commit';
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.query).not.toHaveBeenCalledWith('COMMIT');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('preserves the first asynchronous connection failure', async () => {
    const fixture = createFixture();

    await expect(
      runTransaction(fixture.pool, async () => {
        fixture.emitter.emit('error', {
          code: '25P03',
        });

        fixture.emitter.emit('error', {
          code: 'ECONNRESET',
        });
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('discards a connection terminated by a query timeout', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockRejectedValueOnce({
        code: '25P03',
      });

    await expect(
      runTransaction(fixture.pool, async (transaction) => {
        await transaction.query('SELECT 1');
      }),
    ).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.query).not.toHaveBeenCalledWith('ROLLBACK');
  });

  it('retains uncertain commit classification', async () => {
    const fixture = createFixture();

    fixture.query
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockImplementationOnce(async () => {
        fixture.emitter.emit('error', {
          code: 'ECONNRESET',
        });

        throw {
          code: 'ECONNRESET',
        };
      });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_COMMIT_UNKNOWN',
      retryable: false,
    });

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('does not leak error listeners across transactions', async () => {
    const fixture = createFixture();

    const existingListener = vi.fn();

    fixture.emitter.on('error', existingListener);

    for (let index = 0; index < 30; index += 1) {
      await runTransaction(fixture.pool, async () => {
        expect(fixture.emitter.listenerCount('error')).toBe(2);
      });

      expect(fixture.emitter.listenerCount('error')).toBe(1);
    }

    expect(fixture.emitter.listeners('error')).toEqual([existingListener]);

    expect(fixture.release).toHaveBeenCalledTimes(30);
  });

  it('removes its listener after callback failure', async () => {
    const fixture = createFixture();

    const failure = new Error('Synthetic application failure');

    await expect(
      runTransaction(fixture.pool, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(fixture.emitter.listenerCount('error')).toBe(0);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('removes its listener when BEGIN fails', async () => {
    const fixture = createFixture();

    fixture.query.mockRejectedValueOnce({
      code: 'ECONNRESET',
    });

    await expect(runTransaction(fixture.pool, async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.emitter.listenerCount('error')).toBe(0);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });
});
