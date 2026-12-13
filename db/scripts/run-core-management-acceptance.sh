#!/usr/bin/bash

set -Eeuo pipefail
umask 077
set -o noclobber

export PATH=/usr/bin:/bin
export LANG=C
export LC_ALL=C
export TZ=UTC

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"

cd "$root"

test "$#" -eq 1

mode="$1"

case "$mode" in
  repository)
    runner="db/scripts/run-core-management-integration.js"
    testfile="apps/api/tests/integration/core-management.integration.mjs"
    expected=29
    prefix="xie-core-management"
    ;;
  http)
    runner="db/scripts/run-core-http-integration.js"
    testfile="apps/api/tests/integration/core-management-http.integration.mjs"
    expected=32
    prefix="xie-core-http"
    ;;
  *)
    printf 'Usage: %s repository|http\n' "$0" >&2
    exit 2
    ;;
esac

test -d "$root/tmp"
test -f "$root/.env.schema-test"

# Hold the shared schema-test lock until execution, restoration,
# and evidence recording have completed.
common_git_dir="$(
  /usr/bin/git rev-parse --path-format=absolute --git-common-dir
)"

test -d "$common_git_dir"
test ! -L "$common_git_dir"
test -O "$common_git_dir"

lock_file="$common_git_dir/xie-schema-test.lock"

if [ -e "$lock_file" ] || [ -L "$lock_file" ]; then
  test -f "$lock_file"
  test ! -L "$lock_file"
  test -O "$lock_file"
fi

exec {schema_lock_fd}>>"$lock_file"

if ! /usr/bin/flock -n "$schema_lock_fd"; then
  printf 'SCHEMA_TEST_LOCK_BUSY\n' >&2
  exit 1
fi

printf 'CORE_SCHEMA_TEST_LOCK_ACQUIRED\n'

evidence="$(mktemp -d "$root/tmp/core-management-live.XXXXXXXX")"

printf 'EVIDENCE=%s\n' "$evidence"

docker_safe() {
  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C \
    LC_ALL=C \
    TZ=UTC \
    /usr/bin/docker \
      --config "$root/tmp/schema-test-docker-config" \
      --host unix:///var/run/docker.sock \
      "$@"
}

/usr/bin/node \
  db/scripts/verify-schema-test-target.js </dev/null

pinned="$(docker_safe inspect \
  xie-library-schema-test-postgres-1 \
  --format '{{.Id}}')"

[[ "$pinned" =~ ^[a-f0-9]{64}$ ]]

verify_target() {
  /usr/bin/node \
    db/scripts/verify-schema-test-target.js \
    </dev/null || return 1

  test "$(docker_safe inspect \
    xie-library-schema-test-postgres-1 \
    --format '{{.Id}}')" = "$pinned"
}

sql() {
  docker_safe exec -i "$pinned" \
    sh -ec '
      PGPASSWORD="$POSTGRES_PASSWORD" exec psql \
        -X -w -v ON_ERROR_STOP=1 \
        -h 127.0.0.1 \
        -U library_bootstrap \
        -d xie_library \
        -At
    '
}

cat > "$evidence/foundation.sql" <<'SQL'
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
SQL

verify_target

image="$(docker_safe image inspect \
  xie-library-schema-test-core-management-api:latest \
  --format '{{.Id}}')"

[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]

# Bind the immutable runtime image to the current build inputs.
/usr/bin/node \
  db/scripts/core-runtime-source-manifest.js \
  > "$evidence/runtime-source-manifest.json"

source_digest="$(
  /usr/bin/node - "$evidence/runtime-source-manifest.json" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');

const manifest = JSON.parse(
  fs.readFileSync(process.argv[2], 'utf8'),
);

assert.equal(manifest.version, 1);
assert.match(manifest.digest, /^[a-f0-9]{64}$/);

process.stdout.write(manifest.digest);
JS
)"

image_digest="$(docker_safe image inspect \
  "$image" \
  --format '{{index .Config.Labels "org.xie.library.core.source-sha256"}}')"

source_manifest_version="$(
  /usr/bin/node - "$evidence/runtime-source-manifest.json" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');

const manifest = JSON.parse(
  fs.readFileSync(process.argv[2], 'utf8'),
);

assert.equal(manifest.version, 1);

process.stdout.write(String(manifest.version));
JS
)"

image_manifest_version="$(docker_safe image inspect \
  "$image" \
  --format '{{index .Config.Labels "org.xie.library.core.manifest-version"}}')"

