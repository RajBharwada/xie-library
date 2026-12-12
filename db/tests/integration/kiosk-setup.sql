
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO public.people (
    xie_id,
    person_type,
    full_name,
    department,
    year,
    division
)
VALUES
(
    'TEST-INTEGRATION-KIOSK-001',
    'student',
    'Synthetic Kiosk Student One',
    'Computer Engineering',
    2,
    'A'
),
(
    'TEST-INTEGRATION-KIOSK-002',
    'student',
    'Synthetic Kiosk Student Two',
    'Information Technology',
    3,
    'B'
);

INSERT INTO public.kiosk_devices (
    id,
    name,
    token_hash,
    is_active
)
VALUES
(
    '00000000-0000-4000-8000-000000002001',
    'Synthetic Integration Device One',
    repeat('a', 64),
    true
),
(
    '00000000-0000-4000-8000-000000002002',
    'Synthetic Integration Device Two',
    repeat('b', 64),
    true
);

COMMIT;

\echo KIOSK INTEGRATION FIXTURES: CREATED
