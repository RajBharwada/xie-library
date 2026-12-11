
\set ON_ERROR_STOP on

BEGIN;

DELETE FROM public.sessions
WHERE staff_id =
    '00000000-0000-4000-8000-000000001002';

DELETE FROM public.totp_challenges
WHERE staff_id =
    '00000000-0000-4000-8000-000000001002';

DELETE FROM public.staff
WHERE id =
    '00000000-0000-4000-8000-000000001002'
AND xie_id = 'TEST-INTEGRATION-TOTP-001'
AND email = 'integration.totp@xavier.ac.in';

DELETE FROM public.people
WHERE xie_id = 'TEST-INTEGRATION-TOTP-001'
AND email = 'integration.totp@xavier.ac.in';

COMMIT;

\echo TOTP INTEGRATION FIXTURES: REMOVED
