import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { runTransaction } from '../../src/lib/database/transaction.js';
import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

function createFixture() {
  const emitter = new EventEmitter();

  const identityQuery = vi.fn().mockResolvedValue({
    rows: [{ valid: true }],
  });

  const transactionQuery = vi.fn().mockImplementation(async (input: string | { text: string }) => {
    const text = typeof input === 'string' ? input : input.text;

    return {
      command: text.split(' ')[0],
      rows: [],
      rowCount: 0,
      fields: [],
    };
  });

  const query = vi.fn((input: string | { text: string }) =>
    input === DATABASE_IDENTITY_SQL ? identityQuery(input) : transactionQuery(input),
  );

  const release = vi.fn();

  const client = Object.assign(emitter, {
    query,
    release,
  }) as unknown as PoolClient;

  const connect = vi.fn().mockResolvedValue(client);

  const pool = {
    connect,
  } as unknown as Pick<Pool, 'connect'>;

  return {
    emitter,
    identityQuery,
    transactionQuery,
    query,
    release,
    client,
    connect,
    pool,
  };
}

describe('Verified transaction security', () => {
  it('verifies identity before BEGIN and callback execution', async () => {
    const fixture = createFixture();

    const operation = vi.fn().mockResolvedValue('committed');

    const result = await runTransaction(fixture.pool, operation);

    expect(result).toBe('committed');

    expect(fixture.query.mock.calls).toEqual([
      [DATABASE_IDENTITY_SQL],
      ['BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE'],
      ['COMMIT'],
    ]);

    expect(fixture.transactionQuery.mock.invocationCallOrder[0]).toBeLessThan(
      operation.mock.invocationCallOrder[0]!,
    );

    expect(operation).toHaveBeenCalledTimes(1);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it.each([
    { rows: [{ valid: false }] },
    { rows: [] },
    { rows: [{ valid: true }, { valid: true }] },
    { rows: [{ valid: 'true' }] },
  ])('rejects invalid identity response %#', async (response) => {
    const fixture = createFixture();

    fixture.identityQuery.mockResolvedValueOnce(response);

    const operation = vi.fn().mockResolvedValue(undefined);

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
      retryable: false,
    });

    expect(fixture.transactionQuery).not.toHaveBeenCalled();

    expect(operation).not.toHaveBeenCalled();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('sanitizes identity verification failures', async () => {
    const fixture = createFixture();

    fixture.identityQuery.mockRejectedValueOnce({
      code: 'ECONNRESET',
      message: 'Synthetic private database information',
    });

    const operation = vi.fn().mockResolvedValue(undefined);

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });

    expect(operation).not.toHaveBeenCalled();

    expect(fixture.transactionQuery).not.toHaveBeenCalled();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('rejects asynchronous connection loss during identity verification', async () => {
    const fixture = createFixture();

    fixture.identityQuery.mockImplementationOnce(async () => {
      fixture.emitter.emit('error', {
        code: 'ECONNRESET',
      });

      return {
        rows: [{ valid: true }],
      };
    });

    const operation = vi.fn().mockResolvedValue(undefined);

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(operation).not.toHaveBeenCalled();

    expect(fixture.transactionQuery).not.toHaveBeenCalled();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('verifies a replacement connection after identity failure', async () => {
    const fixture = createFixture();

    fixture.identityQuery.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    const operation = vi.fn().mockResolvedValue('recovered');

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    const replacement = createFixture();

    fixture.connect.mockResolvedValueOnce(replacement.client);

    const result = await runTransaction(fixture.pool, operation);

    expect(result).toBe('recovered');

    expect(operation).toHaveBeenCalledTimes(1);

    expect(fixture.connect).toHaveBeenCalledTimes(2);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(replacement.identityQuery).toHaveBeenCalledTimes(1);

    expect(replacement.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('verifies every transaction checkout without leaking listeners', async () => {
    const fixture = createFixture();

    const existingListener = vi.fn();

    fixture.emitter.on('error', existingListener);

    for (let index = 0; index < 30; index += 1) {
      await runTransaction(fixture.pool, async () => {
        expect(fixture.emitter.listenerCount('error')).toBe(2);
      });

      expect(fixture.emitter.listeners('error')).toEqual([existingListener]);
    }

    expect(fixture.identityQuery).toHaveBeenCalledTimes(30);

    expect(fixture.transactionQuery).toHaveBeenCalledTimes(60);

    expect(fixture.release).toHaveBeenCalledTimes(30);
  });

  it('does not retry a transaction after identity failure', async () => {
    const fixture = createFixture();

    fixture.identityQuery.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    const operation = vi.fn().mockResolvedValue(undefined);

    await expect(runTransaction(fixture.pool, operation)).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    expect(fixture.identityQuery).toHaveBeenCalledTimes(1);

    expect(operation).not.toHaveBeenCalled();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });
});
