import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { Pool, PoolClient } from 'pg';

import {
  acquireVerifiedConnection,
  ConnectionFailureTracker,
} from '../../src/lib/database/connection.js';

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

  const pool = {
    connect,
  } as unknown as Pick<Pool, 'connect'>;

  return {
    emitter,
    query,
    release,
    client,
    connect,
    pool,
  };
}

describe('Verified database connection acquisition', () => {
  it('acquires and verifies a connection', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    expect(lease.client).toBe(fixture.client);

    expect(fixture.connect).toHaveBeenCalledTimes(1);

    expect(fixture.query).toHaveBeenCalledExactlyOnceWith(DATABASE_IDENTITY_SQL);

    expect(fixture.release).not.toHaveBeenCalled();

    lease.release();
  });

  it('installs the error listener before identity verification', async () => {
    const fixture = createFixture();

    fixture.query.mockImplementationOnce(async () => {
      expect(fixture.emitter.listenerCount('error')).toBe(1);

      return {
        rows: [{ valid: true }],
      };
    });

    const lease = await acquireVerifiedConnection(fixture.pool);

    lease.release();
  });

  it('releases a healthy connection normally', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    lease.release();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(false);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('supports explicit connection discard', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    lease.release(true);

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('prevents double release', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    lease.release();
    lease.release();
    lease.release(true);

    expect(fixture.release).toHaveBeenCalledTimes(1);
  });

  it('retains the error listener during connection release', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    fixture.release.mockImplementationOnce(() => {
      expect(fixture.emitter.listenerCount('error')).toBe(1);
    });

    lease.release();

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('rejects invalid database identity and discards the connection', async () => {
    const fixture = createFixture();

    fixture.query.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('normalizes connection acquisition failures', async () => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce({
      code: 'ECONNREFUSED',
      message: 'synthetic private connection details',
    });

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.release).not.toHaveBeenCalled();
  });

  it('normalizes connection acquisition timeouts', async () => {
    const fixture = createFixture();

    fixture.connect.mockRejectedValueOnce(new Error('timeout exceeded when trying to connect'));

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_TIMEOUT',
    });

    expect(fixture.release).not.toHaveBeenCalled();
  });

  it('discards connections when identity queries fail', async () => {
    const fixture = createFixture();

    fixture.query.mockRejectedValueOnce({
      code: '42501',
      message: 'synthetic private database detail',
    });

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_PERMISSION_DENIED',
      message: 'DATABASE_PERMISSION_DENIED',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('detects connection errors during identity verification', async () => {
    const fixture = createFixture();

    fixture.query.mockImplementationOnce(async () => {
      fixture.emitter.emit('error', {
        code: '57P01',
      });

      return {
        rows: [{ valid: true }],
      };
    });

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);

    expect(fixture.emitter.listenerCount('error')).toBe(0);
  });

  it('automatically discards a failed checked-out connection', async () => {
    const fixture = createFixture();

    const lease = await acquireVerifiedConnection(fixture.pool);

    fixture.emitter.emit('error', {
      code: '25P03',
    });

    expect(() => lease.connection.assertHealthy()).toThrow('DATABASE_TIMEOUT');

    lease.release();

    expect(fixture.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('verifies identity again on subsequent acquisition', async () => {
    const fixture = createFixture();

    const first = await acquireVerifiedConnection(fixture.pool);

    first.release();

    fixture.query.mockResolvedValueOnce({
      rows: [{ valid: false }],
    });

    await expect(acquireVerifiedConnection(fixture.pool)).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });

    expect(fixture.query).toHaveBeenCalledTimes(2);

    expect(fixture.release.mock.calls).toEqual([[false], [true]]);
  });
});

describe('Connection failure tracking', () => {
  it('starts without a connection failure', () => {
    const tracker = new ConnectionFailureTracker();

    expect(tracker.error).toBeUndefined();

    expect(() => tracker.assertHealthy()).not.toThrow();
  });

  it('normalizes connection errors', () => {
    const tracker = new ConnectionFailureTracker();

    tracker.handleError({
      code: '57P01',
      message: 'synthetic private error',
    });

    expect(tracker.error).toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });
  });

  it('preserves the first connection failure', () => {
    const tracker = new ConnectionFailureTracker();

    tracker.handleError({
      code: '25P03',
    });

    const first = tracker.error;

    tracker.handleError({
      code: '57P01',
    });

    expect(tracker.error).toBe(first);

    expect(tracker.error?.code).toBe('DATABASE_TIMEOUT');
  });
});
