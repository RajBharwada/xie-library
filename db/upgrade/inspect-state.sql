\set ON_ERROR_STOP on

BEGIN READ ONLY;

SELECT
    current_database() AS database_name,
    current_setting('server_version') AS postgres_version,
    current_user AS connected_role;

SELECT
    oid,
    rolname,
    rolsuper,
    rolcanlogin,
    rolcreatedb,
    rolcreaterole,
    rolreplication,
    rolbypassrls,
    rolinherit
FROM pg_roles
WHERE oid = 10
   OR oid >= 16384
   OR rolname IN (
       'library_bootstrap',
       'library_migrate',
       'library_app',
       'library_upgrade_admin'
   )
ORDER BY oid;

WITH role_state AS (
    SELECT
        EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE oid = 10
              AND rolname = 'library_migrate'
              AND rolsuper
              AND rolcanlogin
        ) AS legacy_bootstrap,

        EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE oid = 10
              AND rolname = 'library_bootstrap'
              AND rolsuper
              AND rolcanlogin
        ) AS current_bootstrap,

        EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE rolname = 'library_app'
        ) AS app_exists,

        EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE rolname = 'library_bootstrap'
        ) AS bootstrap_exists,

        EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE rolname = 'library_upgrade_admin'
        ) AS upgrade_admin_exists,

        (
            SELECT COUNT(*)
            FROM pg_roles
            WHERE oid >= 16384
              AND rolname NOT IN (
                  'library_migrate',
                  'library_app'
              )
        ) AS unexpected_roles,

        (
            SELECT COUNT(*)
            FROM pg_roles AS r
            WHERE r.rolname IN (
                'library_migrate',
                'library_app'
            )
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
                  FROM pg_auth_members AS m
                  WHERE m.member = r.oid
                     OR m.roleid = r.oid
              )
        ) AS restricted_roles
)
SELECT
    CASE
        WHEN current_database() <> 'xie_library'
            THEN 'UNSUPPORTED_DATABASE'

        WHEN current_setting('server_version_num')::INTEGER
             NOT BETWEEN 160000 AND 169999
            THEN 'UNSUPPORTED_VERSION'

        WHEN upgrade_admin_exists
            THEN 'INTERRUPTED_UPGRADE'

        WHEN unexpected_roles <> 0
            THEN 'MANUAL_REVIEW_REQUIRED'

        WHEN legacy_bootstrap
             AND NOT bootstrap_exists
             AND NOT app_exists
            THEN 'LEGACY'

        WHEN legacy_bootstrap
             AND NOT bootstrap_exists
             AND app_exists
            THEN 'PARTIALLY_PROVISIONED'

        WHEN current_bootstrap
             AND restricted_roles = 2
            THEN 'CURRENT_ROLE_LAYOUT'

        ELSE 'MANUAL_REVIEW_REQUIRED'
    END AS database_state
FROM role_state;

SELECT
    n.nspname AS schema_name,
    pg_get_userbyid(n.nspowner) AS owner
FROM pg_namespace AS n
WHERE n.nspname IN ('public', 'library_meta')
ORDER BY n.nspname;

SELECT
    schemaname,
    tablename,
    tableowner
FROM pg_tables
WHERE schemaname IN ('public', 'library_meta')
ORDER BY schemaname, tablename;

COMMIT;
