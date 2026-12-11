\set ON_ERROR_STOP on

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
    IF current_database() <> 'xie_library'
       OR current_user <> 'library_bootstrap'
       OR session_user <> 'library_bootstrap'
       OR NOT EXISTS (
           SELECT 1
           FROM pg_roles
           WHERE oid = 10
             AND rolname = 'library_bootstrap'
             AND rolsuper
       ) THEN
        RAISE EXCEPTION
            'Unexpected administrative identity';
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
        FROM pg_stat_activity
        WHERE usename = 'library_upgrade_admin'
    ) THEN
        RAISE EXCEPTION
            'Temporary administrator has active connections';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname = 'library_upgrade_admin'
          AND oid <> 10
          AND rolsuper
    ) THEN
        RAISE EXCEPTION
            'Unexpected temporary administrator state';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM pg_hba_file_rules
    ) <> 7 OR EXISTS (
        SELECT 1
        FROM pg_hba_file_rules
        WHERE auth_method IS DISTINCT FROM 'scram-sha-256'
           OR error IS NOT NULL
    ) THEN
        RAISE EXCEPTION
            'Authentication configuration is not hardened';
    END IF;
END;
$guard$;

DROP ROLE library_upgrade_admin;

COMMIT;
