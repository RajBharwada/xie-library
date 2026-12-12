import { MIGRATION_CONFIG } from './migration-config.js';

const PREFLIGHT_QUERY = `
  SELECT
    current_database() AS database_name,
    current_user AS current_role,
    session_user AS session_role,

    r.oid::integer AS role_oid,

    r.rolsuper AS is_superuser,
    r.rolcreatedb AS can_create_database,
    r.rolcreaterole AS can_create_role,
    r.rolreplication AS can_replicate,
    r.rolbypassrls AS can_bypass_rls,
    r.rolcanlogin AS can_login,
    r.rolinherit AS inherits_privileges,

    EXISTS (
      SELECT 1
      FROM pg_auth_members AS m
      WHERE m.member = r.oid
    ) AS has_role_memberships,

    has_database_privilege(
      current_user,
      current_database(),
      'CREATE'
    ) AS can_create_schema,

    has_database_privilege(
      current_user,
      current_database(),
      'TEMPORARY'
    ) AS can_create_temp,

    EXISTS (
      SELECT 1
      FROM pg_database AS d
      WHERE d.datname = current_database()
        AND d.datdba = r.oid
    ) AS owns_database,

    EXISTS (
      SELECT 1
      FROM pg_database AS d
      WHERE d.datdba = r.oid
    ) AS owns_any_database,

    EXISTS (
      SELECT 1
      FROM pg_tablespace AS t
      WHERE t.spcowner = r.oid
    ) AS owns_tablespace,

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
  WHERE r.rolname = current_user;
`;

export async function verifyMigrationConnection(client) {
  const result = await client.query(PREFLIGHT_QUERY);

  if (result.rows.length !== 1) {
    throw new Error('Unable to verify migration identity');
  }

  const identity = result.rows[0];

  if (identity.database_name !== MIGRATION_CONFIG.databaseName) {
    throw new Error('Unexpected connected database');
  }

  if (
    identity.current_role !== MIGRATION_CONFIG.migrationRole ||
    identity.session_role !== MIGRATION_CONFIG.migrationRole
  ) {
    throw new Error('Unexpected connected database role');
  }

  if (
    !Number.isSafeInteger(identity.role_oid) ||
    identity.role_oid <= 0 ||
    identity.role_oid === 10
  ) {
    throw new Error('Invalid migration role identity');
  }

  if (identity.can_login !== true) {
    throw new Error('Migration role cannot log in');
  }

  const forbiddenPrivileges = [
    identity.is_superuser,
    identity.can_create_database,
    identity.can_create_role,
    identity.can_replicate,
    identity.can_bypass_rls,
    identity.inherits_privileges,
    identity.has_role_memberships,
    identity.can_create_schema,
    identity.can_create_temp,
    identity.owns_database,
    identity.owns_any_database,
    identity.owns_tablespace,
  ];

  if (forbiddenPrivileges.some((privilege) => privilege !== false)) {
    throw new Error('Migration role has excessive privileges');
  }

  if (identity.application_schema_ready !== true) {
    throw new Error('Application schema is not ready');
  }

  if (identity.metadata_schema_ready !== true) {
    throw new Error('Migration metadata schema is not ready');
  }
}
