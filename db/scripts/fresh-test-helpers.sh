
#!/usr/bin/env bash

XIE_FRESH_ROOT="$(
  cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd
)"

dc_fresh() {
  if [[ ! -f "$XIE_FRESH_ROOT/.env.fresh-test" ]]; then
    echo "Fresh-test environment file missing" >&2
    return 1
  fi

  env \
    -u POSTGRES_USER \
    -u POSTGRES_DB \
    -u POSTGRES_PASSWORD \
    -u LIBRARY_MIGRATE_PASSWORD \
    -u LIBRARY_APP_PASSWORD \
    -u MIGRATE_DATABASE_URL \
    -u DATABASE_URL \
    -u POSTGRES_HOST \
    -u POSTGRES_PORT \
    -u COMPOSE_ENV_FILES \
    -u COMPOSE_FILE \
    -u COMPOSE_PROJECT_NAME \
    -u NODE_ENV \
    -u ALLOW_MIGRATION_ROLLBACK \
    docker compose \
      --project-directory "$XIE_FRESH_ROOT" \
      --file "$XIE_FRESH_ROOT/deploy/docker-compose.yml" \
      --env-file "$XIE_FRESH_ROOT/.env.fresh-test" \
      --project-name xie-library-fresh-test \
      "$@"
}

db_fresh_bootstrap() {
  dc_fresh exec -T postgres sh -c '
    PGPASSWORD="$POSTGRES_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_bootstrap \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

db_fresh_migrate() {
  dc_fresh exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_MIGRATE_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_migrate \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

db_fresh_app() {
  dc_fresh exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_APP_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_app \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

echo "XIE fresh-installation test helpers loaded"
