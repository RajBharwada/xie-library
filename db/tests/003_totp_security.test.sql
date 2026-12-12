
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
-- 1. Verify restricted application identity
-- ============================================================

SELECT public.test_assert(
    current_user = 'library_app',
    'Restricted application identity active'
);


-- ============================================================
-- 2. Create synthetic staff accounts
-- ============================================================

INSERT INTO public.people (
    xie_id, person_type, full_name,
    department, year, division, email
)
VALUES
    (
        'TEST-TOTP-ADMIN',
        'student',
        'Synthetic Administrator',
        'Computer Engineering',
        1,
        'A',
        'totp.admin@student.xavier.ac.in'
    ),
    (
        'TEST-TOTP-LIBRARIAN',
        'faculty',
        'Synthetic Librarian',
        'Library',
        NULL,
        NULL,
        'totp.librarian@xavier.ac.in'
    );

INSERT INTO public.staff (
    id, xie_id, email, role
)
VALUES
    (
        '00000000-0000-4000-8000-000000000301',
        'TEST-TOTP-ADMIN',
        'totp.admin@student.xavier.ac.in',
        'admin'
    ),
    (
        '00000000-0000-4000-8000-000000000302',
        'TEST-TOTP-LIBRARIAN',
        'totp.librarian@xavier.ac.in',
        'librarian'
    );

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 2
        FROM public.staff
        WHERE xie_id IN (
            'TEST-TOTP-ADMIN',
            'TEST-TOTP-LIBRARIAN'
        )
        AND totp_last_used_step IS NULL
    ),
    'New staff accounts have no accepted TOTP step'
);


-- ============================================================
-- 3. Valid TOTP challenge
-- ============================================================

INSERT INTO public.totp_challenges (
    id_hash, staff_id, created_at, expires_at
)
VALUES (
    repeat('a', 64),
    '00000000-0000-4000-8000-000000000301',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '5 minutes'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('a', 64)
          AND attempts = 0
          AND consumed_at IS NULL
    ),
    'Valid challenge created with correct initial state'
);


-- ============================================================
-- 4. Duplicate challenge protection
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            repeat('a', 64),
            '00000000-0000-4000-8000-000000000302',
            CURRENT_TIMESTAMP + INTERVAL '5 minutes'
        )
    $sql$,
    '23505',
    'Duplicate challenge token rejected',
    'totp_challenges_pkey'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            repeat('b', 64),
            '00000000-0000-4000-8000-000000000301',
            CURRENT_TIMESTAMP + INTERVAL '5 minutes'
        )
    $sql$,
    '23505',
    'Second pending challenge rejected',
    'totp_challenges_one_pending_idx'
);


-- ============================================================
-- 5. Invalid challenge data
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            'invalid-hash',
            '00000000-0000-4000-8000-000000000302',
            CURRENT_TIMESTAMP + INTERVAL '5 minutes'
        )
    $sql$,
    '23514',
    'Invalid challenge hash rejected',
    'totp_challenges_id_hash_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            repeat('c', 64),
            '00000000-0000-4000-8000-000000000999',
            CURRENT_TIMESTAMP + INTERVAL '5 minutes'
        )
    $sql$,
    '23503',
    'Unknown staff challenge rejected',
    'totp_challenges_staff_id_fkey'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            repeat('c', 64),
            '00000000-0000-4000-8000-000000000302',
            CURRENT_TIMESTAMP + INTERVAL '6 minutes'
        )
    $sql$,
    '23514',
    'Challenge lifetime above five minutes rejected',
    'totp_challenges_expiry_check'
);

SELECT public.test_expect_error(
    $sql$
        INSERT INTO public.totp_challenges (
            id_hash, staff_id, expires_at
        )
        VALUES (
            repeat('c', 64),
            '00000000-0000-4000-8000-000000000302',
            CURRENT_TIMESTAMP
        )
    $sql$,
    '23514',
    'Zero-duration challenge rejected',
    'totp_challenges_expiry_check'
);


-- ============================================================
-- 6. Attempt limits
-- ============================================================

UPDATE public.totp_challenges
SET attempts = attempts + 1
WHERE id_hash = repeat('a', 64);

SELECT public.test_assert(
    (
        SELECT attempts = 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('a', 64)
    ),
    'Failed verification attempt recorded'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET attempts = 6
        WHERE id_hash = repeat('a', 64)
    $sql$,
    '23514',
    'Maximum attempt count enforced',
    'totp_challenges_attempts_check'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET attempts = -1
        WHERE id_hash = repeat('a', 64)
    $sql$,
    '23514',
    'Negative attempt count rejected',
    'totp_challenges_attempts_check'
);


-- ============================================================
-- 7. Immutable challenge identity and expiry
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET expires_at =
            CURRENT_TIMESTAMP + INTERVAL '30 minutes'
    $sql$,
    '42501',
    'Challenge expiry modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET staff_id =
            '00000000-0000-4000-8000-000000000302'
    $sql$,
    '42501',
    'Challenge owner modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET id_hash = repeat('f', 64)
    $sql$,
    '42501',
    'Challenge token modification denied'
);

SELECT public.test_expect_error(
    $sql$
        UPDATE public.totp_challenges
        SET consumed_at =
            created_at - INTERVAL '1 second'
    $sql$,
    '23514',
    'Consumption before creation rejected',
    'totp_challenges_consumed_at_check'
);


-- ============================================================
-- 8. Challenge replacement
-- ============================================================

UPDATE public.totp_challenges
SET consumed_at = CURRENT_TIMESTAMP
WHERE id_hash = repeat('a', 64)
  AND consumed_at IS NULL;

