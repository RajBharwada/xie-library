
\set ON_ERROR_STOP on

BEGIN;

-- ============================================================
-- Test helpers
-- ============================================================

-- These functions exist only inside this transaction.
-- They execute with the caller's privileges.

CREATE FUNCTION public.test_assert(
    condition BOOLEAN,
    test_name TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
    IF condition IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'FAIL: %', test_name;
    END IF;

    RAISE NOTICE 'PASS: %', test_name;
END;
$$;


CREATE FUNCTION public.test_expect_error(
    statement TEXT,
    expected_state TEXT,
    test_name TEXT,
    expected_constraint TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    actual_state TEXT;
    actual_constraint TEXT;
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS
            actual_state = RETURNED_SQLSTATE,
            actual_constraint = CONSTRAINT_NAME;

        IF actual_state <> expected_state THEN
            RAISE EXCEPTION
                'FAIL: %; expected SQLSTATE %, received %',
                test_name,
                expected_state,
                actual_state;
        END IF;

        IF expected_constraint IS NOT NULL
            AND actual_constraint IS DISTINCT FROM expected_constraint
        THEN
            RAISE EXCEPTION
                'FAIL: %; expected constraint %, received %',
                test_name,
                expected_constraint,
                actual_constraint;
        END IF;

        RAISE NOTICE 'PASS: %', test_name;
        RETURN;
    END;

    RAISE EXCEPTION
        'FAIL: %; operation unexpectedly succeeded',
        test_name;
END;
$$;

REVOKE ALL ON FUNCTION
    public.test_assert(BOOLEAN, TEXT)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
    public.test_expect_error(TEXT, TEXT, TEXT, TEXT)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    public.test_assert(BOOLEAN, TEXT)
TO library_app;

GRANT EXECUTE ON FUNCTION
    public.test_expect_error(TEXT, TEXT, TEXT, TEXT)
TO library_app;


-- ============================================================
-- Execute application tests using restricted privileges
-- ============================================================

SET LOCAL ROLE library_app;

SELECT public.test_assert(
    current_user = 'library_app',
    'Application identity is active'
);


-- ============================================================
-- 1. PEOPLE
-- ============================================================

INSERT INTO public.people (
    xie_id,
    person_type,
    full_name,
    department,
    year,
    division,
    email
)
VALUES
    (
        'TEST-STUDENT-001',
        'student',
        'Synthetic Student',
        'Computer Engineering',
        1,
        'A',
        'synthetic.student@student.xavier.ac.in'
    ),
    (
        'TEST-FACULTY-001',
        'faculty',
        'Synthetic Faculty',
        'Computer Engineering',
        NULL,
        NULL,
        'synthetic.faculty@xavier.ac.in'
    );

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
        FROM public.people
        WHERE xie_id IN (
            'TEST-STUDENT-001',
            'TEST-FACULTY-001'
        )
    ),
    'Valid student and faculty creation'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.people (
            xie_id, person_type, full_name,
            department, year, division
        )
        VALUES (
            'TEST-STUDENT-001', 'student',
            'Duplicate Student', 'Computer Engineering',
            1, 'A'
        )
    $sql$,
    '23505',
    'Duplicate XIE ID rejected',
    'people_pkey'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.people (
            xie_id, person_type, full_name,
            department, year, division
        )
        VALUES (
            'TEST-INVALID-001', 'visitor',
            'Invalid Person', 'Computer Engineering',
            NULL, NULL
        )
    $sql$,
    '23514',
    'Invalid person type rejected'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.people (
            xie_id, person_type, full_name,
            department, year, division
        )
        VALUES (
            'TEST-INVALID-002', 'student',
            'Invalid Student', 'Computer Engineering',
            5, 'A'
        )
    $sql$,
    '23514',
    'Invalid academic year rejected',
    'people_academic_fields_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.people (
            xie_id, person_type, full_name,
            department, year, division
        )
        VALUES (
            'TEST-INVALID-003', 'student',
            'Invalid Student', 'Computer Engineering',
            NULL, NULL
        )
    $sql$,
    '23514',
    'Missing student academic fields rejected',
    'people_academic_fields_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.people (
            xie_id, person_type, full_name,
            department, year, division
        )
        VALUES (
            'TEST-INVALID-004', 'faculty',
            'Invalid Faculty', 'Computer Engineering',
            2, 'B'
        )
    $sql$,
    '23514',
    'Faculty academic fields rejected',
    'people_academic_fields_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.people
        SET xie_id = 'CHANGED-ID'
        WHERE xie_id = 'TEST-STUDENT-001'
    $sql$,
    '42501',
    'Application cannot change XIE ID'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.people
        WHERE xie_id = 'TEST-STUDENT-001'
    $sql$,
    '42501',
    'Application cannot permanently delete people'
);


