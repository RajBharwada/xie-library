
#!/usr/bin/env bash

set -Eeuo pipefail

ROOT="$(
  cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd
)"

cd "$ROOT"

umask 077

source "$ROOT/db/scripts/schema-test-helpers.sh"

PROJECT="xie-library-schema-test"
CONTAINER="${PROJECT}-postgres-1"
NETWORK="${PROJECT}_database"

# Verify isolation before using bootstrap privileges.

[[ "$(
  docker inspect "$CONTAINER" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}'
)" == "$PROJECT" ]]

[[ "$(
  docker network inspect "$NETWORK" \
    --format '{{.Internal}}'
)" == "true" ]]

[[ "$(
  docker network inspect "$NETWORK" \
    --format '{{range .Containers}}{{println .Name}}{{end}}'
)" == "$CONTAINER" ]]

[[ "$(
  docker inspect "$CONTAINER" \
    --format '{{.State.Health.Status}}'
)" == "healthy" ]]

[[ "$(
  docker inspect "$CONTAINER" \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}'
)" == "${PROJECT}_postgres_data" ]]

echo "TOTP fixture environment verified"

# Refuse execution if the fixture already exists.

EXISTING="$(
  db_schema_bootstrap -Atc "
    SELECT
      (
        SELECT COUNT(*)
        FROM public.people
        WHERE xie_id = 'TEST-INTEGRATION-TOTP-001'
           OR email = 'integration.totp@xavier.ac.in'
      )
      +
      (
        SELECT COUNT(*)
        FROM public.staff
        WHERE id = '00000000-0000-4000-8000-000000001002'
           OR email = 'integration.totp@xavier.ac.in'
      )
      +
      (
        SELECT COUNT(*)
        FROM public.totp_challenges
        WHERE staff_id = '00000000-0000-4000-8000-000000001002'
      )
      +
      (
        SELECT COUNT(*)
        FROM public.sessions
        WHERE staff_id = '00000000-0000-4000-8000-000000001002'
      );
  "
)"

if [[ "$EXISTING" != "0" ]]; then
  echo "Existing TOTP fixture detected; stopping" >&2
  exit 1
fi

db_schema_bootstrap \
  < db/tests/integration/totp-setup.sql

cleanup() {
  local status=$?

  trap - EXIT

  echo "Removing synthetic TOTP fixtures"

  if ! db_schema_bootstrap \
    < db/tests/integration/totp-cleanup.sql; then
    echo "TOTP fixture cleanup failed" >&2
    exit 1
  fi

  exit "$status"
}

trap cleanup EXIT

bash db/scripts/run-integration-tests.sh \
  totp.integration.js

echo "TOTP integration execution completed"
