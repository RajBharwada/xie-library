import { describe, expect, it, vi } from 'vitest';

import { verifyMigrationConnection } from '../../../../db/scripts/migration-preflight.js';

const validRole = {
  database_name: 'xie_library',
  current_role: 'library_migrate',
  session_role: 'library_migrate',
  is_superuser: false,
  can_create_database: false,
  can_create_role: false,
  can_replicate: false,
  can_bypass_rls: false,
  can_login: true,
  has_role_memberships: false,
  can_create_schema: false,
  owns_database: false,
  application_schema_ready: true,
  metadata_schema_ready: true,
};

function createClient(overrides = {}) {
  return {
    query: vi.fn().mockResolvedValue({
      rows: [
        {
          ...validRole,
          ...overrides,
        },
      ],
    }),
  };
}

describe('Migration database preflight', () => {
  it('accepts the restricted migration role', async () => {
    await expect(verifyMigrationConnection(createClient())).resolves.toBeUndefined();
  });

  it('rejects an unknown database identity', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({
        rows: [],
      }),
    };

    await expect(verifyMigrationConnection(client)).rejects.toThrow(
      'Unable to verify migration identity',
    );
  });

  it('rejects ambiguous database identities', async () => {
    const client = {
      query: vi.fn().mockResolvedValue({
        rows: [validRole, validRole],
      }),
    };

    await expect(verifyMigrationConnection(client)).rejects.toThrow(
      'Unable to verify migration identity',
    );
  });

  it('rejects the wrong database', async () => {
    await expect(
      verifyMigrationConnection(
        createClient({
          database_name: 'another_database',
        }),
      ),
    ).rejects.toThrow('Unexpected connected database');
  });

  it.each(['current_role', 'session_role'])('rejects an unexpected %s', async (field) => {
    await expect(
      verifyMigrationConnection(
        createClient({
          [field]: 'library_app',
        }),
      ),
    ).rejects.toThrow('Unexpected connected database role');
  });

  it('rejects a non-login role', async () => {
    await expect(
      verifyMigrationConnection(
        createClient({
          can_login: false,
        }),
      ),
    ).rejects.toThrow('Migration role cannot log in');
  });

  it.each([
    'is_superuser',
    'can_create_database',
    'can_create_role',
    'can_replicate',
    'can_bypass_rls',
    'has_role_memberships',
    'can_create_schema',
    'owns_database',
  ])('rejects excessive privilege %s', async (field) => {
    await expect(
      verifyMigrationConnection(
        createClient({
          [field]: true,
        }),
      ),
    ).rejects.toThrow('Migration role has excessive privileges');
  });

  it('fails closed when privilege information is missing', async () => {
    await expect(
      verifyMigrationConnection(
        createClient({
          is_superuser: undefined,
        }),
      ),
    ).rejects.toThrow('Migration role has excessive privileges');
  });

  it('rejects an unprepared application schema', async () => {
    await expect(
      verifyMigrationConnection(
        createClient({
          application_schema_ready: false,
        }),
      ),
    ).rejects.toThrow('Application schema is not ready');
  });

  it('rejects an unprepared metadata schema', async () => {
    await expect(
      verifyMigrationConnection(
        createClient({
          metadata_schema_ready: false,
        }),
      ),
    ).rejects.toThrow('Migration metadata schema is not ready');
  });

  it('propagates database connection failures', async () => {
    const client = {
      query: vi.fn().mockRejectedValue(new Error('Synthetic database failure')),
    };

    await expect(verifyMigrationConnection(client)).rejects.toThrow('Synthetic database failure');
  });
});
