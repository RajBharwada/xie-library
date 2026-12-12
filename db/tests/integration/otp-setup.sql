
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
    'TEST-INTEGRATION-OTP-001',
    'faculty',
    'Synthetic OTP Test Account',
    'Testing',
    'integration.otp@xavier.ac.in'
);

INSERT INTO public.staff (
    id,
    xie_id,
    email,
    role
)
VALUES (
    '00000000-0000-4000-8000-000000001001',
    'TEST-INTEGRATION-OTP-001',
    'integration.otp@xavier.ac.in',
    'faculty'
);

COMMIT;

\echo OTP INTEGRATION FIXTURES: CREATED
