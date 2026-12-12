\set ON_ERROR_STOP on
\getenv upgrade_password UPGRADE_ADMIN_PASSWORD

BEGIN;

SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_duration_sample = -1;
SET LOCAL log_transaction_sample_rate = 0;
SET LOCAL password_encryption = 'scram-sha-256';

DO $guard$
BEGIN
    IF current_database() <> 'xie_library'
       OR current_user <> 'library_migrate'
       OR session_user <> 'library_migrate'
       OR NOT EXISTS (
           SELECT 1
           FROM pg_roles
           WHERE oid = 10
             AND rolname = 'library_migrate'
             AND rolsuper
       ) THEN
        RAISE EXCEPTION
            'Unexpected legacy administrative identity';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname IN (
            'library_upgrade_admin',
            'library_bootstrap',
            'library_app'
        )
    ) THEN
        RAISE EXCEPTION
            'Unexpected existing target role';
    END IF;
END;
$guard$;

CREATE ROLE library_upgrade_admin
    WITH LOGIN
    SUPERUSER
    NOINHERIT
    PASSWORD :'upgrade_password';

COMMIT;
