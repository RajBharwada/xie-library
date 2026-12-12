
\set ON_ERROR_STOP on

BEGIN;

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

SET LOCAL ROLE library_app;

SELECT public.test_assert(
    current_user = 'library_app',
    'Restricted application identity active'
);


-- ============================================================
-- Synthetic kiosk devices
-- ============================================================

INSERT INTO public.kiosk_devices (
    id, name, token_hash
)
VALUES
    (
        '00000000-0000-4000-8000-000000000101',
        'Synthetic Kiosk A',
        repeat('a', 64)
    ),
    (
        '00000000-0000-4000-8000-000000000102',
        'Synthetic Kiosk B',
        repeat('b', 64)
    );


-- ============================================================
-- 1. Valid scan result
-- ============================================================

INSERT INTO public.kiosk_scan_requests (
    device_id,
    scan_id,
    request_hash,
    scanned_at,
    received_at,
    processed_at,
    http_status,
    response
)
VALUES (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000201',
    repeat('c', 64),
    CURRENT_TIMESTAMP - INTERVAL '1 minute',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    200,
    '{"synthetic": true, "result": "entry"}'::JSONB
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.kiosk_scan_requests
        WHERE device_id =
            '00000000-0000-4000-8000-000000000101'
          AND scan_id =
            '00000000-0000-4000-8000-000000000201'
          AND http_status = 200
          AND response ->> 'result' = 'entry'
    ),
    'Valid scan result persisted and readable'
);


-- ============================================================
-- 2. Duplicate scan protection
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        SELECT *
        FROM public.kiosk_scan_requests
        WHERE device_id =
            '00000000-0000-4000-8000-000000000101'
          AND scan_id =
            '00000000-0000-4000-8000-000000000201'
    $sql$,
    '23505',
    'Duplicate device and scan identifier rejected',
    'kiosk_scan_requests_pkey'
);


-- ============================================================
-- 3. Device-specific idempotency
-- ============================================================

INSERT INTO public.kiosk_scan_requests (
    device_id,
    scan_id,
    request_hash,
    scanned_at,
    received_at,
    processed_at,
    http_status,
    response
)
SELECT
    '00000000-0000-4000-8000-000000000102',
    scan_id,
    request_hash,
    scanned_at,
    received_at,
    processed_at,
    http_status,
    response
FROM public.kiosk_scan_requests
WHERE device_id =
    '00000000-0000-4000-8000-000000000101';

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
        FROM public.kiosk_scan_requests
        WHERE scan_id =
            '00000000-0000-4000-8000-000000000201'
    ),
    'Different devices may use the same scan identifier'
);


-- ============================================================
-- 4. Invalid device
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000999',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            200,
            '{}'::JSONB
        )
    $sql$,
    '23503',
    'Unknown kiosk device rejected',
    'kiosk_scan_requests_device_id_fkey'
);


-- ============================================================
-- 5. Invalid scan identifier
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            '00000000-0000-0000-0000-000000000000',
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            200,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Non-UUIDv4 scan identifier rejected',
    'kiosk_scan_requests_scan_id_check'
);


-- ============================================================
-- 6. Invalid request fingerprint
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            'invalid-hash',
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            200,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Invalid request fingerprint rejected',
    'kiosk_scan_requests_hash_check'
);


-- ============================================================
-- 7. Invalid processing timestamps
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP - INTERVAL '1 second',
            200,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Processing before request receipt rejected',
    'kiosk_scan_requests_processing_order_check'
);


-- ============================================================
-- 8. Response status restrictions
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            503,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Transient server failure cannot be persisted',
    'kiosk_scan_requests_status_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            429,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Rate-limit response cannot be persisted',
    'kiosk_scan_requests_retryable_status_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            401,
            '{}'::JSONB
        )
    $sql$,
    '23514',
    'Authentication failure cannot be persisted',
    'kiosk_scan_requests_retryable_status_check'
);


-- ============================================================
-- 9. Terminal rejection persistence
-- ============================================================

INSERT INTO public.kiosk_scan_requests (
    device_id,
    scan_id,
    request_hash,
    scanned_at,
    received_at,
    processed_at,
    http_status,
    response
)
VALUES (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000202',
    repeat('e', 64),
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    422,
    '{"error":{"code":"SYNTHETIC_REJECTION"}}'::JSONB
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.kiosk_scan_requests
        WHERE scan_id =
            '00000000-0000-4000-8000-000000000202'
          AND http_status = 422
    ),
    'Terminal rejection result can be persisted'
);


-- ============================================================
-- 10. Response body validation
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.kiosk_scan_requests
        VALUES (
            '00000000-0000-4000-8000-000000000101',
            gen_random_uuid(),
            repeat('d', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            200,
            '[]'::JSONB
        )
    $sql$,
    '23514',
    'Non-object response rejected',
    'kiosk_scan_requests_response_check'
);


-- ============================================================
-- 11. Restricted modification privileges
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        UPDATE public.kiosk_scan_requests
        SET response = '{"tampered":true}'::JSONB
    $sql$,
    '42501',
    'Stored scan response modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.kiosk_scan_requests
        SET request_hash = repeat('f', 64)
    $sql$,
    '42501',
    'Stored request fingerprint modification denied'
);

SELECT public.test_expect_error(
    $sql$
        TRUNCATE public.kiosk_scan_requests
    $sql$,
    '42501',
    'Scan history truncation denied'
);


-- ============================================================
-- 12. Transactional atomicity
-- ============================================================

INSERT INTO public.people (
    xie_id, person_type, full_name,
    department, year, division
)
VALUES (
    'TEST-KIOSK-STUDENT',
    'student',
    'Synthetic Kiosk Student',
    'Computer Engineering',
    1,
    'A'
);

SELECT public.test_expect_error(
    $sql$
        WITH attendance AS (
            INSERT INTO public.visits (
                xie_id, entry_at, mode, source,
                person_type, department, year, division
            )
            VALUES (
                'TEST-KIOSK-STUDENT',
                CURRENT_TIMESTAMP,
                'entry_only',
                'scan',
                'student',
                'Computer Engineering',
                1,
                'A'
            )
            RETURNING id
        )
        INSERT INTO public.kiosk_scan_requests (
            device_id,
            scan_id,
            request_hash,
            scanned_at,
            received_at,
            processed_at,
            http_status,
            response
        )
        SELECT
            '00000000-0000-4000-8000-000000000101',
            '00000000-0000-4000-8000-000000000201',
            repeat('c', 64),
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP,
            200,
            jsonb_build_object('visitId', id)
        FROM attendance
    $sql$,
    '23505',
    'Duplicate idempotency result aborts attendance operation',
    'kiosk_scan_requests_pkey'
);

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.visits
        WHERE xie_id = 'TEST-KIOSK-STUDENT'
    ),
    'Failed idempotency insertion leaves no attendance record'
);


-- ============================================================
-- 13. Retention cleanup
-- ============================================================

DELETE FROM public.kiosk_scan_requests
WHERE device_id =
    '00000000-0000-4000-8000-000000000102';

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.kiosk_scan_requests
        WHERE device_id =
            '00000000-0000-4000-8000-000000000102'
    ),
    'Scan result cleanup permitted'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
        FROM public.kiosk_scan_requests
    ),
    'Unrelated scan results preserved during cleanup'
);

RESET ROLE;

ROLLBACK;

\echo KIOSK IDEMPOTENCY DATABASE TESTS: PASS