if [[ "$image_manifest_version" != "$source_manifest_version" ]]; then
  printf 'CORE_RUNTIME_IMAGE_PROVENANCE_REJECTED\n' >&2
  printf 'CORE_RUNTIME_MANIFEST_VERSION_REJECTED\n' >&2
  printf 'EXPECTED_MANIFEST_VERSION=%s\n' "$source_manifest_version" >&2
  printf 'Rebuild the core acceptance image using the protected builder.\n' >&2
  exit 1
fi

if [[ "$image_digest" != "$source_digest" ]]; then
  printf 'CORE_RUNTIME_IMAGE_PROVENANCE_REJECTED\n' >&2
  printf 'EXPECTED_SOURCE_DIGEST=%s\n' "$source_digest" >&2
  printf 'Rebuild the core acceptance image from current sources.\n' >&2
  exit 1
fi

printf '%s\n' "$source_digest" \
  > "$evidence/runtime-source-digest.txt"

printf '%s\n' "$source_manifest_version" \
  > "$evidence/runtime-manifest-version.txt"

printf 'CORE_RUNTIME_MANIFEST_VERSION_VERIFIED\n'

printf 'CORE_RUNTIME_IMAGE_PROVENANCE_VERIFIED\n'

printf '%s\n' "$image" > "$evidence/image-id.txt"
printf '%s\n' "$pinned" > "$evidence/database-container-id.txt"

sql < "$evidence/foundation.sql" \
  > "$evidence/foundation.before.json"

/usr/bin/node - "$evidence/foundation.before.json" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');

