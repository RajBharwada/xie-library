
#!/usr/bin/env bash

set -Eeuo pipefail
umask 077

ROOT="$(
  cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd
)"

cd "$ROOT"

PROJECT="xie-library-fresh-test"
CONTAINER="${PROJECT}-postgres-1"
VOLUME="${PROJECT}_postgres_data"
NETWORK="${PROJECT}_database"
ENV_FILE="$ROOT/.env.fresh-test"
HELPERS="$ROOT/db/scripts/fresh-test-helpers.sh"
SEED_FILE="$ROOT/db/seed/synthetic-data.sql"

fail() {
  echo "SEED REFUSED: $*" >&2
  exit 1
}

[[ $# -eq 1 ]] ||
  fail "Explicit confirmation required"

[[ "$1" == "--confirm-fresh-test" ]] ||
  fail "Invalid confirmation"

[[ -f "$ENV_FILE" ]] ||
  fail "Fresh-test environment missing"

[[ -f "$HELPERS" ]] ||
  fail "Fresh-test helpers missing"

[[ -f "$SEED_FILE" ]] ||
  fail "Synthetic SQL file missing"

[[ "$(stat -c '%a' "$ENV_FILE")" == "600" ]] ||
  fail "Unsafe environment file permissions"

git check-ignore -q "$ENV_FILE" ||
  fail "Environment file is not ignored by Git"

actual_project="$(
  docker inspect "$CONTAINER" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}'
)"

[[ "$actual_project" == "$PROJECT" ]] ||
  fail "Unexpected Compose project"

actual_volume="$(
  docker inspect "$CONTAINER" \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}'
)"

[[ "$actual_volume" == "$VOLUME" ]] ||
  fail "Unexpected PostgreSQL volume"

actual_health="$(
  docker inspect "$CONTAINER" \
    --format '{{.State.Health.Status}}'
)"

[[ "$actual_health" == "healthy" ]] ||
  fail "PostgreSQL is not healthy"

internal_network="$(
  docker network inspect "$NETWORK" \
    --format '{{.Internal}}'
)"

[[ "$internal_network" == "true" ]] ||
  fail "Database network is not internal"

network_members="$(
  docker network inspect "$NETWORK" \
    --format '{{range .Containers}}{{println .Name}}{{end}}'
)"

[[ "$network_members" == "$CONTAINER" ]] ||
  fail "Unexpected database network members"

[[ -z "$(docker port "$CONTAINER")" ]] ||
  fail "Database has published ports"

# Validate the test configuration without printing secrets.
node --input-type=module <<'JS'
import fs from 'node:fs';
import dotenv from 'dotenv';

const env = dotenv.parse(
  fs.readFileSync('.env.fresh-test'),
);

if (
  env.COMPOSE_PROJECT_NAME !== 'xie-library-fresh-test' ||
  env.NODE_ENV !== 'development' ||
  env.POSTGRES_DB !== 'xie_library' ||
  env.POSTGRES_USER !== 'library_bootstrap'
) {
  throw new Error('Unexpected seed environment configuration');
}

console.log('Seed environment configuration verified');
JS

echo "Isolated fresh-test environment verified"

source "$HELPERS"

echo "Generating synthetic attendance dataset"

db_fresh_migrate < "$SEED_FILE"

echo "Updating PostgreSQL planner statistics"

db_fresh_migrate -c \
  "ANALYZE public.people; ANALYZE public.visits;"

echo "SYNTHETIC SEED EXECUTION: COMPLETE"
