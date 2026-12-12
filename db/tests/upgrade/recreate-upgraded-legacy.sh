#!/usr/bin/env bash

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

cd "$ROOT"

PROJECT=xie-library-legacy-test
CONTAINER="${PROJECT}-postgres-1"
VOLUME="${PROJECT}_postgres_data"

EVIDENCE=tmp/database-legacy-test/recreation

test "${1:-}" = "--confirm-legacy-test"

test "$(docker inspect "$CONTAINER" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}')" \
    = "$PROJECT"

test "$(docker inspect "$CONTAINER" \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" \
    = "$VOLUME"

test "$(docker inspect "$CONTAINER" \
    --format '{{len .NetworkSettings.Networks}}')" = "0"

test -z "$(docker port "$CONTAINER")"

(
    cd tmp/database-legacy-test/post-upgrade-backup
    sha256sum -c SHA256SUMS
)

test "$(node db/tests/upgrade/query-upgraded-legacy.js \
    library_bootstrap -Atc "
      SELECT COUNT(*) = 7
        AND COUNT(*) FILTER (
          WHERE auth_method = 'scram-sha-256'
            AND error IS NULL
        ) = 7
      FROM pg_hba_file_rules;
    ")" = "t"

test "$(node db/tests/upgrade/query-upgraded-legacy.js \
    library_bootstrap -Atc "
      SELECT COUNT(*)
      FROM pg_roles
      WHERE rolname = 'library_upgrade_admin';
    ")" = "0"

unset COMPOSE_FILE COMPOSE_PROJECT_NAME
unset POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB
unset LIBRARY_MIGRATE_PASSWORD LIBRARY_APP_PASSWORD
unset DATABASE_URL MIGRATE_DATABASE_URL

compose() {
    docker compose \
        --project-directory "$ROOT" \
        --env-file "$ROOT/.env.legacy-test" \
        -p "$PROJECT" \
        -f "$ROOT/deploy/docker-compose.yml" \
        "$@"
}

compose config --format json |
node --input-type=module -e '
import fs from "node:fs";

const config = JSON.parse(fs.readFileSync(0, "utf8"));
const postgres = config.services.postgres;

if (
  config.name !== "xie-library-legacy-test" ||
  postgres.environment.POSTGRES_USER !== "library_bootstrap" ||
  postgres.environment.POSTGRES_DB !== "xie_library" ||
  config.volumes.postgres_data.name !==
    "xie-library-legacy-test_postgres_data" ||
  config.networks.database.internal !== true ||
  (postgres.ports ?? []).length !== 0 ||
  !postgres.healthcheck ||
  !postgres.volumes.some(
    (mount) =>
      mount.type === "volume" &&
      mount.source === "postgres_data" &&
      mount.target === "/var/lib/postgresql/data"
  )
) {
  throw new Error("Unsafe resolved Compose configuration");
}

console.log("PASS: Resolved Compose configuration");
'

docker volume inspect "$VOLUME" \
    --format '{{.Name}}|{{.CreatedAt}}|{{.Mountpoint}}' \
    > "$EVIDENCE/volume-pre-recreation.txt"

diff -u \
    "$EVIDENCE/volume-before.txt" \
    "$EVIDENCE/volume-pre-recreation.txt"

compose up -d \
    --no-deps \
    --force-recreate \
    postgres

for attempt in $(seq 1 60); do
    STATUS="$(docker inspect "$CONTAINER" \
        --format '{{.State.Health.Status}}')"

    if [ "$STATUS" = "healthy" ]; then
        break
    fi

    sleep 2
done

test "$STATUS" = "healthy"

docker volume inspect "$VOLUME" \
    --format '{{.Name}}|{{.CreatedAt}}|{{.Mountpoint}}' \
    > "$EVIDENCE/volume-after.txt"

diff -u \
    "$EVIDENCE/volume-before.txt" \
    "$EVIDENCE/volume-after.txt"

docker inspect "$CONTAINER" \
    --format '{{.Id}}' \
    > "$EVIDENCE/container-after.txt"

if cmp -s \
    "$EVIDENCE/container-before.txt" \
    "$EVIDENCE/container-after.txt"
then
    echo "FAIL: Container was not recreated" >&2
    exit 1
fi

docker inspect xie-library-postgres-1 \
    --format '{{.Id}}' \
    > "$EVIDENCE/original-container-after.txt"

diff -u \
    "$EVIDENCE/original-container-before.txt" \
    "$EVIDENCE/original-container-after.txt"

echo "PASS: Existing volume preserved"
echo "PASS: New PostgreSQL container healthy"
echo "PASS: Original development container unchanged"
echo "LEGACY CONTAINER RECREATION PASSED"
