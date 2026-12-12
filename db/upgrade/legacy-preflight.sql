\set ON_ERROR_STOP on

BEGIN READ ONLY;

DO $preflight$
DECLARE
    bootstrap_oid OID;
BEGIN
    IF current_database() <> 'xie_library' THEN
        RAISE EXCEPTION
            'Unexpected database';
    END IF;

    IF current_setting('server_version_num')::INTEGER
        NOT BETWEEN 160000 AND 169999 THEN
        RAISE EXCEPTION
            'Only PostgreSQL 16 is supported';
    END IF;

    IF current_user <> 'library_migrate'
       OR session_user <> 'library_migrate' THEN
        RAISE EXCEPTION
            'Unexpected administrative identity';
    END IF;

    SELECT oid
    INTO bootstrap_oid
    FROM pg_roles
    WHERE rolname = 'library_migrate'
      AND rolsuper
      AND rolcanlogin;

    IF bootstrap_oid IS DISTINCT FROM 10::OID THEN
        RAISE EXCEPTION
            'Legacy bootstrap identity does not match OID 10';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname IN (
            'library_bootstrap',
            'library_app'
        )
    ) THEN
        RAISE EXCEPTION
            'Existing target roles require separate upgrade handling';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE oid >= 16384
    ) THEN
        RAISE EXCEPTION
            'Unexpected custom roles';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_auth_members
        WHERE roleid = bootstrap_oid
           OR member = bootstrap_oid
    ) THEN
        RAISE EXCEPTION
            'Unexpected bootstrap role memberships';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM pg_database
    ) <> 4 OR EXISTS (
        SELECT 1
        FROM pg_database
        WHERE datname NOT IN (
            'postgres',
            'template0',
            'template1',
            'xie_library'
        )
        OR datdba <> bootstrap_oid
    ) THEN
        RAISE EXCEPTION
            'Unexpected database configuration';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM pg_tablespace
    ) <> 2 OR EXISTS (
        SELECT 1
        FROM pg_tablespace
        WHERE spcname NOT IN (
            'pg_default',
            'pg_global'
        )
        OR spcowner <> bootstrap_oid
    ) THEN
        RAISE EXCEPTION
            'Unexpected tablespace configuration';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'public'
          AND nspowner = (
              SELECT oid
              FROM pg_roles
              WHERE rolname = 'pg_database_owner'
          )
    ) THEN
        RAISE EXCEPTION
            'Unexpected public schema ownership';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname NOT IN (
            'public',
            'pg_catalog',
            'pg_toast',
            'information_schema'
        )
    ) THEN
        RAISE EXCEPTION
            'Unexpected database schemas';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_extension
        WHERE extname <> 'plpgsql'
    ) THEN
        RAISE EXCEPTION
            'Unexpected installed extensions';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_stat_activity
        WHERE backend_type = 'client backend'
          AND pid <> pg_backend_pid()
    ) THEN
        RAISE EXCEPTION
            'Other client connections are active';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_prepared_xacts
    ) THEN
        RAISE EXCEPTION
            'Prepared transactions are present';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_hba_file_rules
        WHERE error IS NOT NULL
    ) THEN
        RAISE EXCEPTION
            'Invalid authentication configuration';
    END IF;

    RAISE NOTICE 'Legacy identity preflight passed';
END;
$preflight$;

COMMIT;
