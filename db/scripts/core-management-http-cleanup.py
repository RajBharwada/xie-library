import hashlib
import hmac
import json
import re
import sys
from pathlib import Path

assert len(sys.argv) == 2

evidence = Path(sys.argv[1])
fixtures = (evidence / "fixtures.log").read_text().splitlines()

assert len(fixtures) == 4
assert len(set(fixtures)) == 4

for fixture in fixtures:
    assert re.fullmatch(
        r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}"
        r"-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
        fixture,
    )

staff_fixtures = fixtures[:3]
kiosk_id = fixtures[3]

staff_people = [
    f"TEST-AUTH-{fixture}"
    for fixture in staff_fixtures
]

emails = [
    f"auth.{fixture}@xavier.ac.in"
    for fixture in staff_fixtures
]

prefix = f"CORE-HTTP-{kiosk_id}"

student_ids = [
    f"{prefix}-001",
    f"{prefix}-002",
]

department = f"Historical-{prefix}"
current_department = f"Current-{prefix}"

key = hmac.new(
    bytes.fromhex("11" * 32),
    b"xie-library-auth-rate-limit-key-v1",
    hashlib.sha256,
).digest()


def fingerprint(scope, identifier):
    payload = json.dumps(
        [
            "xie-library-auth-rate-limit-v1",
            scope,
            identifier,
        ],
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")

    return hmac.new(
        key,
        payload,
        hashlib.sha256,
    ).hexdigest()


def quoted(values):
    return ", ".join(f"'{value}'" for value in values)


staff_ids = ", ".join(
    f"'{fixture}'::uuid"
    for fixture in staff_fixtures
)

staff_values = quoted(staff_people)
email_values = quoted(emails)
student_values = quoted(student_ids)

fingerprints = []

for operation in ("request", "verify"):
    for email in emails:
        scope = f"otp_{operation}_email"
        fingerprints.append(
            (scope, fingerprint(scope, email))
        )

    for ip in ("127.0.0.1", "::1"):
        scope = f"otp_{operation}_ip"
        fingerprints.append(
            (scope, fingerprint(scope, ip))
        )

rate_values = ",\n".join(
    f"('{scope}', '{digest}')"
    for scope, digest in fingerprints
)

ownership_checks = []

for fixture, person, email in zip(
    staff_fixtures,
    staff_people,
    emails,
):
    ownership_checks.append(f"""
    IF EXISTS (
        SELECT 1
        FROM public.staff
        WHERE id = '{fixture}'::uuid
          AND (
              xie_id <> '{person}'
              OR email <> '{email}'
          )
    ) THEN
        RAISE EXCEPTION 'Unexpected staff fixture ownership';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.people
        WHERE xie_id = '{person}'
          AND email IS DISTINCT FROM '{email}'
    ) THEN
        RAISE EXCEPTION 'Unexpected staff person ownership';
    END IF;
    """)

ownership_sql = "\n".join(ownership_checks)

print(f"""
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

DO $$
BEGIN

    {ownership_sql}

    IF EXISTS (
        SELECT 1
        FROM public.people
        WHERE xie_id IN ({student_values})
          AND (
              person_type <> 'student'
              OR department NOT IN (
                  '{department}',
                  '{current_department}'
              )
          )
    ) THEN
        RAISE EXCEPTION 'Unexpected student fixture ownership';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id IN ({student_values})
          AND department <> '{department}'
    ) THEN
        RAISE EXCEPTION 'Unexpected visit fixture ownership';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.kiosk_devices
        WHERE id = '{kiosk_id}'::uuid
          AND name <> '{prefix}'
    ) THEN
        RAISE EXCEPTION 'Unexpected kiosk fixture ownership';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.kiosk_scan_requests
        WHERE device_id = '{kiosk_id}'::uuid
    ) THEN
        RAISE EXCEPTION 'Unexpected kiosk scan records';
    END IF;

END
$$;

DELETE FROM public.sessions
WHERE staff_id IN ({staff_ids});

DELETE FROM public.totp_challenges
WHERE staff_id IN ({staff_ids});

DELETE FROM public.login_otps
WHERE staff_id IN ({staff_ids})
  AND email IN ({email_values});

DELETE FROM public.auth_rate_limit_events
WHERE (scope, key_hash) IN (
    {rate_values}
);

DELETE FROM public.visits
WHERE xie_id IN ({student_values})
  AND department = '{department}';

DELETE FROM public.staff
WHERE id IN ({staff_ids})
  AND xie_id IN ({staff_values})
  AND email IN ({email_values});

DELETE FROM public.people
WHERE xie_id IN ({staff_values})
  AND email IN ({email_values});

DELETE FROM public.people
WHERE xie_id IN ({student_values})
  AND person_type = 'student'
  AND department IN (
      '{department}',
      '{current_department}'
  );

DELETE FROM public.kiosk_devices
WHERE id = '{kiosk_id}'::uuid
  AND name = '{prefix}';

COMMIT;
""")