-- ============================================================
-- 2. VISITS
-- ============================================================

INSERT INTO public.visits (
    xie_id,
    entry_at,
    mode,
    source,
    person_type,
    department,
    year,
    division
)
VALUES (
    'TEST-STUDENT-001',
    '2026-01-01 04:00:00+00',
    'entry_only',
    'scan',
    'student',
    'Computer Engineering',
    1,
    'A'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND mode = 'entry_only'
          AND exit_at IS NULL
          AND auto_closed = FALSE
    ),
    'Entry-only attendance creation'
);

INSERT INTO public.visits (
    xie_id,
    entry_at,
    mode,
    source,
    person_type,
    department,
    year,
    division
)
VALUES (
    'TEST-STUDENT-001',
    '2026-01-02 04:00:00+00',
    'entry_exit',
    'scan',
    'student',
    'Computer Engineering',
    1,
    'A'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND mode = 'entry_exit'
          AND exit_at IS NULL
          AND auto_closed = FALSE
    ),
    'Open entry-exit attendance creation'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.visits (
            xie_id, entry_at, mode, source,
            person_type, department, year, division
        )
        VALUES (
            'TEST-STUDENT-001',
            '2026-01-02 04:30:00+00',
            'entry_exit', 'scan',
            'student', 'Computer Engineering', 1, 'A'
        )
    $sql$,
    '23505',
    'Second open visit rejected',
    'visits_one_open_visit_idx'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.visits
        SET exit_at = '2026-01-02 03:00:00+00'
        WHERE xie_id = 'TEST-STUDENT-001'
          AND mode = 'entry_exit'
    $sql$,
    '23514',
    'Exit before entry rejected',
    'visits_timestamp_order_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.visits
        SET exit_at = '2026-01-01 05:00:00+00'
        WHERE xie_id = 'TEST-STUDENT-001'
          AND mode = 'entry_only'
    $sql$,
    '23514',
    'Entry-only exit timestamp rejected',
    'visits_entry_only_check'
);

UPDATE public.visits
SET exit_at = '2026-01-02 05:00:00+00'
WHERE xie_id = 'TEST-STUDENT-001'
  AND mode = 'entry_exit'
  AND exit_at IS NULL
  AND auto_closed = FALSE;

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND exit_at - entry_at = INTERVAL '1 hour'
    ),
    'Visit exit and duration recorded'
);

INSERT INTO public.visits (
    xie_id, entry_at, mode, source,
    person_type, department, year, division
)
VALUES (
    'TEST-STUDENT-001',
    '2026-01-03 04:00:00+00',
    'entry_exit', 'manual',
    'student', 'Computer Engineering', 1, 'A'
);

UPDATE public.visits
SET auto_closed = TRUE
WHERE xie_id = 'TEST-STUDENT-001'
  AND mode = 'entry_exit'
  AND exit_at IS NULL
  AND auto_closed = FALSE;

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND auto_closed = TRUE
          AND exit_at IS NULL
    ),
    'Automatic closure without fabricated exit time'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.visits
        SET exit_at = '2026-01-03 05:00:00+00'
        WHERE xie_id = 'TEST-STUDENT-001'
          AND auto_closed = TRUE
    $sql$,
    '23514',
    'Auto-closed visit cannot contain an exit timestamp',
    'visits_auto_closed_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.visits (
            xie_id, entry_at, mode, source,
            person_type, department, year, division
        )
        VALUES (
            'NONEXISTENT-PERSON',
            CURRENT_TIMESTAMP,
            'entry_only', 'scan',
            'student', 'Computer Engineering', 1, 'A'
        )
    $sql$,
    '23503',
    'Unknown person attendance rejected',
    'visits_xie_id_fkey'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.visits
        SET year = 4
        WHERE xie_id = 'TEST-STUDENT-001'
    $sql$,
    '42501',
    'Historical academic snapshot cannot be modified'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
    $sql$,
    '42501',
    'Attendance deletion denied'
);


