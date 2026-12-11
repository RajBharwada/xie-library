
\set ON_ERROR_STOP on

BEGIN;

DELETE FROM public.login_otps
WHERE staff_id =
    '00000000-0000-4000-8000-000000001001'
AND email = 'integration.otp@xavier.ac.in';

DELETE FROM public.staff
WHERE id =
    '00000000-0000-4000-8000-000000001001'
AND xie_id = 'TEST-INTEGRATION-OTP-001'
AND email = 'integration.otp@xavier.ac.in';

DELETE FROM public.people
WHERE xie_id = 'TEST-INTEGRATION-OTP-001'
AND email = 'integration.otp@xavier.ac.in';

COMMIT;

\echo OTP INTEGRATION FIXTURES: REMOVED
