import type { PoolClient } from 'pg';

import { DatabaseError, normalizeDatabaseError } from './errors.js';

interface DatabaseIdentityRow {
  valid: boolean;
}

export const DATABASE_IDENTITY_SQL = `
  SELECT (
    current_database() = 'xie_library'
    AND current_user = 'library_app'
    AND session_user = 'library_app'
    AND pg_catalog.current_setting('TimeZone') = 'UTC'
    AND pg_catalog.current_schemas(false)
        = ARRAY['pg_catalog', 'public']::pg_catalog.name[]
    AND pg_catalog.current_setting('search_path')
        ~ '^pg_catalog[[:space:]]*,[[:space:]]*public$'
    AND pg_catalog.has_database_privilege(
      current_user,
      current_database(),
      'CONNECT'
    )
    AND current_setting('server_version_num')::integer
        BETWEEN 160000 AND 169999
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_roles AS r
      WHERE r.rolname = current_user
        AND r.oid <> 10
        AND r.rolcanlogin
        AND NOT r.rolsuper
        AND NOT r.rolcreatedb
        AND NOT r.rolcreaterole
        AND NOT r.rolreplication
        AND NOT r.rolbypassrls
        AND NOT r.rolinherit
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_auth_members AS m
          WHERE m.member = r.oid
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_database AS d
          WHERE d.datdba = r.oid
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_tablespace AS t
          WHERE t.spcowner = r.oid
        )
    )
    AND NOT pg_catalog.has_database_privilege(
      current_user,
      current_database(),
      'CREATE'
    )
    AND NOT pg_catalog.has_database_privilege(
      current_user,
      current_database(),
      'TEMPORARY'
    )
    AND pg_catalog.has_schema_privilege(
      current_user,
      'public',
      'USAGE'
    )
    AND NOT pg_catalog.has_schema_privilege(
      current_user,
      'public',
      'CREATE'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_namespace AS n
      JOIN pg_catalog.pg_roles AS r
        ON r.oid = n.nspowner
      WHERE n.nspname = 'public'
        AND r.rolname = 'library_migrate'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_namespace AS n
      JOIN pg_catalog.pg_roles AS r
        ON r.oid = n.nspowner
      WHERE n.nspname = 'library_meta'
        AND r.rolname = 'library_migrate'
        AND NOT pg_catalog.has_schema_privilege(
          current_user,
          n.oid,
          'USAGE'
        )
        AND NOT pg_catalog.has_schema_privilege(
          current_user,
          n.oid,
          'CREATE'
        )
    )
  ) AS valid
`;

export async function verifyDatabaseIdentity(client: Pick<PoolClient, 'query'>): Promise<void> {
  try {
    const result = await client.query<DatabaseIdentityRow>(DATABASE_IDENTITY_SQL);

    if (result.rows.length !== 1 || result.rows[0]?.valid !== true) {
      throw new DatabaseError('DATABASE_IDENTITY_INVALID');
    }
  } catch (error) {
    throw normalizeDatabaseError(error);
  }
}
