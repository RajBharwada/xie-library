import { describe, expect, it, vi } from 'vitest';

import { PostgresStaffRepository } from '../../src/auth/repositories/postgres-staff.repository.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

const id = '12345678-1234-4234-8234-123456789abc';

function fixture() {
  const query = vi.fn();

  const database = { query } as unknown as DatabaseQueryable;

  const repository = new PostgresStaffRepository(database);

  const row = {
    id,
    xie_id: 'TEST-FACULTY-001',
    full_name: 'Test Faculty',
    email: 'faculty@xavier.ac.in',
    role: 'faculty',
    is_active: true,
    person_is_active: true,
    totp_secret_encrypted: null,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
  };

  return { query, repository, row };
}

describe('Transaction-bound staff locking', () => {
  it('locks staff and corresponding person rows', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce({
      rows: [f.row],
      rowCount: 1,
    });

    const result = await f.repository.findByIdForUpdate(id);

    expect(result?.id).toBe(id);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE OF s, p'), [id]);
  });

  it('returns null for an absent account', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });

    expect(await f.repository.findByIdForUpdate(id)).toBeNull();
  });

  it('rejects malformed identifiers before querying', async () => {
    const f = fixture();

    expect(await f.repository.findByIdForUpdate('invalid')).toBeNull();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('rejects mismatched persisted identities', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce({
      rows: [
        {
          ...f.row,
          id: '22345678-1234-4234-8234-123456789abc',
        },
      ],
      rowCount: 1,
    });

    await expect(f.repository.findByIdForUpdate(id)).rejects.toThrow(
      'Persisted staff identity mismatch',
    );
  });

  it('preserves inactive account state for eligibility checks', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce({
      rows: [
        {
          ...f.row,
          is_active: false,
          person_is_active: false,
        },
      ],
      rowCount: 1,
    });

    const result = await f.repository.findByIdForUpdate(id);

    expect(result?.isActive).toBe(false);
    expect(result?.personIsActive).toBe(false);
  });
});