-- ============================================================
-- 3. HISTORICAL SNAPSHOT PRESERVATION
-- ============================================================

UPDATE public.people
SET year = 2,
    division = 'B',
    updated_at = CURRENT_TIMESTAMP
WHERE xie_id = 'TEST-STUDENT-001';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.people
        WHERE xie_id = 'TEST-STUDENT-001'
          AND year = 2
          AND division = 'B'
    ),
    'Academic promotion successful'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 3
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND year = 1
          AND division = 'A'
    ),
    'Previous attendance snapshots preserved'
);

INSERT INTO public.visits (
    xie_id, entry_at, mode, source,
    person_type, department, year, division
)
SELECT
    xie_id,
    '2026-01-04 04:00:00+00',
    'entry_exit',
    'scan',
    person_type,
    department,
    year,
    division
FROM public.people
WHERE xie_id = 'TEST-STUDENT-001';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
          AND year = 2
          AND division = 'B'
          AND exit_at IS NULL
          AND auto_closed = FALSE
    ),
    'New visit allowed after automatic closure'
);


-- ============================================================
-- 4. STAFF
-- ============================================================

INSERT INTO public.staff (
    id, xie_id, email, role
)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'TEST-FACULTY-001',
    'synthetic.faculty@xavier.ac.in',
    'faculty'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.staff (
            xie_id, email, role
        )
        VALUES (
            'TEST-STUDENT-001',
            'synthetic.student@student.xavier.ac.in',
            'faculty'
        )
    $sql$,
    '23514',
    'Student-domain faculty account rejected',
    'staff_role_domain_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.staff (
            xie_id, email, role
        )
        VALUES (
            'TEST-STUDENT-001',
            'synthetic@example.com',
            'admin'
        )
    $sql$,
    '23514',
    'External-domain administrator rejected',
    'staff_role_domain_check'
);

INSERT INTO public.staff (
    id, xie_id, email, role
)
VALUES (
    '00000000-0000-4000-8000-000000000002',
    'TEST-STUDENT-001',
    'synthetic.student@student.xavier.ac.in',
    'admin'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.staff
        WHERE xie_id = 'TEST-STUDENT-001'
          AND role = 'admin'
    ),
    'Explicit student administrator exception supported'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.staff
        SET role = 'superadmin'
        WHERE xie_id = 'TEST-FACULTY-001'
    $sql$,
    '23514',
    'Undefined staff role rejected'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.staff
        WHERE xie_id = 'TEST-FACULTY-001'
    $sql$,
    '42501',
    'Staff deletion denied'
);


-- ============================================================
-- 5. SESSIONS
-- ============================================================

INSERT INTO public.sessions (
    id_hash,
    staff_id,
    created_at,
    last_seen,
    expires_at,
    ip,
    user_agent
)
VALUES (
    repeat('a', 64),
    '00000000-0000-4000-8000-000000000001',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '12 hours',
    '192.0.2.10',
    'Synthetic test client'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
    ),
    'Valid session creation'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.sessions (
            id_hash, staff_id,
            created_at, last_seen, expires_at
        )
        VALUES (
            'invalid-hash',
            '00000000-0000-4000-8000-000000000001',
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP + INTERVAL '12 hours'
        )
    $sql$,
    '23514',
    'Invalid session hash rejected',
    'sessions_id_hash_check'
);

UPDATE public.sessions
SET last_seen = CURRENT_TIMESTAMP + INTERVAL '5 minutes'
WHERE id_hash = repeat('a', 64);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
          AND last_seen > created_at
    ),
    'Session activity update permitted'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.sessions
        SET expires_at = CURRENT_TIMESTAMP + INTERVAL '30 days'
        WHERE id_hash = repeat('a', 64)
    $sql$,
    '42501',
    'Application cannot extend absolute session expiry'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.sessions
        SET last_seen = expires_at
        WHERE id_hash = repeat('a', 64)
    $sql$,
    '23514',
    'Activity at absolute expiry rejected',
    'sessions_timestamp_order_check'
);

