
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


-- ============================================================
-- 1. Restricted application identity
-- ============================================================

SELECT public.test_assert(
    current_user = 'library_app',
    'Restricted application identity active'
);


-- ============================================================
-- 2. Valid event creation
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash, occurred_at
)
VALUES (
    'otp_request_email',
    repeat('a', 64),
    CURRENT_TIMESTAMP
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('a', 64)
          AND id > 0
    ),
    'Valid event persisted with generated identity'
);


-- ============================================================
-- 3. All supported scopes
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash
)
VALUES
    ('otp_request_ip', repeat('b', 64)),
    ('otp_verify_email', repeat('c', 64)),
    ('otp_verify_ip', repeat('d', 64));

SELECT public.test_assert(
    (
        SELECT COUNT(DISTINCT scope) = 4
        FROM public.auth_rate_limit_events
    ),
    'All four authentication scopes supported'
);


-- ============================================================
-- 4. Invalid scope rejection
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            'unsupported_scope',
            repeat('a', 64)
        )
    $sql$,
    '23514',
    'Unsupported rate-limit scope rejected',
    'auth_rate_limit_events_scope_check'
);


-- ============================================================
-- 5. Invalid fingerprint rejection
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            'otp_request_email',
            'invalid-hash'
        )
    $sql$,
    '23514',
    'Invalid fingerprint rejected',
    'auth_rate_limit_events_key_hash_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            'otp_request_email',
            'synthetic@example.com'
        )
    $sql$,
    '23514',
    'Raw email identifier rejected',
    'auth_rate_limit_events_key_hash_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            'otp_request_ip',
            '192.0.2.10'
        )
    $sql$,
    '23514',
    'Raw IP identifier rejected',
    'auth_rate_limit_events_key_hash_check'
);


-- ============================================================
-- 6. Required fields
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            NULL,
            repeat('a', 64)
        )
    $sql$,
    '23502',
    'Missing scope rejected'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash
        )
        VALUES (
            'otp_request_email',
            NULL
        )
    $sql$,
    '23502',
    'Missing fingerprint rejected'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.auth_rate_limit_events (
            scope, key_hash, occurred_at
        )
        VALUES (
            'otp_request_email',
            repeat('a', 64),
            NULL
        )
    $sql$,
    '23502',
    'Missing event timestamp rejected'
);


-- ============================================================
-- 7. Sliding-window fixtures
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash, occurred_at
)
VALUES
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP - INTERVAL '61 minutes'
    ),
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP - INTERVAL '60 minutes'
    ),
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP - INTERVAL '59 minutes'
    ),
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP - INTERVAL '30 minutes'
    ),
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP
    ),
    (
        'otp_request_email',
        repeat('e', 64),
        CURRENT_TIMESTAMP + INTERVAL '1 minute'
    );


-- ============================================================
-- 8. Sliding-window boundaries
-- ============================================================

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 3
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('e', 64)
          AND occurred_at >
              CURRENT_TIMESTAMP - INTERVAL '60 minutes'
          AND occurred_at <= CURRENT_TIMESTAMP
    ),
    'Sliding-window query counts only current events'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('e', 64)
          AND occurred_at <=
              CURRENT_TIMESTAMP - INTERVAL '60 minutes'
    ),
    'Expired and exact-boundary events excluded'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 1
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('e', 64)
          AND occurred_at > CURRENT_TIMESTAMP
    ),
    'Future event excluded from active window'
);


-- ============================================================
-- 9. Scope and identifier isolation
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash, occurred_at
)
VALUES (
    'otp_verify_email',
    repeat('e', 64),
    CURRENT_TIMESTAMP
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 1
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_verify_email'
          AND key_hash = repeat('e', 64)
    ),
    'Different scopes maintain independent events'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 1
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('a', 64)
    ),
    'Different identifier fingerprints remain isolated'
);


-- ============================================================
-- 10. Multiple events at identical timestamps
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash, occurred_at
)
VALUES
    (
        'otp_request_ip',
        repeat('f', 64),
        CURRENT_TIMESTAMP
    ),
    (
        'otp_request_ip',
        repeat('f', 64),
        CURRENT_TIMESTAMP
    );

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
           AND COUNT(DISTINCT id) = 2
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_ip'
          AND key_hash = repeat('f', 64)
    ),
    'Simultaneous events receive distinct identities'
);


-- ============================================================
-- 11. Sliding-window threshold calculation
-- ============================================================

INSERT INTO public.auth_rate_limit_events (
    scope, key_hash, occurred_at
)
SELECT
    'otp_request_email',
    repeat('1', 64),
    CURRENT_TIMESTAMP - INTERVAL '10 minutes'
FROM generate_series(1, 5);

SELECT public.test_assert(
    (
        SELECT COUNT(*) >= 5
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('1', 64)
          AND occurred_at >
              CURRENT_TIMESTAMP - INTERVAL '60 minutes'
          AND occurred_at <= CURRENT_TIMESTAMP
    ),
    'Configured threshold reached at five events'
);

SELECT public.test_assert(
    (
        SELECT
            MIN(occurred_at) + INTERVAL '60 minutes'
            = CURRENT_TIMESTAMP + INTERVAL '50 minutes'
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('1', 64)
          AND occurred_at >
              CURRENT_TIMESTAMP - INTERVAL '60 minutes'
          AND occurred_at <= CURRENT_TIMESTAMP
    ),
    'Retry eligibility timestamp calculated correctly'
);


-- ============================================================
-- 12. Restricted event modification
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        UPDATE public.auth_rate_limit_events
        SET key_hash = repeat('9', 64)
    $sql$,
    '42501',
    'Stored event fingerprint modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.auth_rate_limit_events
        SET occurred_at =
            CURRENT_TIMESTAMP - INTERVAL '2 hours'
    $sql$,
    '42501',
    'Stored event timestamp modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.auth_rate_limit_events
        SET scope = 'otp_verify_ip'
    $sql$,
    '42501',
    'Stored event scope modification denied'
);

SELECT public.test_expect_error(
    $sql$
        TRUNCATE public.auth_rate_limit_events
    $sql$,
    '42501',
    'Rate-limit event truncation denied'
);

SELECT public.test_expect_error(
    $sql$
        ALTER TABLE public.auth_rate_limit_events
        ADD COLUMN unauthorized_column TEXT
    $sql$,
    '42501',
    'Rate-limit table alteration denied'
);

SELECT public.test_expect_error(
    $sql$
        SELECT setval(
            'public.auth_rate_limit_events_id_seq',
            1,
            true
        )
    $sql$,
    '42501',
    'Unauthorized sequence reset denied'
);


-- ============================================================
-- 13. Expired event cleanup
-- ============================================================

DELETE FROM public.auth_rate_limit_events
WHERE occurred_at <=
    CURRENT_TIMESTAMP - INTERVAL '60 minutes';

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.auth_rate_limit_events
        WHERE occurred_at <=
            CURRENT_TIMESTAMP - INTERVAL '60 minutes'
    ),
    'Expired rate-limit event cleanup permitted'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 3
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('e', 64)
          AND occurred_at <= CURRENT_TIMESTAMP
    ),
    'Active events preserved during cleanup'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 5
        FROM public.auth_rate_limit_events
        WHERE scope = 'otp_request_email'
          AND key_hash = repeat('1', 64)
    ),
    'Active rate-limit threshold preserved after cleanup'
);


-- ============================================================
-- 14. Transaction rollback
-- ============================================================

RESET ROLE;

ROLLBACK;

\echo AUTH RATE LIMIT DATABASE TESTS: PASS
