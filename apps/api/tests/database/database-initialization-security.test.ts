import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import { Database } from '../../src/lib/database/database.js';

import { DATABASE_IDENTITY_SQL } from '../../src/lib/database/identity.js';

function createFixture() {
  const emitter = new EventEmitter();

  const query = vi.fn().mockResolvedValue({
    rows: [{ valid: true }],
  });

  const release = vi.fn();

  const client = Object.assign(emitter, {
    query,
    release,
  }) as unknown as PoolClient;

  const connect = vi.fn().mockResolvedValue(client);

  const end = vi.fn().mockResolvedValue(undefined);

  const pool = {
    connect,
    end,
  } as unknown as Pool;

  return {
    database: new Database(pool),
    emitter,
    query,
    release,
    connect,
    end,
  };
}

describe('Verified database initialization', () => {
  it('verifies identity with an active error listener', async () => {
    const fixture = createFixture();

    fixture.query.mockImplementationOnce(async () => {
      expect(fixture.emitter.listenerCount('error')).toBe(1);

      return {
        rows: [{ valid: true }],
      };
    });

    await fixture.database.initialize();

    expect(fixture.query).toHaveBeenCalledExactlyOnceWith(DATABASE_IDENTITY_SQL);

    expect(fixture.database.getState()).toBe('ready');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('rejects asynchronous connection failure during verification', async () => {
    const fixture = createFixture();

    fixture.query.mockImplementationOnce(async () => {
      fixture.emitter.emit('error', {
        code: 'ECONNRESET',
        message: 'Synthetic private connection detail',
      });

      return {
        rows: [{ valid: true }],
      };
    });

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.database.getState()).toBe('failed');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('discards invalid database identity exactly once', async () => {
    const fixture = createFixture();

    fixture.query.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.database.getState()).toBe('failed');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('preserves existing connection error listeners', async () => {
    const fixture = createFixture();

    const existingListener = vi.fn();

    fixture.emitter.on('error', existingListener);

    await fixture.database.initialize();

    expect(fixture.emitter.listeners('error')).toEqual([existingListener]);
  });

  it('remains fail-closed after verification failure', async () => {
    const fixture = createFixture();

    fixture.query.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    const first = fixture.database.initialize();

    await expect(first).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    const second = fixture.database.initialize();

    expect(second).toBe(first);

    await expect(second).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    expect(fixture.release).toHaveBeenCalledTimes(1);
  });

  it('does not become ready when connection release fails', async () => {
    const fixture = createFixture();

    fixture.release.mockImplementationOnce(() => {
      throw new Error('Synthetic private release failure');
    });

    await expect(fixture.database.initialize()).rejects.toMatchObject({
      code: 'DATABASE_ERROR',
      message: 'DATABASE_ERROR',
    });

    expect(fixture.database.getState()).toBe('failed');

    expect(fixture.release).toHaveBeenCalledTimes(1);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('completes shutdown after failed initialization', async () => {
    const fixture = createFixture();

    fixture.query.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    const initialization = fixture.database.initialize();

    const failure = expect(initialization).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    const shutdown = fixture.database.close();

    await failure;

    await shutdown;

    expect(fixture.database.getState()).toBe('closed');

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.end).toHaveBeenCalledTimes(1);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });
});
