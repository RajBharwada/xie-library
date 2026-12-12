
#!/usr/bin/env bash

set -Eeuo pipefail

ROOT="$(
  cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd
)"

cd "$ROOT"

ENV_FILE="$ROOT/.env.schema-test"

PROJECT="xie-library-schema-test"

NETWORK="${PROJECT}_database"

CONTAINER="${PROJECT}-postgres-1"

TEST_FILE="${1:-concurrency.integration.js}"

if [[ ! "$TEST_FILE" =~ ^[a-zA-Z0-9_-]+\.integration\.js$ ]]; then
  echo "Invalid integration-test filename" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Schema-test environment file missing" >&2
  exit 1
fi

if [[ ! -f "$ROOT/db/tests/integration/$TEST_FILE" ]]; then
  echo "Integration-test file missing" >&2
  exit 1
fi

PROJECT_LABEL="$(
  docker inspect "$CONTAINER" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}'
)"

if [[ "$PROJECT_LABEL" != "$PROJECT" ]]; then
  echo "Unexpected database project" >&2
  exit 1
fi

NETWORK_INTERNAL="$(
  docker network inspect "$NETWORK" \
    --format '{{.Internal}}'
)"

if [[ "$NETWORK_INTERNAL" != "true" ]]; then
  echo "Database network is not internal" >&2
  exit 1
fi

NETWORK_MEMBERS="$(
  docker network inspect "$NETWORK" \
    --format '{{range .Containers}}{{println .Name}}{{end}}'
)"

if [[ "$NETWORK_MEMBERS" != "$CONTAINER" ]]; then
  echo "Unexpected database network membership" >&2
  exit 1
fi

HEALTH="$(
  docker inspect "$CONTAINER" \
    --format '{{.State.Health.Status}}'
)"

if [[ "$HEALTH" != "healthy" ]]; then
  echo "Schema-test database is not healthy" >&2
  exit 1
fi

echo "Isolated database environment verified"

DATABASE_URL="$(
  node --input-type=module - "$ENV_FILE" <<'JS'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';

const env = dotenv.parse(
  fs.readFileSync(process.argv[2]),
);

assert.ok(env.DATABASE_URL);
assert.equal(
  env.COMPOSE_PROJECT_NAME,
  'xie-library-schema-test',
);

const url = new URL(env.DATABASE_URL);

assert.ok(
  ['postgres:', 'postgresql:'].includes(url.protocol),
);

assert.equal(url.username, 'library_app');
assert.equal(url.hostname, 'postgres');
assert.equal(url.pathname, '/xie_library');
assert.ok(url.password);
assert.ok(url.port === '' || url.port === '5432');
assert.equal(url.search, '');
assert.equal(url.hash, '');

process.stdout.write(env.DATABASE_URL);
JS
)"
export DATABASE_URL

trap 'unset DATABASE_URL' EXIT


IMAGE="${PROJECT}-migrations:latest"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Migration image not found; building image"

  env \
    -u COMPOSE_PROJECT_NAME \
    -u COMPOSE_FILE \
    -u COMPOSE_ENV_FILES \
    docker compose \
      --project-directory "$ROOT" \
      --file "$ROOT/deploy/docker-compose.yml" \
      --env-file "$ENV_FILE" \
      --project-name "$PROJECT" \
      --profile tools \
      build migrations
fi

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Unable to resolve migration image: $IMAGE" >&2
  exit 1
fi

echo "Migration image verified: $IMAGE"


echo "Executing integration test: $TEST_FILE"

docker run \
  --rm \
  --init \
  --network "$NETWORK" \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \
  --mount "type=bind,src=$ROOT/db/tests/integration,dst=/app/db/tests/integration,readonly" \
  --env DATABASE_URL \
  --env DB_INTEGRATION_TEST=schema-test \
  --env NODE_ENV=test \
  --env TZ=UTC \
  --entrypoint node \
  "$IMAGE" \
  "/app/db/tests/integration/$TEST_FILE"

echo "Integration test execution completed"