DELETE FROM public.sessions
WHERE id_hash = repeat('a', 64);

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
    ),
    'Session revocation permitted'
);


-- ============================================================
-- 6. LOGIN OTPS
-- ============================================================

INSERT INTO public.login_otps (
    email,
    issuance_id,
    staff_id,
    code_hash,
    issued_at,
    expires_at,
    cooldown_until
)
VALUES (
    'synthetic.faculty@xavier.ac.in',
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001',
    repeat('b', 64),
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '10 minutes',
    CURRENT_TIMESTAMP + INTERVAL '60 seconds'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'synthetic.faculty@xavier.ac.in'
          AND attempts = 0
          AND used = FALSE
          AND invalidated_at IS NULL
    ),
    'OTP initial state correct'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.login_otps
        SET attempts = 6
        WHERE email = 'synthetic.faculty@xavier.ac.in'
    $sql$,
    '23514',
    'OTP attempt limit enforced',
    'login_otps_attempts_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.login_otps
        SET cooldown_until = expires_at + INTERVAL '1 minute'
        WHERE email = 'synthetic.faculty@xavier.ac.in'
    $sql$,
    '23514',
    'Invalid OTP cooldown rejected',
    'login_otps_timestamp_order_check'
);

UPDATE public.login_otps
SET attempts = 1,
    used = TRUE
WHERE email = 'synthetic.faculty@xavier.ac.in';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'synthetic.faculty@xavier.ac.in'
          AND used = TRUE
          AND attempts = 1
    ),
    'OTP consumption state supported'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.login_otps
        SET invalidated_at = CURRENT_TIMESTAMP
        WHERE email = 'synthetic.faculty@xavier.ac.in'
    $sql$,
    '23514',
    'Consumed OTP cannot also be invalidated',
    'login_otps_state_check'
);

DELETE FROM public.login_otps
WHERE email = 'synthetic.faculty@xavier.ac.in';

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'synthetic.faculty@xavier.ac.in'
    ),
    'OTP cleanup permitted'
);


-- ============================================================
-- 7. KIOSK DEVICES
-- ============================================================

INSERT INTO public.kiosk_devices (
    id, name, token_hash
)
VALUES (
    '00000000-0000-4000-8000-000000000004',
    'Synthetic Kiosk',
    repeat('c', 64)
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.kiosk_devices
        WHERE token_hash = repeat('c', 64)
          AND is_active = TRUE
    ),
    'Kiosk registration successful'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_devices (
            name, token_hash
        )
        VALUES (
            'Duplicate Kiosk',
            repeat('c', 64)
        )
    $sql$,
    '23505',
    'Duplicate kiosk token hash rejected',
    'kiosk_devices_token_hash_key'
);

UPDATE public.kiosk_devices
SET last_seen = CURRENT_TIMESTAMP,
    is_active = FALSE
WHERE id = '00000000-0000-4000-8000-000000000004';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.kiosk_devices
        WHERE id = '00000000-0000-4000-8000-000000000004'
          AND is_active = FALSE
          AND last_seen IS NOT NULL
    ),
    'Kiosk activity and revocation supported'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.kiosk_devices
        WHERE id = '00000000-0000-4000-8000-000000000004'
    $sql$,
    '42501',
    'Kiosk permanent deletion denied'
);


-- ============================================================
-- 8. SETTINGS
-- ============================================================

UPDATE public.settings
SET value = '"entry_exit"'::JSONB
WHERE key = 'scan_mode';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.settings
        WHERE key = 'scan_mode'
          AND value = '"entry_exit"'::JSONB
    ),
    'Valid scan-mode update'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.settings
        SET value = '"invalid_mode"'::JSONB
        WHERE key = 'scan_mode'
    $sql$,
    '23514',
    'Invalid scan mode rejected',
    'settings_known_values_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.settings
        SET value = '-10'::JSONB
        WHERE key = 'duplicate_window_entry_only'
    $sql$,
    '23514',
    'Negative duplicate window rejected',
    'settings_known_values_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.settings
        SET value = '60.5'::JSONB
        WHERE key = 'duplicate_window_entry_exit'
    $sql$,
    '23514',
    'Fractional duplicate window rejected',
    'settings_known_values_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.settings
        SET value = '"60"'::JSONB
        WHERE key = 'duplicate_window_entry_exit'
    $sql$,
    '23514',
    'Incorrect configuration value type rejected',
    'settings_known_values_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.settings
        SET value = '"25:00"'::JSONB
        WHERE key = 'close_time'
    $sql$,
    '23514',
    'Invalid closing time rejected',
    'settings_known_values_check'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.settings
        WHERE key = 'scan_mode'
    $sql$,
    '42501',
    'Configuration deletion denied'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.settings (key, value)
        VALUES ('unauthorized_setting', 'true'::JSONB)
    $sql$,
    '42501',
    'Unauthorized configuration creation denied'
);


