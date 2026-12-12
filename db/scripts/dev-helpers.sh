
#!/usr/bin/env bash

XIE_REPO_ROOT="$(
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." &&
  pwd -P
)"

dc_test() {
  if [[ ! -f "$XIE_REPO_ROOT/.env.bootstrap-test" ]]; then
    echo "Disposable database environment file missing" >&2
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
    docker compose \
      --project-directory "$XIE_REPO_ROOT" \
      --file "$XIE_REPO_ROOT/deploy/docker-compose.yml" \
      --env-file "$XIE_REPO_ROOT/.env.bootstrap-test" \
      --project-name xie-library-bootstrap-test \
      "$@"
}

db_test_bootstrap() {
  dc_test exec -T postgres sh -c '
    PGPASSWORD="$POSTGRES_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U "$POSTGRES_USER" \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

db_test_migrate() {
  dc_test exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_MIGRATE_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_migrate \
      -d xie_library "$@"
  ' sh "$@"
}

db_test_app() {
  dc_test exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_APP_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_app \
      -d xie_library "$@"
  ' sh "$@"
}

expect_denied() {
  local label="$1"
  shift

  if "$@"; then
    echo "FAIL: $label was unexpectedly permitted"
    return 1
  else
    echo "Connection or statement rejected: $label"
  fi
}

echo "XIE disposable database helpers loaded"