const state = JSON.parse(
  fs.readFileSync(process.argv[2], 'utf8'),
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

console.log('CORE_EMPTY_FOUNDATION_VERIFIED');
JS

sources=(
  "$runner"
  "$testfile"
  "db/scripts/run-core-management-acceptance.sh"
  "$evidence/foundation.sql"
  "$evidence/foundation.before.json"
  "$evidence/image-id.txt"
  "$evidence/runtime-source-manifest.json"
  "$evidence/runtime-source-digest.txt"
  "$evidence/runtime-manifest-version.txt"
  "db/scripts/core-runtime-source-manifest.js"
  "$evidence/database-container-id.txt"
)

if [ "$mode" = http ]; then

  /usr/bin/node <<'JS' > "$evidence/fixtures.log"
const { randomUUID } = require('node:crypto');

for (let i = 0; i < 4; i++) {
  console.log(randomUUID());
}
JS

  /usr/bin/python3 \
    db/scripts/core-management-http-cleanup.py \
    "$evidence" > "$evidence/cleanup.sql"

  sources+=(
    db/scripts/core-management-http-cleanup.py
    "$evidence/fixtures.log"
    "$evidence/cleanup.sql"
  )

fi

sha256sum "${sources[@]}" \
  > "$evidence/source-checksums.txt"

sha256sum -c "$evidence/source-checksums.txt"

verify_target

sql < "$evidence/foundation.sql" \
  > "$evidence/foundation.pre-execution.json"

cmp \
  "$evidence/foundation.before.json" \
  "$evidence/foundation.pre-execution.json"

cleanup_required=0

cleanup() {
  verify_target || return 1

  if [ -f "$evidence/container-name.log" ]; then

    local name
    local active

    name="$(cat "$evidence/container-name.log")"

    [[ "$name" =~ ^${prefix}-[0-9a-f-]{36}$ ]] \
      || return 1

    active="$(docker_safe ps -a \
      --filter "name=^/${name}$" \
      --format '{{.Names}}')" || return 1

    test -z "$active" || return 1

  fi

  sha256sum -c "$evidence/source-checksums.txt" \
    || return 1

  if [ "$mode" = http ]; then

    sql < "$evidence/cleanup.sql" \
      > "$evidence/cleanup.log" 2>&1 || return 1

    cat "$evidence/cleanup.log"

  fi

  sql < "$evidence/foundation.sql" \
    > "$evidence/foundation.after.json" || return 1

  cmp \
    "$evidence/foundation.before.json" \
    "$evidence/foundation.after.json" || return 1

  verify_target || return 1

  printf 'CORE_DATABASE_FOUNDATION_RESTORED\n'
}

on_exit() {
  local status=$?

  trap - EXIT INT TERM

  if [ "$cleanup_required" -eq 1 ]; then

    if cleanup; then
      printf '0\n' > "$evidence/cleanup-status.txt"
    else
      printf '1\n' > "$evidence/cleanup-status.txt"

      printf 'CORE_CLEANUP_FAILED\n' >&2
      printf 'STOP: Do not rerun until cleanup is resolved.\n' >&2
      printf 'EVIDENCE=%s\n' "$evidence" >&2

      exit 1
    fi

  fi

  exit "$status"
}

trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cleanup_required=1

set +e

/usr/bin/node \
  "$runner" \
  "$image" \
  "$pinned" \
  "$evidence" \
  </dev/null 2>&1 | tee "$evidence/integration.log"

statuses=("${PIPESTATUS[@]}")

set -e

printf '%s\n' "${statuses[0]}" \
  > "$evidence/integration-exit-status.txt"

if cleanup; then

  cleanup_required=0

  printf '0\n' > "$evidence/cleanup-status.txt"

else

  cleanup_required=0

  printf '1\n' > "$evidence/cleanup-status.txt"

  printf 'CORE_CLEANUP_FAILED\n' >&2
  printf 'STOP: Do not rerun until cleanup is resolved.\n' >&2

  exit 1

fi

set +e

/usr/bin/node - "$evidence" "$mode" "$expected" "${statuses[1]}" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const [evidence, mode, expectedText, captureStatus] =
  process.argv.slice(2);

const expected = Number(expectedText);

const read = name =>
  fs.readFileSync(path.join(evidence, name), 'utf8');

const lines = read('integration.log').split(/\r?\n/);

const checks = lines
  .map(line => /^PASS (\d+): (.+)$/.exec(line))
  .filter(Boolean);

console.log(`EXPECTED_CHECKS=${expected}`);
console.log(`VERIFIED_CHECKS=${checks.length}`);

try {
  assert.equal(captureStatus, '0');
  assert.equal(read('integration-exit-status.txt').trim(), '0');
  assert.equal(read('cleanup-status.txt').trim(), '0');

  assert.deepEqual(
    checks.map(check => Number(check[1])),
    Array.from({ length: expected }, (_, i) => i + 1),
  );

  const markers = mode === 'http'
    ? [
        'CORE_HTTP_RUNTIME_CHECKS=32',
        'LIVE_CORE_HTTP_RUNTIME_PASSED',
        'CORE_HTTP_POST_EXECUTION_TARGET_VERIFIED',
        'LIVE_CORE_HTTP_CONTAINER_EXECUTION_PASSED',
      ]
    : [
        'CORE_MANAGEMENT_CHECKS=29',
        'CORE_FIXTURE_ROLLBACK_VERIFIED',
        'LIVE_CORE_MANAGEMENT_PASSED',
        'CORE_POST_EXECUTION_TARGET_VERIFIED',
        'LIVE_CORE_CONTAINER_EXECUTION_PASSED',
      ];

  for (const marker of markers) {
    assert(lines.includes(marker), `Missing marker: ${marker}`);
  }

  console.log('CORE_PERMANENT_ACCEPTANCE_PASSED');

} catch (error) {
  console.error(error.message);
  console.error('CORE_PERMANENT_ACCEPTANCE_FAILED');
  process.exitCode = 1;
}
JS

verdict=$?

set -e

{
  printf 'MODE=%s\n' "$mode"
  printf 'VERDICT_EXIT_STATUS=%s\n' "$verdict"
  printf 'EXPECTED_CHECKS=%s\n' "$expected"
  printf 'RUNNER_EXIT_STATUS=%s\n' "${statuses[0]}"
  printf 'CLEANUP_EXIT_STATUS=0\n'
  printf 'DATABASE_FOUNDATION=RESTORED\n'
  printf 'SEQUENCE_ADVANCEMENT_EXCLUDED=true\n'
  printf 'RUNTIME_IMAGE=%s\n' "$image"
  printf 'RUNTIME_SOURCE_DIGEST=%s\n' "$source_digest"
  printf 'RUNTIME_MANIFEST_VERSION=%s\n' "$source_manifest_version"
  printf 'BASE_COMMIT=%s\n' "$(git rev-parse HEAD)"
  printf 'RECORDED_AT_UTC=%s\n' "$(date -u +%FT%TZ)"
} > "$evidence/acceptance-record.txt"

(
  cd "$evidence"

  find . -maxdepth 1 -type f \
    ! -name 'acceptance-checksums.sha256' \
    -print0 |
    sort -z |
    xargs -0 sha256sum \
      > acceptance-checksums.sha256

  sha256sum -c acceptance-checksums.sha256
)

printf '\nEVIDENCE=%s\n' "$evidence"

exit "$verdict"
