#!/usr/bin/env bash

set -Eeuo pipefail

: "${POSTGRES_USER:?Bootstrap username is required}"
: "${POSTGRES_DB:?Database name is required}"
: "${POSTGRES_PASSWORD:?Bootstrap password is required}"
: "${LIBRARY_MIGRATE_PASSWORD:?Migration password is required}"
: "${LIBRARY_APP_PASSWORD:?Application password is required}"

if [[ "$POSTGRES_USER" != "library_bootstrap" ]]; then
    echo "Unexpected bootstrap username" >&2
    exit 1
fi

if [[ "$POSTGRES_DB" != "xie_library" ]]; then
    echo "Unexpected database name" >&2
    exit 1
fi

if [[ "$POSTGRES_PASSWORD" == "$LIBRARY_MIGRATE_PASSWORD" ||
      "$POSTGRES_PASSWORD" == "$LIBRARY_APP_PASSWORD" ||
      "$LIBRARY_MIGRATE_PASSWORD" == "$LIBRARY_APP_PASSWORD" ]]; then
    echo "Database passwords must be independent" >&2
    exit 1
fi

echo "Provisioning restricted PostgreSQL identities"

PGPASSWORD="$POSTGRES_PASSWORD" \
psql \
    --no-psqlrc \
    --set=ON_ERROR_STOP=1 \
    --username="$POSTGRES_USER" \
    --dbname="$POSTGRES_DB" <<'SQL'

\getenv migration_password LIBRARY_MIGRATE_PASSWORD
\getenv application_password LIBRARY_APP_PASSWORD

BEGIN;

SET LOCAL password_encryption = 'scram-sha-256';

CREATE ROLE library_migrate
WITH
    LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    PASSWORD :'migration_password';

CREATE ROLE library_app
WITH
    LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    PASSWORD :'application_password';

REVOKE ALL ON DATABASE xie_library
FROM PUBLIC;

GRANT CONNECT ON DATABASE xie_library
TO library_migrate, library_app;

REVOKE CONNECT, TEMPORARY ON DATABASE postgres
FROM PUBLIC;

REVOKE CONNECT, TEMPORARY ON DATABASE template0
FROM PUBLIC;

REVOKE CONNECT, TEMPORARY ON DATABASE template1
FROM PUBLIC;

ALTER SCHEMA public OWNER TO library_migrate;

REVOKE ALL ON SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO library_app;

CREATE SCHEMA library_meta
AUTHORIZATION library_migrate;

REVOKE ALL ON SCHEMA library_meta FROM PUBLIC;

ALTER DEFAULT PRIVILEGES
FOR ROLE library_migrate
REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

ALTER DEFAULT PRIVILEGES
FOR ROLE library_migrate
REVOKE USAGE ON TYPES FROM PUBLIC;

ALTER DEFAULT PRIVILEGES
FOR ROLE library_migrate
REVOKE ALL ON TABLES FROM PUBLIC;

ALTER DEFAULT PRIVILEGES
FOR ROLE library_migrate
REVOKE ALL ON SEQUENCES FROM PUBLIC;

COMMIT;

\unset migration_password
\unset application_password

SQL

echo "PostgreSQL role provisioning completed"
