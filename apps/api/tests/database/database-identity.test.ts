import { describe, expect, it, vi } from 'vitest';

import { DATABASE_IDENTITY_SQL, verifyDatabaseIdentity } from '../../src/lib/database/identity.js';

describe('Runtime database identity verification', () => {
  it('accepts a valid database identity', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ valid: true }],
    });

    await expect(verifyDatabaseIdentity({ query })).resolves.toBeUndefined();

    expect(query).toHaveBeenCalledWith(DATABASE_IDENTITY_SQL);
  });

  it.each([
    {
      name: 'empty result',
      rows: [],
    },
    {
      name: 'invalid identity',
      rows: [{ valid: false }],
    },
    {
      name: 'null identity',
      rows: [{ valid: null }],
    },
    {
      name: 'non-boolean identity',
      rows: [{ valid: 'true' }],
    },
    {
      name: 'multiple identity rows',
      rows: [{ valid: true }, { valid: true }],
    },
  ])('rejects $name', async ({ rows }) => {
    const query = vi.fn().mockResolvedValue({
      rows,
    });

    await expect(verifyDatabaseIdentity({ query })).rejects.toMatchObject({
      code: 'DATABASE_IDENTITY_INVALID',
    });
  });

  it('normalizes database connection failures', async () => {
    const query = vi.fn().mockRejectedValue({
      code: 'ECONNREFUSED',
      message: 'synthetic private connection detail',
    });

    await expect(verifyDatabaseIdentity({ query })).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
      message: 'DATABASE_UNAVAILABLE',
    });
  });

  it('normalizes insufficient privileges', async () => {
    const query = vi.fn().mockRejectedValue({
      code: '42501',
    });

    await expect(verifyDatabaseIdentity({ query })).rejects.toMatchObject({
      code: 'DATABASE_PERMISSION_DENIED',
    });
  });
});
