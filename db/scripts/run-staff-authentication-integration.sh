#!/usr/bin/bash

set -Eeuo pipefail
umask 077

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"

cd "$root"

test -d "$root/tmp"
test -f "$root/.env.schema-test"

pinned=""

evidence="$(mktemp -d "$root/tmp/staff-auth-live.XXXXXXXX")"

export XIE_HTTP_EVIDENCE="$evidence"

docker_safe() {
  /usr/bin/docker \
    --config "$root/tmp/schema-test-docker-config" \
    --host unix:///var/run/docker.sock \
    "$@"
}

verify_target() {
  /usr/bin/node \
    db/scripts/verify-schema-test-target.js </dev/null

  test "$(docker_safe inspect \
    xie-library-schema-test-postgres-1 \
    --format '{{.Id}}' </dev/null)" = "$pinned"
}

sql() {
  docker_safe exec "$pinned" \
    sh -c '
      PGPASSWORD="$POSTGRES_PASSWORD" exec psql \
        -X -w -v ON_ERROR_STOP=1 \
        -h 127.0.0.1 \
        -U library_bootstrap \
        -d xie_library \
        -Atc "$1"
    ' sh "$1" </dev/null
}

foundation() {
  sql "
    SELECT jsonb_build_object(
      'migrations', (
        SELECT jsonb_agg(to_jsonb(m) ORDER BY id)
        FROM library_meta.pgmigrations m
      ),
      'settings', (
        SELECT jsonb_agg(to_jsonb(s) ORDER BY key)
        FROM public.settings s
      ),
      'people', (SELECT count(*) FROM public.people),
      'staff', (SELECT count(*) FROM public.staff),
      'sessions', (SELECT count(*) FROM public.sessions),
      'otps', (SELECT count(*) FROM public.login_otps),
      'challenges', (SELECT count(*) FROM public.totp_challenges),
      'rate_limits', (SELECT count(*) FROM public.auth_rate_limit_events),
      'visits', (SELECT count(*) FROM public.visits),
      'devices', (SELECT count(*) FROM public.kiosk_devices),
      'scans', (SELECT count(*) FROM public.kiosk_scan_requests),
      'audit', (SELECT count(*) FROM public.audit_log),
      'imports', (SELECT count(*) FROM public.import_batches)
    );
  "
}

cleanup() {
  local original_status="$?"

  trap - EXIT

  set +e

  printf '\n=== FIXTURE CLEANUP ===\n'

  if ! verify_target; then
    printf 'CLEANUP_BLOCKED: Target verification failed\n'
    printf 'Evidence: %s\n' "$evidence"
    exit 1
  fi

  if [ -f "$evidence/container-name.log" ]; then
    local name
    local active

    name="$(cat "$evidence/container-name.log")"

    if ! [[ "$name" =~ ^xie-staff-authentication-[0-9a-f-]{36}$ ]]; then
      printf 'CLEANUP_BLOCKED: Invalid container identity\n'
      exit 1
    fi

    active="$(docker_safe ps -a \
      --filter "name=^/${name}$" \
      --format '{{.Names}}' </dev/null)" || exit 1

    if [ -n "$active" ]; then
      printf 'CLEANUP_BLOCKED: Integration container remains present\n'
      printf 'Evidence: %s\n' "$evidence"
      exit 1
    fi
  fi

  if [ -f "$evidence/fixtures.log" ]; then
    /usr/bin/python3 \
      db/scripts/staff-authentication-cleanup.py \
      "$evidence" \
      > "$evidence/cleanup.sql" || exit 1

    docker_safe exec -i "$pinned" \
      sh -c '
        PGPASSWORD="$POSTGRES_PASSWORD" exec psql \
          -X -w -v ON_ERROR_STOP=1 \
          -h 127.0.0.1 \
          -U library_bootstrap \
          -d xie_library
      ' < "$evidence/cleanup.sql" \
      > "$evidence/cleanup.log" 2>&1 || {
        cat "$evidence/cleanup.log"
        exit 1
      }

    cat "$evidence/cleanup.log"
  fi

  foundation > "$evidence/foundation.after.json" || exit 1

  cmp \
    "$evidence/foundation.before.json" \
    "$evidence/foundation.after.json" || {
      printf 'CLEANUP_FAILED: Foundation mismatch\n'
      printf 'Evidence: %s\n' "$evidence"
      exit 1
    }

  verify_target || exit 1

  printf '\nFIXTURE_CLEANUP_VERIFIED\n'

  printf 'Evidence: %s\n' "$evidence"

  if [ "$original_status" -ne 0 ]; then
    printf 'LIVE_AUTHENTICATION_ACCEPTANCE_FAILED\n'
    exit "$original_status"
  fi

  printf '\nLIVE_AUTHENTICATION_ACCEPTANCE_PASSED\n'

  exit 0
}

/usr/bin/node \
  db/scripts/verify-schema-test-target.js </dev/null

pinned="$(docker_safe inspect \
  xie-library-schema-test-postgres-1 \
  --format '{{.Id}}' </dev/null)"

[[ "$pinned" =~ ^[0-9a-f]{64}$ ]]

verify_target

foundation > "$evidence/foundation.before.json"

/usr/bin/node - "$evidence/foundation.before.json" <<'JS'
const fs = require('node:fs');
const assert = require('node:assert/strict');

const state = JSON.parse(
  fs.readFileSync(process.argv[2], 'utf8')
);

assert.deepEqual(
  state.migrations.map(m => m.name),
  [
    '001_core_schema',
    '002_kiosk_idempotency',
    '003_totp_security',
    '004_auth_rate_limits',
    '005_staff_authentication_lifecycle',
  ],
);

assert.equal(state.settings.length, 4);

for (const [key, value] of Object.entries(state)) {
  if (key !== 'migrations' && key !== 'settings') {
    assert.equal(value, 0, `Nonempty table: ${key}`);
  }
}
JS

image="$(docker_safe image inspect \
  xie-library-schema-test-staff-auth-api:latest \
  --format '{{.Id}}' </dev/null)"

[[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]]

printf '%s\n' "$image" > "$evidence/image-id.txt"

trap cleanup EXIT

printf '\n=== LIVE STAFF AUTHENTICATION ===\n'

/usr/bin/node \
  db/scripts/run-staff-authentication-integration.js \
  "$image" "$pinned" \
  </dev/null 2>&1 | tee "$evidence/integration.log"

grep -Fxq \
  'LIVE_STAFF_AUTHENTICATION_PASSED' \
  "$evidence/integration.log"

grep -Fxq \
  'STAFF_AUTHENTICATION_CHECKS=27' \
  "$evidence/integration.log"
