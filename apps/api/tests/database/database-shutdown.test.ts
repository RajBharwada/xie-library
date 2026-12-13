import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { EventEmitter } from 'node:events';

import { Database } from '../../src/lib/database/database.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;

  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

function createFixture() {
  const clientQuery = vi.fn().mockResolvedValue({
    rows: [{ valid: true }],
  });

  const transactionQuery = vi.fn().mockImplementation(async (text: string) => ({
    command: text.split(' ')[0],
    rows: [],
    rowCount: 0,
    fields: [],
  }));

  const release = vi.fn();

  const client = Object.assign(new EventEmitter(), {
    query: (input: string | { text: string }) => {
      if (input === DATABASE_IDENTITY_SQL) {
        return clientQuery(input);
      }

      return typeof input === 'string' ? transactionQuery(input) : query(input);
    },
    release,
  }) as unknown as PoolClient;

  const connect = vi.fn().mockResolvedValue(client);

  const query = vi.fn().mockResolvedValue({
    rows: [{ value: 42 }],
    rowCount: 1,
    command: 'SELECT',
  });

  const end = vi.fn().mockResolvedValue(undefined);

  const pool = {
    connect,
    query: vi.fn().mockRejectedValue(new Error('Direct pool.query must not be used')),
    end,
    totalCount: 1,
    idleCount: 1,
    waitingCount: 0,
  } as unknown as Pool;

  return {
    database: new Database(pool),
    client,
    clientQuery,
    transactionQuery,
    release,
    connect,
    query,
    end,
  };
}

describe('Graceful database shutdown', () => {
  it('rejects new operations immediately after shutdown begins', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const gate = deferred<void>();

    fixture.end.mockReturnValueOnce(gate.promise);

    const shutdown = fixture.database.close();

    try {
      expect(fixture.database.getState()).toBe('closing');

      await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
        code: 'DATABASE_CLOSED',
      });

      await expect(fixture.database.transaction(async () => undefined)).rejects.toMatchObject({
        code: 'DATABASE_CLOSED',
      });

      await expect(fixture.database.initialize()).rejects.toMatchObject({
        code: 'DATABASE_CLOSED',
      });

      expect(fixture.query).not.toHaveBeenCalled();
    } finally {
      gate.resolve(undefined);

      await shutdown;
    }

    expect(fixture.database.getState()).toBe('closed');
  });

  it('drains accepted standalone queries before ending the pool', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const gate = deferred<{
      rows: { value: number }[];
    }>();

    fixture.query.mockReturnValueOnce(gate.promise);

    const operation = fixture.database.query('SELECT 42');

    const shutdown = fixture.database.close();

    try {
      await Promise.resolve();
      await Promise.resolve();

      expect(fixture.database.getState()).toBe('closing');

      expect(fixture.end).not.toHaveBeenCalled();
    } finally {
      gate.resolve({
        rows: [{ value: 42 }],
      });

      await Promise.allSettled([operation, shutdown]);
    }

    expect((await operation).rows).toEqual([{ value: 42 }]);

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.database.getState()).toBe('closed');
  });

  it('drains accepted transactions before ending the pool', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    fixture.transactionQuery
      .mockResolvedValueOnce({ command: 'BEGIN' })
      .mockResolvedValueOnce({ command: 'COMMIT' });

    const entered = deferred<void>();

    const gate = deferred<void>();

    const operation = fixture.database.transaction(async () => {
      entered.resolve(undefined);

      await gate.promise;

      return 'committed';
    });

    await Promise.race([
      entered.promise,
      operation.then(() => {
        throw new Error('Transaction completed before entering the callback');
      }),
    ]);

    const shutdown = fixture.database.close();

    try {
      await Promise.resolve();
      await Promise.resolve();

      expect(fixture.end).not.toHaveBeenCalled();

      expect(fixture.database.getState()).toBe('closing');
    } finally {
      gate.resolve(undefined);

      await Promise.allSettled([operation, shutdown]);
    }

    expect(await operation).toBe('committed');

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.database.getState()).toBe('closed');
  });

  it('waits for accepted transactions awaiting a connection', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const acquisition = deferred<PoolClient>();

    fixture.connect.mockReturnValueOnce(acquisition.promise);

    fixture.transactionQuery
      .mockResolvedValueOnce({ command: 'BEGIN' })
      .mockResolvedValueOnce({ command: 'COMMIT' });

    const operation = fixture.database.transaction(async () => 42);

    const shutdown = fixture.database.close();

    try {
      await Promise.resolve();
      await Promise.resolve();

      expect(fixture.end).not.toHaveBeenCalled();
    } finally {
      acquisition.resolve(fixture.client);

      await Promise.allSettled([operation, shutdown]);
    }

    expect(await operation).toBe(42);

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.database.getState()).toBe('closed');
  });

  it('continues shutdown when an accepted operation fails', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const gate = deferred<never>();

    fixture.query.mockReturnValueOnce(gate.promise);

    const operation = fixture.database.query('SELECT 1');

    const failure = expect(operation).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    const shutdown = fixture.database.close();

    await vi.waitFor(() => {
      expect(fixture.query).toHaveBeenCalledTimes(1);
    });

    gate.reject({
      code: '57014',
    });

    await failure;

    await shutdown;

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.database.getState()).toBe('closed');
  });

  it('shares shutdown while accepted operations are draining', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const gate = deferred<{
      rows: { value: number }[];
    }>();

    fixture.query.mockReturnValueOnce(gate.promise);

    const operation = fixture.database.query('SELECT 42');

    const first = fixture.database.close();

    const second = fixture.database.close();

    try {
      expect(first).toBe(second);
    } finally {
      gate.resolve({
        rows: [{ value: 42 }],
      });

      await Promise.allSettled([operation, first, second]);
    }

    expect(fixture.end).toHaveBeenCalledTimes(1);
  });
});
