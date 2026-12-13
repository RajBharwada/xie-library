export const PRIVILEGE_BASELINE_SQL =
  "SELECT\n            has_database_privilege(\n                'library_app', 'xie_library', 'CONNECT'\n            )\n            AND NOT has_database_privilege(\n                'library_app', 'xie_library', 'CREATE'\n            )\n            AND NOT has_database_privilege(\n                'library_app', 'xie_library', 'TEMP'\n            )\n            AND has_schema_privilege(\n                'library_app', 'public', 'USAGE'\n            )\n            AND NOT has_schema_privilege(\n                'library_app', 'public', 'CREATE'\n            )\n            AND NOT has_schema_privilege(\n                'library_app', 'library_meta', 'USAGE'\n            )\n            AND NOT has_schema_privilege(\n                'library_app', 'library_meta', 'CREATE'\n            )\n            AND NOT EXISTS (\n                SELECT 1\n                FROM pg_auth_members\n                WHERE member = 'library_app'::regrole\n            );";

export const PRIVILEGE_CASES = Object.freeze(
  [
    {
      name: 'Unexpected TEMP privilege',
      change: 'GRANT TEMP ON DATABASE xie_library TO library_app;',
      restore: 'REVOKE TEMP ON DATABASE xie_library FROM library_app;',
    },
    {
      name: 'Unexpected database CREATE privilege',
      change: 'GRANT CREATE ON DATABASE xie_library TO library_app;',
      restore: 'REVOKE CREATE ON DATABASE xie_library FROM library_app;',
    },
    {
      name: 'Unexpected public schema CREATE privilege',
      change: 'GRANT CREATE ON SCHEMA public TO library_app;',
      restore: 'REVOKE CREATE ON SCHEMA public FROM library_app;',
    },
    {
      name: 'Unexpected migration schema USAGE privilege',
      change: 'GRANT USAGE ON SCHEMA library_meta TO library_app;',
      restore: 'REVOKE USAGE ON SCHEMA library_meta FROM library_app;',
    },
    {
      name: 'Unexpected migration schema CREATE privilege',
      change: 'GRANT CREATE ON SCHEMA library_meta TO library_app;',
      restore: 'REVOKE CREATE ON SCHEMA library_meta FROM library_app;',
    },
    {
      name: 'Missing required public schema USAGE',
      change: 'REVOKE USAGE ON SCHEMA public FROM library_app;',
      restore: 'GRANT USAGE ON SCHEMA public TO library_app;',
    },
    {
      name: 'Unexpected role membership',
      change: 'GRANT pg_read_all_stats TO library_app;',
      restore: 'REVOKE pg_read_all_stats FROM library_app;',
    },
  ].map((entry) => Object.freeze(entry)),
);

const ALLOWED_SQL = new Set([
  PRIVILEGE_BASELINE_SQL,
  ...PRIVILEGE_CASES.flatMap((entry) => [entry.change, entry.restore]),
]);

const BOOTSTRAP_SCRIPT =
  'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -U library_bootstrap -d xie_library -Atc "$1"';

export function createPrivilegeDockerArguments(containerId, sql) {
  if (
    typeof containerId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(containerId) ||
    !ALLOWED_SQL.has(sql)
  ) {
    throw new Error('Unsupported isolated privilege operation');
  }

  return ['exec', containerId, 'sh', '-c', BOOTSTRAP_SCRIPT, 'sh', sql];
}

export function isPrivilegeDockerCommand(args, containerId) {
  try {
    const expected = createPrivilegeDockerArguments(containerId, args.at(-1));

    return (
      args.length === expected.length && args.every((value, index) => value === expected[index])
    );
  } catch {
    return false;
  }
}
