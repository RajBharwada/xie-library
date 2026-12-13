#!/usr/bin/bash -p

set -Eeuo pipefail
umask 077

root="$1"
evidence="$2"
image="$3"
pinned="$4"

cd "$root"

docker_safe() {
  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C LC_ALL=C TZ=UTC \
    /usr/bin/docker \
    --config "$root/tmp/schema-test-docker-config" \
    --host unix:///var/run/docker.sock \
    "$@"
}

verify_target() {
  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C LC_ALL=C TZ=UTC \
    /usr/bin/node db/scripts/verify-schema-test-target.js || return 1

  test "$(docker_safe inspect \
    xie-library-schema-test-postgres-1 \
    --format '{{.Id}}')" = "$pinned"
}

sql() {
  docker_safe exec "$pinned" \
    sh -c '
      PGPASSWORD="$POSTGRES_PASSWORD" exec psql \
        -X -w \
        -v ON_ERROR_STOP=1 \
        -h 127.0.0.1 \
        -U library_bootstrap \
        -d xie_library \
        -Atc "$1"
    ' sh "$1"
}

foundation() {
  sql "
    SELECT jsonb_build_object(
      'migrations', (
        SELECT jsonb_agg(
          jsonb_build_array(id, name, run_on)
          ORDER BY id
        )
        FROM library_meta.pgmigrations
      ),
      'settings', (
        SELECT jsonb_agg(
          to_jsonb(s)
          ORDER BY s.key
        )
        FROM public.settings s
      ),
      'kiosk_count', (
        SELECT count(*)
        FROM public.kiosk_devices
      ),
      'scan_request_count', (
        SELECT count(*)
        FROM public.kiosk_scan_requests
      ),
      'people_count', (
        SELECT count(*)
        FROM public.people
      ),
      'visit_count', (
        SELECT count(*)
        FROM public.visits
      )
    );
  "
}

verify_target

test "$(sql 'SELECT count(*) FROM public.kiosk_devices;')" = "0"
test "$(sql 'SELECT count(*) FROM public.kiosk_scan_requests;')" = "0"
test "$(sql 'SELECT count(*) FROM public.people;')" = "0"
test "$(sql 'SELECT count(*) FROM public.visits;')" = "0"


test "$(sql 'SELECT count(*) FROM library_meta.pgmigrations;')" = "5"

test "$(sql 'SELECT count(*) FROM public.settings;')" = "4"

foundation > "$evidence/foundation.before.json"

cleanup() {
  original_status=$?

  trap - EXIT INT TERM

  set +e

  cleanup_status=0

  if [[ -f "$evidence/fixtures.log" ]]; then

    printf '\n=== EXACT FIXTURE CLEANUP ===\n'

    if ! verify_target; then
      echo "CRITICAL: TARGET_VERIFICATION_FAILED_BEFORE_CLEANUP"
      exit 1
    fi

    mapfile -t ids < "$evidence/fixtures.log"

    uuid_pattern='^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'

    if [[ "${#ids[@]}" -ne 2 ||
          ! "${ids[0]:-}" =~ $uuid_pattern ||
          ! "${ids[1]:-}" =~ $uuid_pattern ||
          "${ids[0]:-}" == "${ids[1]:-}" ]]; then

      echo "CRITICAL: INVALID_FIXTURE_OWNERSHIP_RECORD"
      exit 1
    fi

    if ! sql "
      BEGIN;

      DELETE FROM public.kiosk_scan_requests
      WHERE device_id IN (
        '${ids[0]}'::uuid,
        '${ids[1]}'::uuid
      );

      DELETE FROM public.visits
      WHERE xie_id IN (
        'TX-${ids[0]}',
        'TX-${ids[1]}'
      );

      DELETE FROM public.people
      WHERE xie_id IN (
        'TX-${ids[0]}',
        'TX-${ids[1]}'
      );

      DELETE FROM public.kiosk_devices
      WHERE id IN (
        '${ids[0]}'::uuid,
        '${ids[1]}'::uuid
      );

      COMMIT;
    "; then
      cleanup_status=1
    fi

    remaining="$(sql "
      SELECT count(*)
      FROM public.kiosk_devices
      WHERE id IN (
        '${ids[0]}'::uuid,
        '${ids[1]}'::uuid
      );
    ")"

    remaining_requests="$(sql "
      SELECT count(*)
      FROM public.kiosk_scan_requests
      WHERE device_id IN (
        '${ids[0]}'::uuid,
        '${ids[1]}'::uuid
      );
    ")" || cleanup_status=1

    if [[ "$remaining_requests" != "0" ]]; then
      cleanup_status=1
    fi

    if [[ "$remaining" != "0" ]]; then
      cleanup_status=1
    fi

    remaining_people="$(sql "
      SELECT count(*)
      FROM public.people
      WHERE xie_id IN (
        'TX-${ids[0]}',
        'TX-${ids[1]}'
      );
    ")" || cleanup_status=1

    remaining_visits="$(sql "
      SELECT count(*)
      FROM public.visits
      WHERE xie_id IN (
        'TX-${ids[0]}',
        'TX-${ids[1]}'
      );
    ")" || cleanup_status=1

    if [[ "$remaining_people" != "0" ||
          "$remaining_visits" != "0" ]]; then
      cleanup_status=1
    fi

    if [[ "$cleanup_status" -eq 0 ]]; then
      echo "SYNTHETIC_FIXTURES_ABSENT"
    fi
  fi

  printf '\n=== FOUNDATION RESTORATION ===\n'

  if ! verify_target; then
    cleanup_status=1
  elif ! foundation > "$evidence/foundation.after.json"; then
    cleanup_status=1
  elif ! cmp \
    "$evidence/foundation.before.json" \
    "$evidence/foundation.after.json"; then

    cleanup_status=1
  else
    echo "EXACT_DATABASE_FOUNDATION_RESTORED"
  fi

  if [[ "$cleanup_status" -ne 0 ]]; then
    echo "CRITICAL: DATABASE_CLEANUP_NOT_ACCEPTED"
    exit 1
  fi

  exit "$original_status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf '\n=== LIVE ATTENDANCE TRANSACTION ACCEPTANCE ===\n'

/usr/bin/env -i \
  PATH=/usr/bin:/bin \
  LANG=C LC_ALL=C TZ=UTC \
  XIE_HTTP_EVIDENCE="$evidence" \
  /usr/bin/node \
  "$root/db/scripts/run-attendance-transaction-integration.js" \
  "$image" \
  "$pinned" \
  2>&1 | tee "$evidence/attendance-transaction.log"

grep -Fxq \
  '37 LIVE ATTENDANCE INTEGRATION CHECKS PASSED' \
  "$evidence/attendance-transaction.log"

grep -Fxq \
  'API_GRACEFUL_SHUTDOWN_PASSED' \
  "$evidence/attendance-transaction.log"

grep -Fxq \
  'LIVE KIOSK HTTP EXECUTION COMPLETED' \
  "$evidence/attendance-transaction.log"

grep -Fxq \
  'LIVE_ATTENDANCE_TRANSACTION_CHECKS_PASSED' \
  "$evidence/attendance-transaction.log"

grep -Fxq \
  '12 LIVE CANDIDATE ATTENDANCE CHECKS PASSED' \
  "$evidence/attendance-transaction.log"

echo "LIVE_TRANSACTION_ASSERTIONS_ACCEPTED"
