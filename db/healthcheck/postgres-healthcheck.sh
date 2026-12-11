
#!/usr/bin/env bash

set -Eeuo pipefail

export PGCONNECT_TIMEOUT=3

: "${POSTGRES_DB:?Database name missing}"
: "${LIBRARY_MIGRATE_PASSWORD:?Migration password missing}"
: "${LIBRARY_APP_PASSWORD:?Application password missing}"

check_role() {
    local role="$1"
    local password="$2"
    local query="$3"
    local result

    result="$(
        PGPASSWORD="$password" \
        psql \
            --no-psqlrc \
            --no-password \
            --host=127.0.0.1 \
            --port=5432 \
            --username="$role" \
            --dbname="$POSTGRES_DB" \
            --set=ON_ERROR_STOP=1 \
            --tuples-only \
            --no-align \
            --quiet \
            --command="$query" \
            2>/dev/null
    )" || return 1

    [[ "$result" == "t" ]]
}

migration_query="
SELECT
    current_database() = 'xie_library'
    AND current_user = 'library_migrate'
    AND session_user = 'library_migrate'
    AND NOT r.rolsuper
    AND NOT r.rolcreatedb
    AND NOT r.rolcreaterole
    AND NOT r.rolreplication
    AND NOT r.rolbypassrls
    AND NOT r.rolinherit
    AND r.rolcanlogin
    AND r.oid <> 10
    AND NOT EXISTS (
        SELECT 1
        FROM pg_auth_members m
        WHERE m.member = r.oid
    )
    AND NOT has_database_privilege(
        current_user, current_database(), 'CREATE'
    )
    AND NOT has_database_privilege(
        current_user, current_database(), 'TEMPORARY'
    )
    AND EXISTS (
        SELECT 1
        FROM pg_namespace n
        WHERE n.nspname = 'public'
          AND n.nspowner = r.oid
    )
    AND EXISTS (
        SELECT 1
        FROM pg_namespace n
        WHERE n.nspname = 'library_meta'
          AND n.nspowner = r.oid
    )
FROM pg_roles r
WHERE r.rolname = current_user;
"

application_query="
SELECT
    current_database() = 'xie_library'
    AND current_user = 'library_app'
    AND session_user = 'library_app'
    AND NOT r.rolsuper
    AND NOT r.rolcreatedb
    AND NOT r.rolcreaterole
    AND NOT r.rolreplication
    AND NOT r.rolbypassrls
    AND NOT r.rolinherit
    AND r.rolcanlogin
    AND r.oid <> 10
    AND NOT EXISTS (
        SELECT 1
        FROM pg_auth_members m
        WHERE m.member = r.oid
    )
    AND NOT has_database_privilege(
        current_user, current_database(), 'CREATE'
    )
    AND NOT has_database_privilege(
        current_user, current_database(), 'TEMPORARY'
    )
    AND has_schema_privilege(
        current_user, 'public', 'USAGE'
    )
    AND NOT has_schema_privilege(
        current_user, 'public', 'CREATE'
    )
    AND NOT has_schema_privilege(
        current_user, 'library_meta', 'USAGE'
    )
    AND NOT has_schema_privilege(
        current_user, 'library_meta', 'CREATE'
    )
FROM pg_roles r
WHERE r.rolname = current_user;
"

if ! check_role \
    library_migrate \
    "$LIBRARY_MIGRATE_PASSWORD" \
    "$migration_query"; then

    echo "PostgreSQL migration readiness check failed"
    exit 1
fi

if ! check_role \
    library_app \
    "$LIBRARY_APP_PASSWORD" \
    "$application_query"; then

    echo "PostgreSQL application readiness check failed"
    exit 1
fi

echo "PostgreSQL provisioning and authentication checks passed"
