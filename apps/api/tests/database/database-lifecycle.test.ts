import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { Database } from '../../src/lib/database/database.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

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

  const emitter = new EventEmitter();

  const client = Object.assign(emitter, {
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
    rows: [{ value: 1 }],
    rowCount: 1,
    command: 'SELECT',
    fields: [],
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
    clientQuery,
    transactionQuery,
    connect,
    release,
    query,
    end,
  };
}

describe('Database lifecycle', () => {
  it('starts in the created state', () => {
    const { database } = createFixture();

    expect(database.getState()).toBe('created');
  });

  it('initializes and verifies identity', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    expect(fixture.database.getState()).toBe('ready');

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('shares concurrent initialization', async () => {
    const fixture = createFixture();

    const first = fixture.database.initialize();

    const second = fixture.database.initialize();

    expect(first).toBe(second);

    await Promise.all([first, second]);

    expect(fixture.connect).toHaveBeenCalledTimes(1);
  });

  it('does not reconnect when already initialized', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    await fixture.database.initialize();

    expect(fixture.connect).toHaveBeenCalledTimes(1);
  });

  it('rejects queries before initialization', async () => {
    const fixture = createFixture();

    await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.query).not.toHaveBeenCalled();
  });

  it('rejects transactions before initialization', async () => {
    const fixture = createFixture();

    await expect(fixture.database.transaction(async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.connect).not.toHaveBeenCalled();
  });

  it('fails closed when identity is invalid', async () => {
    const fixture = createFixture();

    fixture.clientQuery.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.database.getState()).toBe('failed');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });
  });

  it('normalizes initialization failures', async () => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce({
      code: 'ECONNREFUSED',
    });

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.database.getState()).toBe('failed');
  });

  it('executes parameterized queries when ready', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    const result = await fixture.database.query('SELECT $1::integer AS value', [1]);

    expect(result.rows).toEqual([{ value: 1 }]);

    expect(fixture.query).toHaveBeenCalledWith({
      text: 'SELECT $1::integer AS value',
      values: [1],
      queryMode: 'extended',
    });
  });

  it('normalizes runtime query failures', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    fixture.query.mockRejectedValueOnce({
      code: '57014',
      message: 'synthetic private detail',
    });

    await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
      message: 'DATABASE_TIMEOUT',
    });
  });

  it('exposes connection pool statistics', () => {
    const { database } = createFixture();

    expect(database.getStats()).toEqual({
      total: 1,
      idle: 1,
      waiting: 0,
    });
  });

  it('delegates transactions to the transaction manager', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    fixture.transactionQuery
      .mockResolvedValueOnce({
        command: 'BEGIN',
      })
      .mockResolvedValueOnce({
        command: 'COMMIT',
      });

    const result = await fixture.database.transaction(async () => 'committed');

    expect(result).toBe('committed');

    expect(fixture.connect).toHaveBeenCalledTimes(2);
  });

  it('closes the connection pool', async () => {
    const fixture = createFixture();

    await fixture.database.initialize();

    await fixture.database.close();

    expect(fixture.database.getState()).toBe('closed');

    expect(fixture.end).toHaveBeenCalledTimes(1);
  });

  it('supports shutdown before initialization', async () => {
    const fixture = createFixture();

    await fixture.database.close();

    expect(fixture.database.getState()).toBe('closed');

    expect(fixture.connect).not.toHaveBeenCalled();
  });

  it('shares concurrent shutdown calls', async () => {
    const fixture = createFixture();

    const first = fixture.database.close();

    const second = fixture.database.close();

    expect(first).toBe(second);

    await Promise.all([first, second]);

    expect(fixture.end).toHaveBeenCalledTimes(1);
  });

  it('rejects queries after shutdown', async () => {
    const fixture = createFixture();

    await fixture.database.close();

    await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_CLOSED',
    });
  });

  it('rejects transactions after shutdown', async () => {
    const fixture = createFixture();

    await fixture.database.close();

    await expect(fixture.database.transaction(async () => undefined)).rejects.toMatchObject({
      code: 'DATABASE_CLOSED',
    });
  });

  it('rejects initialization after shutdown', async () => {
    const fixture = createFixture();

    await fixture.database.close();

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_CLOSED',
    });
  });

  it('handles shutdown during initialization', async () => {
    const fixture = createFixture();

    const initialization = fixture.database.initialize();

    const shutdown = fixture.database.close();

    await Promise.all([initialization, shutdown]);

    expect(fixture.database.getState()).toBe('closed');

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.release).toHaveBeenCalledTimes(1);
  });

  it('normalizes shutdown failures', async () => {
    const fixture = createFixture();

    fixture.end.mockRejectedValueOnce({
      code: 'ECONNRESET',
    });

    await expect(fixture.database.close()).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.database.getState()).toBe('failed');
  });
});

describe('Database pool timeout handling', () => {
  it.each([
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
  ])('normalizes initialization timeout: %s', async (message) => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce(new Error(message));

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
      message: 'DATABASE_TIMEOUT',
      retryable: false,
    });

    expect(fixture.database.getState()).toBe('failed');

    expect(fixture.release).not.toHaveBeenCalled();

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    await fixture.database.close();
  });

  it.each([
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
  ])('normalizes standalone query timeout: %s', async (message) => {
    const fixture = createFixture();

    await fixture.database.initialize();

    fixture.connect.mockRejectedValueOnce(new Error(message));

    await expect(fixture.database.query('SELECT 1')).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
      message: 'DATABASE_TIMEOUT',
      retryable: false,
    });

    expect(fixture.query).not.toHaveBeenCalled();

    expect(fixture.database.getState()).toBe('ready');

    const result = await fixture.database.query('SELECT 1');

    expect(result.rows).toEqual([{ value: 1 }]);

    await fixture.database.close();
  });
});