-- ============================================================
-- 9. AUDIT LOG
-- ============================================================

INSERT INTO public.audit_log (
    actor_type,
    actor_id,
    action,
    target,
    details,
    ip
)
VALUES (
    'staff',
    '00000000-0000-4000-8000-000000000001',
    'test.audit',
    'synthetic-record',
    '{"synthetic": true}'::JSONB,
    '192.0.2.10'
);

SELECT public.test_expect_error(
    $sql$
        SELECT * FROM public.audit_log
    $sql$,
    '42501',
    'Application audit-log reading denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.audit_log
        SET action = 'tampered'
    $sql$,
    '42501',
    'Application audit-log modification denied'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.audit_log
    $sql$,
    '42501',
    'Application audit-log deletion denied'
);

SELECT public.test_expect_error(
    $sql$
        TRUNCATE public.audit_log
    $sql$,
    '42501',
    'Application audit-log truncation denied'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.audit_log (
            actor_type, action
        )
        VALUES ('staff', 'test.invalid')
    $sql$,
    '23514',
    'Staff audit event requires actor identity',
    'audit_log_actor_id_check'
);


-- ============================================================
-- 10. IMPORT BATCHES
-- ============================================================

INSERT INTO public.import_batches (
    id,
    filename,
    imported_by,
    added,
    updated,
    deactivated,
    rejected,
    report
)
VALUES (
    '00000000-0000-4000-8000-000000000005',
    'synthetic-test.xlsx',
    '00000000-0000-4000-8000-000000000002',
    10,
    5,
    2,
    1,
    '{"synthetic": true}'::JSONB
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.import_batches
        WHERE id = '00000000-0000-4000-8000-000000000005'
          AND added = 10
          AND updated = 5
          AND deactivated = 2
          AND rejected = 1
    ),
    'Import batch creation successful'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.import_batches (
            filename, imported_by, added
        )
        VALUES (
            'invalid.xlsx',
            '00000000-0000-4000-8000-000000000002',
            -1
        )
    $sql$,
    '23514',
    'Negative import count rejected',
    'import_batches_counts_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.import_batches
        SET added = 999
    $sql$,
    '42501',
    'Import history modification denied'
);

SELECT public.test_expect_error(
    $sql$
        DELETE FROM public.import_batches
    $sql$,
    '42501',
    'Import history deletion denied'
);


-- ============================================================
-- 11. INFRASTRUCTURE PERMISSIONS
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        CREATE TABLE public.unauthorized_table (
            id INTEGER
        )
    $sql$,
    '42501',
    'Application table creation denied'
);

SELECT public.test_expect_error(
    $sql$
        SELECT * FROM library_meta.pgmigrations
    $sql$,
    '42501',
    'Migration metadata access denied'
);

SELECT public.test_expect_error(
    $sql$
        ALTER TABLE public.people
        ADD COLUMN unauthorized_column TEXT
    $sql$,
    '42501',
    'Application schema alteration denied'
);


-- ============================================================
-- 12. OWNER-SIDE VERIFICATION
-- ============================================================

RESET ROLE;

SELECT public.test_assert(
    current_user = 'library_bootstrap',
    'Administrative verification identity restored'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 1
        FROM public.audit_log
        WHERE action = 'test.audit'
          AND target = 'synthetic-record'
    ),
    'Audit record successfully preserved'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 4
        FROM public.visits
        WHERE xie_id = 'TEST-STUDENT-001'
    ),
    'All four attendance records preserved'
);


-- ============================================================
-- 13. ROLLBACK
-- ============================================================

ROLLBACK;

\echo CORE SCHEMA FUNCTIONAL TESTS: PASS
