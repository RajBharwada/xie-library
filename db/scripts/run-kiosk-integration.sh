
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

# Verify the isolated environment.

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

echo "Kiosk fixture environment verified"

# Require an empty attendance test database.

EXISTING="$(
  db_schema_bootstrap -Atc "
    SELECT
      (SELECT COUNT(*) FROM public.people)
      +
      (SELECT COUNT(*) FROM public.visits)
      +
      (SELECT COUNT(*) FROM public.kiosk_devices)
      +
      (SELECT COUNT(*) FROM public.kiosk_scan_requests);
  "
)"

if [[ "$EXISTING" != "0" ]]; then
  echo "Attendance test database is not empty; stopping" >&2
  exit 1
fi

db_schema_bootstrap \
  < db/tests/integration/kiosk-setup.sql

cleanup() {
  local status=$?

  trap - EXIT

  echo "Removing synthetic kiosk fixtures"

  if ! db_schema_bootstrap \
    < db/tests/integration/kiosk-cleanup.sql; then
    echo "Kiosk fixture cleanup failed" >&2
    exit 1
  fi

  exit "$status"
}

trap cleanup EXIT

bash db/scripts/run-integration-tests.sh \
  kiosk.integration.js

echo "Kiosk integration execution completed"
