#!/usr/bin/bash -p

set -Eeuo pipefail
umask 077

if [[ "$#" -ne 1 ||
      "$1" != "--confirm-schema-test" ]]; then
  echo "Explicit schema-test confirmation required" >&2
  exit 1
fi

ROOT="$(
  builtin cd -P "${BASH_SOURCE[0]%/*}/../.."
  builtin pwd -P
)"

builtin cd "$ROOT"

/usr/bin/env -i \
  PATH=/usr/bin:/bin \
  LANG=C LC_ALL=C TZ=UTC \
  /usr/bin/node \
  db/scripts/verify-schema-test-target.js

docker_safe() {
  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C LC_ALL=C TZ=UTC \
    /usr/bin/docker \
    --config "$ROOT/tmp/schema-test-docker-config" \
    --host unix:///var/run/docker.sock \
    "$@"
}

pinned="$(docker_safe inspect \
  xie-library-schema-test-postgres-1 \
  --format '{{.Id}}')"

image="$(docker_safe image inspect \
  xie-library-schema-test-attendance-api:latest \
  --format '{{.Id}}')"

[[ "$pinned" =~ ^[a-f0-9]{64}$ ]]
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]

evidence="$(/usr/bin/mktemp -d \
  "$ROOT/tmp/attendance-transaction-integration.XXXXXXXX")"

printf 'HTTP_TEST_EVIDENCE=%s\n' "$evidence"

printf '%s\n' "$pinned" \
  > "$evidence/postgres-container.log"

printf '%s\n' "$image" \
  > "$evidence/api-image.log"

/usr/bin/bash -p \
  "$ROOT/db/scripts/attendance-transaction-acceptance.sh" \
  "$ROOT" \
  "$evidence" \
  "$image" \
  "$pinned" \
  2>&1 | /usr/bin/tee "$evidence/acceptance.log"

/usr/bin/grep -Fxq \
  'EXACT_DATABASE_FOUNDATION_RESTORED' \
  "$evidence/acceptance.log"

/usr/bin/grep -Fxq \
  'SYNTHETIC_FIXTURES_ABSENT' \
  "$evidence/acceptance.log"

echo "PERMANENT_ATTENDANCE_TRANSACTION_INTEGRATION_PASSED"
