import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { PostgresTotpRepository } from '../../src/auth/repositories/postgres-totp.repository.js';

const staffId = '12345678-1234-4234-8234-123456789abc';

const hash = 'a'.repeat(64);

const now = new Date('2026-01-01T00:00:00.000Z');

function fixture() {
  const query = vi.fn();

  const database = {
    query,
  } as unknown as DatabaseQueryable;

  return {
    query,
    repository: new PostgresTotpRepository(database),
  };
}

function result(rows: unknown[], rowCount = rows.length) {
  return { rows, rowCount };
}

function challenge() {
  return {
    id_hash: hash,
    staff_id: staffId,
    created_at: now,
    expires_at: new Date(now.getTime() + 300_000),
    attempts: 0,
    consumed_at: null,
  };
}

describe('PostgreSQL TOTP challenge repository', () => {
  it('returns null for a missing challenge', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([]));

    expect(await f.repository.find(hash)).toBeNull();
  });

  it('maps and locks a persisted challenge', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([challenge()]));

    expect(await f.repository.findAndLock(hash)).toEqual({
      idHash: hash,
      staffId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 300_000),
      attempts: 0,
      consumedAt: null,
    });

    expect(f.query.mock.calls[0]?.[0]).toContain('FOR UPDATE');
  });

  it('rejects invalid challenge hashes before querying', async () => {
    const f = fixture();

    await expect(f.repository.find('invalid')).rejects.toThrow();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('rejects malformed persisted attempt counts', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([{ ...challenge(), attempts: 6 }]));

    await expect(f.repository.find(hash)).rejects.toThrow();
  });

  it('rejects excessive persisted challenge lifetimes', async () => {
    const f = fixture();

    f.query.mockResolvedValue(
      result([
        {
          ...challenge(),
          expires_at: new Date(now.getTime() + 300_001),
        },
      ]),
    );

    await expect(f.repository.find(hash)).rejects.toThrow();
  });

  it('rejects a mismatched persisted challenge identity', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([{ ...challenge(), id_hash: 'b'.repeat(64) }]));

    await expect(f.repository.find(hash)).rejects.toThrow();
  });

  it('locks staff before replacing a pending challenge', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce(result([{ id: staffId }]))
      .mockResolvedValueOnce(result([], 1))
      .mockResolvedValueOnce(result([], 1));

    await f.repository.replacePending(staffId, hash, now);

    expect(f.query).toHaveBeenCalledTimes(3);

    expect(f.query.mock.calls[0]?.[0]).toContain('FOR UPDATE OF s, p');

    expect(f.query.mock.calls[1]?.[0]).toContain('consumed_at IS NULL');

    expect(f.query.mock.calls[2]?.[1]).toEqual([
      hash,
      staffId,
      now,
      new Date(now.getTime() + 300_000),
    ]);
  });

  it('rejects challenge creation for an ineligible account', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([]));

    await expect(f.repository.replacePending(staffId, hash, now)).rejects.toThrow();

    expect(f.query).toHaveBeenCalledTimes(1);
  });

  it('rejects an unsuccessful challenge insert', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce(result([{ id: staffId }]))
      .mockResolvedValueOnce(result([], 0))
      .mockResolvedValueOnce(result([], 0));

    await expect(f.repository.replacePending(staffId, hash, now)).rejects.toThrow();
  });

  it('records failures with a bounded attempt count', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 1));

    expect(await f.repository.recordFailure(hash, staffId, now)).toBe(true);

    const sql = f.query.mock.calls[0]?.[0];

    expect(sql).toContain('attempts = attempts + 1');
    expect(sql).toContain('attempts + 1 >= 5');
    expect(sql).toContain('attempts < 5');
    expect(sql).toContain('expires_at >');
    expect(sql).toContain('consumed_at IS NULL');
  });

  it('returns false when failure accounting is rejected', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 0));

    expect(await f.repository.recordFailure(hash, staffId, now)).toBe(false);
  });

  it('consumes only a matching usable challenge', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 1));

    expect(await f.repository.consume(hash, staffId, now)).toBe(true);

    const sql = f.query.mock.calls[0]?.[0];

    expect(sql).toContain('staff_id = $2::uuid');
    expect(sql).toContain('consumed_at IS NULL');
    expect(sql).toContain('attempts < 5');
    expect(sql).toContain('expires_at >');
  });

  it('returns false for an unavailable challenge', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 0));

    expect(await f.repository.consume(hash, staffId, now)).toBe(false);
  });

  it('rejects unexpected mutation cardinality', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 2));

    await expect(f.repository.consume(hash, staffId, now)).rejects.toThrow();
  });

  it('reads an unused replay counter', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([{ last_used_step: null }]));

    expect(await f.repository.readLastUsedStep(staffId)).toBeNull();
  });

  it('preserves replay counters beyond safe JavaScript integers', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([{ last_used_step: '9007199254740993' }]));

    expect(await f.repository.readLastUsedStep(staffId)).toBe(9007199254740993n);
  });

  it('rejects invalid persisted replay counters', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([{ last_used_step: '-1' }]));

    await expect(f.repository.readLastUsedStep(staffId)).rejects.toThrow();
  });

  it('advances the replay counter conditionally', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 1));

    expect(await f.repository.advanceLastUsedStep(staffId, 123n)).toBe(true);

    expect(f.query.mock.calls[0]?.[0]).toContain('totp_last_used_step < $2::bigint');

    expect(f.query.mock.calls[0]?.[1]).toEqual([staffId, '123']);
  });

  it('rejects replay counter reuse', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 0));

    expect(await f.repository.advanceLastUsedStep(staffId, 123n)).toBe(false);
  });

  it('rejects counters beyond PostgreSQL bigint range', async () => {
    const f = fixture();

    await expect(f.repository.advanceLastUsedStep(staffId, 1n << 63n)).rejects.toThrow();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('deletes expired challenges at the expiration boundary', async () => {
    const f = fixture();

    f.query.mockResolvedValue(result([], 3));

    expect(await f.repository.deleteExpired(now)).toBe(3);

    expect(f.query.mock.calls[0]?.[0]).toContain('expires_at <=');
  });
});