INSERT INTO public.totp_challenges (
    id_hash, staff_id, expires_at
)
VALUES (
    repeat('b', 64),
    '00000000-0000-4000-8000-000000000301',
    CURRENT_TIMESTAMP + INTERVAL '5 minutes'
);

SELECT public.test_assert(
    (
        SELECT COUNT(*) = 1
        FROM public.totp_challenges
        WHERE staff_id =
            '00000000-0000-4000-8000-000000000301'
          AND consumed_at IS NULL
    ),
    'New challenge permitted after previous invalidation'
);


-- ============================================================
-- 9. Replay prevention state
-- ============================================================

SELECT public.test_expect_error(
    $sql$
        UPDATE public.staff
        SET totp_last_used_step = -1
        WHERE xie_id = 'TEST-TOTP-ADMIN'
    $sql$,
    '23514',
    'Negative TOTP time step rejected',
    'staff_totp_last_used_step_check'
);

UPDATE public.staff
SET totp_last_used_step = 60000001
WHERE xie_id = 'TEST-TOTP-ADMIN'
  AND (
      totp_last_used_step IS NULL
      OR totp_last_used_step < 60000001
  );

SELECT public.test_assert(
    (
        SELECT totp_last_used_step = 60000001
        FROM public.staff
        WHERE xie_id = 'TEST-TOTP-ADMIN'
    ),
    'First accepted TOTP step recorded'
);

WITH changed AS (
    UPDATE public.staff
    SET totp_last_used_step = 60000001
    WHERE xie_id = 'TEST-TOTP-ADMIN'
      AND (
          totp_last_used_step IS NULL
          OR totp_last_used_step < 60000001
      )
    RETURNING id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 0 FROM changed),
    'Conditional update rejects repeated TOTP step'
);

WITH changed AS (
    UPDATE public.staff
    SET totp_last_used_step = 60000000
    WHERE xie_id = 'TEST-TOTP-ADMIN'
      AND (
          totp_last_used_step IS NULL
          OR totp_last_used_step < 60000000
      )
    RETURNING id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 0 FROM changed),
    'Conditional update rejects older TOTP step'
);

WITH changed AS (
    UPDATE public.staff
    SET totp_last_used_step = 60000002
    WHERE xie_id = 'TEST-TOTP-ADMIN'
      AND (
          totp_last_used_step IS NULL
          OR totp_last_used_step < 60000002
      )
    RETURNING id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 1 FROM changed),
    'Conditional update accepts newer TOTP step'
);


-- ============================================================
-- 10. Single-use challenge consumption
-- ============================================================

WITH consumed AS (
    UPDATE public.totp_challenges
    SET consumed_at = CURRENT_TIMESTAMP
    WHERE id_hash = repeat('b', 64)
      AND consumed_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
      AND attempts < 5
    RETURNING staff_id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 1 FROM consumed),
    'Pending challenge consumed successfully'
);

WITH consumed AS (
    UPDATE public.totp_challenges
    SET consumed_at = CURRENT_TIMESTAMP
    WHERE id_hash = repeat('b', 64)
      AND consumed_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
      AND attempts < 5
    RETURNING staff_id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 0 FROM consumed),
    'Conditional consumption rejects challenge reuse'
);


-- ============================================================
-- 11. Expired and exhausted challenges
-- ============================================================

INSERT INTO public.totp_challenges (
    id_hash, staff_id, created_at, expires_at
)
VALUES (
    repeat('c', 64),
    '00000000-0000-4000-8000-000000000302',
    CURRENT_TIMESTAMP - INTERVAL '10 minutes',
    CURRENT_TIMESTAMP - INTERVAL '5 minutes'
);

WITH consumed AS (
    UPDATE public.totp_challenges
    SET consumed_at = CURRENT_TIMESTAMP
    WHERE id_hash = repeat('c', 64)
      AND consumed_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
      AND attempts < 5
    RETURNING staff_id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 0 FROM consumed),
    'Conditional consumption rejects expired challenge'
);

UPDATE public.totp_challenges
SET consumed_at = CURRENT_TIMESTAMP
WHERE id_hash = repeat('c', 64);

INSERT INTO public.totp_challenges (
    id_hash, staff_id, expires_at, attempts
)
VALUES (
    repeat('d', 64),
    '00000000-0000-4000-8000-000000000302',
    CURRENT_TIMESTAMP + INTERVAL '5 minutes',
    5
);

WITH consumed AS (
    UPDATE public.totp_challenges
    SET consumed_at = CURRENT_TIMESTAMP
    WHERE id_hash = repeat('d', 64)
      AND consumed_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP
      AND attempts < 5
    RETURNING staff_id
)
SELECT public.test_assert(
    (SELECT COUNT(*) = 0 FROM consumed),
    'Conditional consumption rejects exhausted challenge'
);


-- ============================================================
-- 12. Cleanup and restricted privileges
-- ============================================================

DELETE FROM public.totp_challenges
WHERE expires_at <= CURRENT_TIMESTAMP;

SELECT public.test_assert(
    NOT EXISTS (
        SELECT 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('c', 64)
    ),
    'Expired challenge cleanup permitted'
);

SELECT public.test_expect_error(
    $sql$
        TRUNCATE public.totp_challenges
    $sql$,
    '42501',
    'Challenge table truncation denied'
);

SELECT public.test_expect_error(
    $sql$
        ALTER TABLE public.totp_challenges
        ADD COLUMN unauthorized_column TEXT
    $sql$,
    '42501',
    'Challenge schema alteration denied'
);

RESET ROLE;

ROLLBACK;

\echo TOTP SECURITY DATABASE TESTS: PASS
