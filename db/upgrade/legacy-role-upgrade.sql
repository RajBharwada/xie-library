\set ON_ERROR_STOP on

\getenv bootstrap_password POSTGRES_PASSWORD
\getenv migrate_password LIBRARY_MIGRATE_PASSWORD
\getenv app_password LIBRARY_APP_PASSWORD

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL log_transaction_sample_rate = 0;
SET LOCAL password_encryption = 'scram-sha-256';

DO $guard$
BEGIN
    IF current_database() <> 'xie_library'
       OR current_user <> 'library_upgrade_admin'
       OR session_user <> 'library_upgrade_admin' THEN
        RAISE EXCEPTION
            'Unexpected upgrade identity';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE oid = 10
          AND rolname = 'library_migrate'
          AND rolsuper
          AND rolcanlogin
    ) THEN
        RAISE EXCEPTION
            'Original bootstrap identity missing';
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
            'Target roles already exist';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE oid >= 16384
          AND rolname <> 'library_upgrade_admin'
    ) THEN
        RAISE EXCEPTION
            'Unexpected custom roles';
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
END;
$guard$;

DO $preflight$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_class AS c
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND (
              c.relkind NOT IN ('r', 'i', 'S')
              OR c.relowner <> 10
              OR c.relacl IS NOT NULL
              OR c.relrowsecurity
              OR c.relforcerowsecurity
              OR c.relispartition
          )
    ) THEN
        RAISE EXCEPTION
            'Unsupported application relation configuration';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_proc AS p
        JOIN pg_namespace AS n
          ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
    ) THEN
        RAISE EXCEPTION
            'Custom application routines require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_trigger AS t
        JOIN pg_class AS c
          ON c.oid = t.tgrelid
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND NOT t.tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Custom triggers require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_inherits
    ) THEN
        RAISE EXCEPTION
            'Inherited or partitioned tables require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_default_acl
    ) THEN
        RAISE EXCEPTION
            'Custom default privileges require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_largeobject_metadata
    ) THEN
        RAISE EXCEPTION
            'Large objects require manual review';
    END IF;

    RAISE NOTICE 'Application object preflight passed';
END;
$preflight$;

ALTER ROLE library_migrate
    RENAME TO library_bootstrap;

ALTER ROLE library_bootstrap
    PASSWORD :'bootstrap_password';

CREATE ROLE library_migrate
    WITH LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    PASSWORD :'migrate_password';

CREATE ROLE library_app
    WITH LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    PASSWORD :'app_password';

DO $privileges$
DECLARE
    database_record RECORD;
BEGIN
    FOR database_record IN
        SELECT datname
        FROM pg_database
    LOOP
        EXECUTE format(
            'REVOKE ALL PRIVILEGES ON DATABASE %I
             FROM PUBLIC, library_migrate, library_app',
            database_record.datname
        );
    END LOOP;
END;
$privileges$;

GRANT CONNECT ON DATABASE xie_library
    TO library_migrate, library_app;

ALTER SCHEMA public OWNER TO library_migrate;

REVOKE ALL ON SCHEMA public
    FROM PUBLIC, library_app;

GRANT USAGE ON SCHEMA public
    TO library_app;

CREATE SCHEMA library_meta
    AUTHORIZATION library_migrate;

REVOKE ALL ON SCHEMA library_meta
    FROM PUBLIC, library_app;

DO $ownership$
DECLARE
    relation_record RECORD;
BEGIN
    FOR relation_record IN
        SELECT c.relname
        FROM pg_class AS c
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relowner = 10
        ORDER BY c.relname
    LOOP
        EXECUTE format(
            'ALTER TABLE public.%I OWNER TO library_migrate',
            relation_record.relname
        );
    END LOOP;

    FOR relation_record IN
        SELECT c.relname
        FROM pg_class AS c
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'S'
          AND c.relowner = 10
        ORDER BY c.relname
    LOOP
        EXECUTE format(
            'ALTER SEQUENCE public.%I OWNER TO library_migrate',
            relation_record.relname
        );
    END LOOP;
END;
$ownership$;

ALTER DEFAULT PRIVILEGES FOR ROLE library_migrate
    REVOKE ALL ON TABLES FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE library_migrate
    REVOKE ALL ON SEQUENCES FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE library_migrate
    REVOKE ALL ON FUNCTIONS FROM PUBLIC;

ALTER DEFAULT PRIVILEGES FOR ROLE library_migrate
    REVOKE ALL ON TYPES FROM PUBLIC;

DO $verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE oid = 10
          AND rolname = 'library_bootstrap'
          AND rolsuper
    ) THEN
        RAISE EXCEPTION
            'Bootstrap identity preservation failed';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM pg_roles
        WHERE rolname IN (
            'library_migrate',
            'library_app'
        )
          AND oid <> 10
          AND rolcanlogin
          AND NOT rolsuper
          AND NOT rolcreatedb
          AND NOT rolcreaterole
          AND NOT rolreplication
          AND NOT rolbypassrls
          AND NOT rolinherit
    ) <> 2 THEN
        RAISE EXCEPTION
            'Restricted role verification failed';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class AS c
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'i', 'S')
          AND c.relowner <> (
              SELECT oid
              FROM pg_roles
              WHERE rolname = 'library_migrate'
          )
    ) THEN
        RAISE EXCEPTION
            'Application ownership verification failed';
    END IF;
END;
$verify$;

COMMIT;
