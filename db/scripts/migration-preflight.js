import { MIGRATION_CONFIG } from './migration-config.js';

export const PREFLIGHT_QUERY = `
  SELECT
    current_database() AS database_name,
    current_user AS current_role,
    session_user AS session_role,
    r.rolsuper AS is_superuser,
    r.rolcreatedb AS can_create_database,
    r.rolcreaterole AS can_create_role,
    r.rolreplication AS can_replicate,
    r.rolbypassrls AS can_bypass_rls,
    r.rolcanlogin AS can_login,
    EXISTS (
      SELECT 1
      FROM pg_auth_members AS membership
      WHERE membership.member = r.oid
    ) AS has_role_memberships,
    has_database_privilege(
      current_user,
      current_database(),
      'CREATE'
    ) AS can_create_schema,
    EXISTS (
      SELECT 1
      FROM pg_database AS d
      WHERE d.datname = current_database()
        AND d.datdba = r.oid
    ) AS owns_database,
    EXISTS (
      SELECT 1
      FROM pg_namespace AS n
      WHERE n.nspname = 'public'
        AND n.nspowner = r.oid
        AND has_schema_privilege(r.oid, n.oid, 'USAGE')
        AND has_schema_privilege(r.oid, n.oid, 'CREATE')
    ) AS application_schema_ready,
    EXISTS (
      SELECT 1
      FROM pg_namespace AS n
      WHERE n.nspname = 'library_meta'
        AND n.nspowner = r.oid
        AND has_schema_privilege(r.oid, n.oid, 'USAGE')
        AND has_schema_privilege(r.oid, n.oid, 'CREATE')
    ) AS metadata_schema_ready
  FROM pg_roles AS r
  WHERE r.rolname = current_user
`;

export async function verifyMigrationConnection(client) {
  const result = await client.query(PREFLIGHT_QUERY);

  if (result.rows.length !== 1) {
    throw new Error('Unable to verify migration identity');
  }

  const role = result.rows[0];

  if (role.database_name !== MIGRATION_CONFIG.databaseName) {
    throw new Error('Unexpected connected database');
  }

  if (
    role.current_role !== MIGRATION_CONFIG.migrationRole ||
    role.session_role !== MIGRATION_CONFIG.migrationRole
  ) {
    throw new Error('Unexpected connected database role');
  }

  if (role.can_login !== true) {
    throw new Error('Migration role cannot log in');
  }

  const forbiddenPrivileges = [
    'is_superuser',
    'can_create_database',
    'can_create_role',
    'can_replicate',
    'can_bypass_rls',
    'has_role_memberships',
    'can_create_schema',
    'owns_database',
  ];

  for (const privilege of forbiddenPrivileges) {
    if (role[privilege] !== false) {
      throw new Error('Migration role has excessive privileges');
    }
  }

  if (role.application_schema_ready !== true) {
    throw new Error('Application schema is not ready');
  }

  if (role.metadata_schema_ready !== true) {
    throw new Error('Migration metadata schema is not ready');
  }
}
