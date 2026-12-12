#!/usr/bin/env bash

LEGACY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

LEGACY_PROJECT=xie-library-legacy-test
LEGACY_CONTAINER="${LEGACY_PROJECT}-postgres-1"
LEGACY_VOLUME="${LEGACY_PROJECT}_postgres_data"
LEGACY_NETWORK="${LEGACY_PROJECT}_database"

verify_legacy_target() {
    test "$(docker inspect "$LEGACY_CONTAINER" \
        --format '{{index .Config.Labels "com.docker.compose.project"}}')" \
        = "$LEGACY_PROJECT" || return 1

    test "$(docker inspect "$LEGACY_CONTAINER" \
        --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" \
        = "$LEGACY_VOLUME" || return 1

    test "$(docker inspect "$LEGACY_CONTAINER" \
        --format '{{.State.Health.Status}}')" \
        = "healthy" || return 1

    test "$(docker network inspect "$LEGACY_NETWORK" \
        --format '{{.Internal}}')" \
        = "true" || return 1

    test "$(docker network inspect "$LEGACY_NETWORK" \
        --format '{{range .Containers}}{{println .Name}}{{end}}')" \
        = "$LEGACY_CONTAINER" || return 1

    test "$(docker inspect "$LEGACY_CONTAINER" \
        --format '{{len .NetworkSettings.Networks}}')" \
        = "1" || return 1

    test -z "$(docker port "$LEGACY_CONTAINER")" || return 1
}

dc_legacy_current() (
    verify_legacy_target || exit 1

    unset COMPOSE_FILE COMPOSE_PROJECT_NAME
    unset POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB
    unset LIBRARY_MIGRATE_PASSWORD LIBRARY_APP_PASSWORD
    unset DATABASE_URL MIGRATE_DATABASE_URL

    docker compose \
        --project-directory "$LEGACY_ROOT" \
        --env-file "$LEGACY_ROOT/.env.legacy-test" \
        -p "$LEGACY_PROJECT" \
        -f "$LEGACY_ROOT/deploy/docker-compose.yml" \
        "$@"
)

db_legacy_bootstrap() {
    verify_legacy_target || return 1

    docker exec -i "$LEGACY_CONTAINER" sh -c '
        PGPASSWORD="$POSTGRES_PASSWORD" \
        psql -X -w -v ON_ERROR_STOP=1 \
            -h 127.0.0.1 \
            -U library_bootstrap \
            -d xie_library "$@"
    ' sh "$@"
}

db_legacy_migrate() {
    verify_legacy_target || return 1

    docker exec -i "$LEGACY_CONTAINER" sh -c '
        PGPASSWORD="$LIBRARY_MIGRATE_PASSWORD" \
        psql -X -w -v ON_ERROR_STOP=1 \
            -h 127.0.0.1 \
            -U library_migrate \
            -d xie_library "$@"
    ' sh "$@"
}

db_legacy_app() {
    verify_legacy_target || return 1

    docker exec -i "$LEGACY_CONTAINER" sh -c '
        PGPASSWORD="$LIBRARY_APP_PASSWORD" \
        psql -X -w -v ON_ERROR_STOP=1 \
            -h 127.0.0.1 \
            -U library_app \
            -d xie_library "$@"
    ' sh "$@"
}

echo "Upgraded legacy database helpers loaded"
