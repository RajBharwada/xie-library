import hashlib
import hmac
import json
import re
import sys
from pathlib import Path

assert len(sys.argv) == 2

evidence = Path(sys.argv[1])

fixtures = (
    evidence / "fixtures.log"
).read_text().splitlines()

assert len(fixtures) == 2
assert len(set(fixtures)) == 2

for fixture in fixtures:
    assert re.fullmatch(
        r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}"
        r"-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
        fixture,
    )

# Synthetic integration key only.
secret = bytes.fromhex("11" * 32)

key = hmac.new(
    secret,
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

emails = [
    f"auth.{fixture}@xavier.ac.in"
    for fixture in fixtures
]

xie_ids = [
    f"TEST-AUTH-{fixture}"
    for fixture in fixtures
]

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

staff_ids = ", ".join(
    f"'{fixture}'::uuid"
    for fixture in fixtures
)

people_ids = ", ".join(
    f"'{identifier}'"
    for identifier in xie_ids
)

email_values = ", ".join(
    f"'{email}'"
    for email in emails
)

rate_values = ",\n".join(
    f"('{scope}', '{digest}')"
    for scope, digest in fingerprints
)

print(f"""
BEGIN;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.staff
        WHERE id IN ({staff_ids})
          AND (
              xie_id NOT IN ({people_ids})
              OR email NOT IN ({email_values})
          )
    ) THEN
        RAISE EXCEPTION 'Unexpected staff fixture ownership';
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

DELETE FROM public.staff
WHERE id IN ({staff_ids})
  AND xie_id IN ({people_ids})
  AND email IN ({email_values});

DELETE FROM public.people
WHERE xie_id IN ({people_ids})
  AND email IN ({email_values});

COMMIT;
""")
