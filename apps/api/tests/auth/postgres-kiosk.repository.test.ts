import { describe, expect, it, vi } from 'vitest';

import type { Pool } from 'pg';

import { PostgresKioskDeviceRepository } from '../../src/auth/repositories/postgres-kiosk.repository.js';

const id = '11111111-1111-4111-8111-111111111111';
const tokenHash = 'a'.repeat(64);

const createdAt = new Date('2026-01-01T00:00:00Z');
const now = new Date('2026-12-13T00:00:00Z');

const row = {
  id,
  name: 'Synthetic kiosk',
  token_hash: tokenHash,
  is_active: true,
  last_seen: null,
  created_at: createdAt,
};

function fixture(rows: unknown[] = [], rowCount: number | null = rows.length) {
  const query = vi.fn(async (_sql: string, _values: unknown[]) => ({
    rows,
    rowCount,
  }));

  const database = {
    query,
  } as unknown as Pick<Pool, 'query'>;

  return {
    query,
    repository: new PostgresKioskDeviceRepository(database),
  };
}

describe('PostgreSQL kiosk repository', () => {
  it('maps database fields to the repository contract', async () => {
    const { repository } = fixture([row]);

    expect(await repository.findById(id)).toEqual({
      id,
      name: row.name,
      tokenHash,
      isActive: true,
      lastSeen: null,
      createdAt,
    });
  });

  it('uses a parameterized device identity lookup', async () => {
    const { repository, query } = fixture([row]);

    await repository.findById(id);

    const [sql, values] = query.mock.calls[0]!;

    expect(sql).toContain('FROM public.kiosk_devices');
    expect(sql).toContain('WHERE id = $1');
    expect(sql).not.toContain(id);
    expect(values).toEqual([id]);
  });

  it('uses a parameterized credential hash lookup', async () => {
    const { repository, query } = fixture([row]);

    await repository.findByTokenHash(tokenHash);

    const [sql, values] = query.mock.calls[0]!;

    expect(sql).toContain('WHERE token_hash = $1');
    expect(sql).not.toContain(tokenHash);
    expect(values).toEqual([tokenHash]);
  });

  it('returns null for an unknown device', async () => {
    const { repository } = fixture();

    expect(await repository.findById(id)).toBeNull();
  });

  it('returns null for an unknown credential', async () => {
    const { repository } = fixture();

    expect(await repository.findByTokenHash(tokenHash)).toBeNull();
  });

  it('preserves inactive device state', async () => {
    const { repository } = fixture([{ ...row, is_active: false }]);

    expect((await repository.findById(id))?.isActive).toBe(false);
  });

  it('preserves last-seen timestamps', async () => {
    const { repository } = fixture([{ ...row, last_seen: now }]);

    expect((await repository.findById(id))?.lastSeen).toEqual(now);
  });

  it('rejects unexpected lookup cardinality', async () => {
    const { repository } = fixture([row, row]);

    await expect(repository.findById(id)).rejects.toThrow('cardinality');
  });

  it('rejects unexpected credential lookup cardinality', async () => {
    const { repository } = fixture([row, row]);

    await expect(repository.findByTokenHash(tokenHash)).rejects.toThrow('cardinality');
  });

  it.each([
    '',
    'invalid',
    "' OR TRUE --",
    'a'.repeat(63),
    'a'.repeat(65),
    'A'.repeat(64),
    'a'.repeat(64) + '\n',
    'g'.repeat(64),
  ])('rejects malformed hashes before querying', async (hash) => {
    const { repository, query } = fixture();

    await expect(repository.findByTokenHash(hash)).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects malformed device identifiers', async () => {
    const { repository, query } = fixture();

    await expect(repository.findById('invalid')).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects malformed database credential hashes', async () => {
    const { repository } = fixture([{ ...row, token_hash: 'invalid' }]);

    await expect(repository.findById(id)).rejects.toThrow();
  });

  it('rejects malformed database timestamps', async () => {
    const { repository } = fixture([{ ...row, created_at: new Date(NaN) }]);

    await expect(repository.findById(id)).rejects.toThrow();
  });

  it('rejects malformed database activity state', async () => {
    const { repository } = fixture([{ ...row, is_active: 'true' }]);

    await expect(repository.findById(id)).rejects.toThrow();
  });

  it('performs one conditional atomic update', async () => {
    const { repository, query } = fixture([], 1);

    expect(await repository.touchIfActive(id, tokenHash, now)).toBe(true);

    expect(query).toHaveBeenCalledTimes(1);

    const [sql, values] = query.mock.calls[0]!;

    expect(sql).toContain('UPDATE public.kiosk_devices');
    expect(sql).toContain('WHERE id = $1');
    expect(sql).toContain('AND token_hash = $2');
    expect(sql).toContain('AND is_active = TRUE');
    expect(values).toEqual([id, tokenHash, now]);
  });

  it('uses a monotonic last-seen update expression', async () => {
    const { repository, query } = fixture([], 1);

    await repository.touchIfActive(id, tokenHash, now);

    const [sql] = query.mock.calls[0]!;

    expect(sql).toContain('GREATEST(');
    expect(sql).toContain('last_seen,');
    expect(sql).toContain('created_at,');
    expect(sql).toContain('$3::timestamptz');
  });

  it('returns false when no active credential matches', async () => {
    const { repository } = fixture([], 0);

    expect(await repository.touchIfActive(id, tokenHash, now)).toBe(false);
  });

  it.each([null, 2, -1])('rejects unexpected update cardinality', async (count) => {
    const { repository } = fixture([], count);

    await expect(repository.touchIfActive(id, tokenHash, now)).rejects.toThrow('cardinality');
  });

  it('rejects invalid update timestamps before querying', async () => {
    const { repository, query } = fixture();

    await expect(repository.touchIfActive(id, tokenHash, new Date(NaN))).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects invalid update credentials before querying', async () => {
    const { repository, query } = fixture();

    await expect(repository.touchIfActive(id, 'invalid', now)).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('preserves database lookup failures', async () => {
    const { repository, query } = fixture();

    query.mockRejectedValueOnce(new Error('Synthetic database failure'));

    await expect(repository.findByTokenHash(tokenHash)).rejects.toThrow(
      'Synthetic database failure',
    );
  });

  it('preserves database update failures', async () => {
    const { repository, query } = fixture();

    query.mockRejectedValueOnce(new Error('Synthetic update failure'));

    await expect(repository.touchIfActive(id, tokenHash, now)).rejects.toThrow(
      'Synthetic update failure',
    );
  });
});
