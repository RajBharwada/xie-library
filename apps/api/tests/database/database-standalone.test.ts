import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { Database } from '../../src/lib/database/database.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

function createClient() {
  const emitter = new EventEmitter();

  const identity = vi.fn().mockResolvedValue({
    rows: [{ valid: true }],
  });

  const application = vi.fn().mockResolvedValue({
    rows: [{ value: 42 }],
    rowCount: 1,
    command: 'SELECT',
    fields: [],
  });

  const release = vi.fn();

  const query = vi.fn((input: string | { text: string }) => {
    const text = typeof input === 'string' ? input : input.text;

    return text === DATABASE_IDENTITY_SQL ? identity() : application(input);
  });

  const client = Object.assign(emitter, {
    query,
    release,
  }) as unknown as PoolClient;

  return {
    emitter,
    identity,
    application,
    release,
    query,
    client,
  };
}

async function createFixture() {
  const initial = createClient();

  const runtime = createClient();

  const connect = vi.fn().mockResolvedValue(runtime.client).mockResolvedValueOnce(initial.client);

  const poolQuery = vi.fn().mockRejectedValue(new Error('Direct pool query is forbidden'));

  const end = vi.fn().mockResolvedValue(undefined);

  const pool = {
    connect,
    query: poolQuery,
    end,
  } as unknown as Pool;

  const database = new Database(pool);

  await database.initialize();

  return {
    database,
    initial,
    runtime,
    connect,
    poolQuery,
    end,
  };
}

describe('Verified standalone database queries', () => {
  it('verifies identity before executing application SQL', async () => {
    const fixture = await createFixture();

    const result = await fixture.database.query('SELECT $1::integer AS value', [42]);

    expect(result.rows).toEqual([{ value: 42 }]);

    expect(fixture.runtime.identity).toHaveBeenCalledTimes(1);

    expect(fixture.runtime.application).toHaveBeenCalledExactlyOnceWith({
      text: 'SELECT $1::integer AS value',
      values: [42],
      queryMode: 'extended',
    });

    expect(fixture.runtime.identity.mock.invocationCallOrder[0]).toBeLessThan(
      fixture.runtime.application.mock.invocationCallOrder[0]!,
    );

    expect(fixture.poolQuery).not.toHaveBeenCalled();

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(false);

    expect(fixture.runtime.emitter.listenerCount('error')).toBe(0);
  });

  it('rejects an invalid runtime identity before application SQL', async () => {
    const fixture = await createFixture();

    fixture.runtime.identity.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.runtime.application).not.toHaveBeenCalled();

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.runtime.emitter.listenerCount('error')).toBe(0);
  });

  it('discards connections when identity verification fails', async () => {
    const fixture = await createFixture();

    fixture.runtime.identity.mockRejectedValueOnce({
      code: 'ECONNRESET',
      message: 'Synthetic private connection information',
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.runtime.application).not.toHaveBeenCalled();

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('handles asynchronous connection failure during verification', async () => {
    const fixture = await createFixture();

    fixture.runtime.identity.mockImplementationOnce(async () => {
      fixture.runtime.emitter.emit('error', {
        code: 'ECONNRESET',
      });

      return {
        rows: [{ valid: true }],
      };
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.runtime.application).not.toHaveBeenCalled();

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('rejects a result following asynchronous connection loss', async () => {
    const fixture = await createFixture();

    fixture.runtime.application.mockImplementationOnce(async () => {
      fixture.runtime.emitter.emit('error', {
        code: 'ECONNRESET',
      });

      return {
        rows: [{ value: 42 }],
        rowCount: 1,
        command: 'SELECT',
        fields: [],
      };
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.runtime.emitter.listenerCount('error')).toBe(0);
  });

  it.each([
    ['57014', 'DATABASE_TIMEOUT'],
    ['23505', 'DATABASE_CONSTRAINT_VIOLATION'],
    ['42501', 'DATABASE_PERMISSION_DENIED'],
    ['ECONNRESET', 'DATABASE_UNAVAILABLE'],
    ['25P03', 'DATABASE_TIMEOUT'],
  ])('normalizes and discards after SQL failure %s', async (code, expected) => {
    const fixture = await createFixture();

    fixture.runtime.application.mockRejectedValueOnce({
      code,
      message: 'Synthetic private SQL information',
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: expected,
      message: expected,
    });

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.runtime.emitter.listenerCount('error')).toBe(0);
  });

  it('does not automatically retry a potentially committed write', async () => {
    const fixture = await createFixture();

    fixture.runtime.application.mockRejectedValueOnce({
      code: 'ECONNRESET',
    });

    await expect(
      fixture.database.query('UPDATE settings SET value = $1 WHERE key = $2', [
        '600',
        'duplicate_window_entry_only',
      ]),
    ).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      retryable: false,
    });

    expect(fixture.runtime.application).toHaveBeenCalledTimes(1);

    expect(fixture.connect).toHaveBeenCalledTimes(2);

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('verifies a replacement connection after failure', async () => {
    const fixture = await createFixture();

    fixture.runtime.identity.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(fixture.database.query('SELECT 42')).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    const replacement = createClient();

    fixture.connect.mockResolvedValueOnce(replacement.client);

    const result = await fixture.database.query('SELECT 42');

    expect(result.rows).toEqual([{ value: 42 }]);

    expect(replacement.identity).toHaveBeenCalledTimes(1);

    expect(replacement.application).toHaveBeenCalledTimes(1);

    expect(replacement.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('verifies every checkout without leaking listeners', async () => {
    const fixture = await createFixture();

    const existingListener = vi.fn();

    fixture.runtime.emitter.on('error', existingListener);

    for (let index = 0; index < 30; index += 1) {
      await fixture.database.query('SELECT 42');

      expect(fixture.runtime.emitter.listeners('error')).toEqual([existingListener]);
    }

    expect(fixture.runtime.identity).toHaveBeenCalledTimes(30);

    expect(fixture.runtime.application).toHaveBeenCalledTimes(30);

    expect(fixture.runtime.release).toHaveBeenCalledTimes(30);

    expect(fixture.poolQuery).not.toHaveBeenCalled();
  });

  it('drains an accepted query awaiting connection acquisition', async () => {
    const fixture = await createFixture();

    let resolve!: (client: PoolClient) => void;

    const acquisition = new Promise<PoolClient>((done) => {
      resolve = done;
    });

    fixture.connect.mockReturnValueOnce(acquisition);

    const operation = fixture.database.query('SELECT 42');

    const shutdown = fixture.database.close();

    try {
      expect(fixture.database.getState()).toBe('closing');

      expect(fixture.end).not.toHaveBeenCalled();
    } finally {
      resolve(fixture.runtime.client);

      await Promise.allSettled([operation, shutdown]);
    }

    expect((await operation).rows).toEqual([{ value: 42 }]);

    expect(fixture.runtime.identity).toHaveBeenCalledTimes(1);

    expect(fixture.runtime.release).toHaveBeenCalledExactlyOnceWith(false);

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.database.getState()).toBe('closed');
  });
});
