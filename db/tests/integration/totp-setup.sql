
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO public.people (
    xie_id,
    person_type,
    full_name,
    department,
    email
)
VALUES (
    'TEST-INTEGRATION-TOTP-001',
    'faculty',
    'Synthetic TOTP Test Account',
    'Testing',
    'integration.totp@xavier.ac.in'
);

INSERT INTO public.staff (
    id,
    xie_id,
    email,
    role,
    totp_secret_encrypted
)
VALUES (
    '00000000-0000-4000-8000-000000001002',
    'TEST-INTEGRATION-TOTP-001',
    'integration.totp@xavier.ac.in',
    'librarian',
    convert_to('synthetic-test-only', 'UTF8')
);

COMMIT;

\echo TOTP INTEGRATION FIXTURES: CREATED
