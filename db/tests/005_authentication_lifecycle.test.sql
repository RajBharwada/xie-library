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

REVOKE ALL ON FUNCTION
    public.test_assert(BOOLEAN, TEXT)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    public.test_assert(BOOLEAN, TEXT)
TO library_app;

SET LOCAL ROLE library_app;

SELECT public.test_assert(
    current_user = 'library_app',
    'Restricted application identity active'
);

INSERT INTO public.people (
    xie_id,
    person_type,
    full_name,
    department,
    designation,
    email
)
VALUES
(
    'TEST-AUTH-LIFECYCLE-001',
    'faculty',
    'Synthetic Authentication Account',
    'Testing',
    'Librarian',
    'lifecycle.test@xavier.ac.in'
),
(
    'TEST-AUTH-LIFECYCLE-002',
    'faculty',
    'Synthetic Independent Account',
    'Testing',
    'Librarian',
    'lifecycle.control@xavier.ac.in'
);

INSERT INTO public.staff (
    id,
    xie_id,
    email,
    role,
    totp_secret_encrypted
)
VALUES
(
    '00000000-0000-4000-8000-000000000501',
    'TEST-AUTH-LIFECYCLE-001',
    'lifecycle.test@xavier.ac.in',
    'librarian',
    convert_to('synthetic-secret-one', 'UTF8')
),
(
    '00000000-0000-4000-8000-000000000502',
    'TEST-AUTH-LIFECYCLE-002',
    'lifecycle.control@xavier.ac.in',
    'librarian',
    convert_to('synthetic-secret-two', 'UTF8')
);

RESET ROLE;

CREATE FUNCTION public.test_lifecycle_create_auth_state(
    account_id UUID,
    account_email TEXT,
    fingerprint TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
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
        repeat(fingerprint, 64),
        account_id,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + INTERVAL '12 hours',
        '192.0.2.10',
        'Synthetic lifecycle test'
    );

    INSERT INTO public.totp_challenges (
        id_hash,
        staff_id,
        created_at,
        expires_at
    )
    VALUES (
        repeat(fingerprint, 64),
        account_id,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + INTERVAL '5 minutes'
    );

    INSERT INTO public.login_otps (
        email,
        issuance_id,
        staff_id,
        code_hash,
        issued_at,
        expires_at,
        cooldown_until,
        attempts,
        used
    )
    VALUES (
        account_email,
        gen_random_uuid(),
        account_id,
        repeat(fingerprint, 64),
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + INTERVAL '10 minutes',
        CURRENT_TIMESTAMP + INTERVAL '1 minute',
        0,
        FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.test_lifecycle_create_auth_state(
    account_id UUID,
    account_email TEXT,
    fingerprint TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.test_lifecycle_create_auth_state(
    account_id UUID,
    account_email TEXT,
    fingerprint TEXT
) TO library_app;

SET LOCAL ROLE library_app;


RESET ROLE;

CREATE FUNCTION public.test_lifecycle_assert_revoked(
    account_id UUID,
    reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
    PERFORM public.test_assert(
        NOT EXISTS (
            SELECT 1
            FROM public.sessions
            WHERE staff_id = account_id
        ),
        reason || ': sessions revoked'
    );

    PERFORM public.test_assert(
        NOT EXISTS (
            SELECT 1
            FROM public.totp_challenges
            WHERE staff_id = account_id
              AND consumed_at IS NULL
        ),
        reason || ': pending TOTP challenges revoked'
    );

    PERFORM public.test_assert(
        NOT EXISTS (
            SELECT 1
            FROM public.login_otps
            WHERE staff_id = account_id
              AND used = FALSE
              AND invalidated_at IS NULL
        ),
        reason || ': pending OTPs revoked'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.test_lifecycle_assert_revoked(
    account_id UUID,
    reason TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.test_lifecycle_assert_revoked(
    account_id UUID,
    reason TEXT
) TO library_app;

SET LOCAL ROLE library_app;


SELECT public.test_lifecycle_create_auth_state(
    '00000000-0000-4000-8000-000000000501',
    'lifecycle.test@xavier.ac.in',
    'a'
);

SELECT public.test_lifecycle_create_auth_state(
    '00000000-0000-4000-8000-000000000502',
    'lifecycle.control@xavier.ac.in',
    'b'
);

-- Ordinary profile changes must preserve authentication.

UPDATE public.people
SET full_name = 'Updated Synthetic Name'
WHERE xie_id = 'TEST-AUTH-LIFECYCLE-001';

UPDATE public.staff
SET totp_last_used_step = 60000000
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
    ),
    'Non-security profile and replay updates preserve session'
);

-- Unchanged security values must preserve authentication.

UPDATE public.staff
SET role = role,
    email = email,
    is_active = is_active,
    totp_secret_encrypted = totp_secret_encrypted
WHERE id = '00000000-0000-4000-8000-000000000501';

UPDATE public.people
SET is_active = is_active
WHERE xie_id = 'TEST-AUTH-LIFECYCLE-001';

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
    ),
    'Unchanged security values preserve session'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('a', 64)
          AND consumed_at IS NULL
    ),
    'Unchanged security values preserve TOTP challenge'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'lifecycle.test@xavier.ac.in'
          AND used = FALSE
          AND invalidated_at IS NULL
    ),
    'Unchanged security values preserve OTP'
);

SELECT public.test_assert(
    (
        SELECT totp_last_used_step = 60000000
        FROM public.staff
        WHERE id = '00000000-0000-4000-8000-000000000501'
    ),
    'Unchanged secret preserves replay counter'
);

SAVEPOINT role_reduction;

UPDATE public.staff
SET role = 'faculty'
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Role reduction'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'lifecycle.test@xavier.ac.in'
          AND invalidated_at IS NOT NULL
          AND cooldown_until =
              issued_at + INTERVAL '1 minute'
    ),
    'Revocation preserves existing OTP cooldown'
);

ROLLBACK TO SAVEPOINT role_reduction;


-- Verify that revocation participates in transaction rollback.

SAVEPOINT lifecycle_rollback;

UPDATE public.staff
SET role = 'admin'
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Role change'
);

ROLLBACK TO SAVEPOINT lifecycle_rollback;

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('a', 64)
    ),
    'Rollback restores revoked session'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('a', 64)
          AND consumed_at IS NULL
    ),
    'Rollback restores pending TOTP challenge'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'lifecycle.test@xavier.ac.in'
          AND used = FALSE
          AND invalidated_at IS NULL
    ),
    'Rollback restores pending OTP'
);

-- Each mutation starts from the same authenticated fixture.

SAVEPOINT email_change;

UPDATE public.staff
SET email = 'lifecycle.changed@xavier.ac.in'
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Email change'
);

ROLLBACK TO SAVEPOINT email_change;

SAVEPOINT secret_change;

UPDATE public.staff
SET totp_secret_encrypted =
    convert_to('replacement-synthetic-secret', 'UTF8')
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'TOTP secret replacement'
);

SELECT public.test_assert(
    (
        SELECT totp_last_used_step IS NULL
        FROM public.staff
        WHERE id =
            '00000000-0000-4000-8000-000000000501'
    ),
    'Secret replacement resets TOTP replay state'
);

ROLLBACK TO SAVEPOINT secret_change;

SAVEPOINT staff_deactivation;

UPDATE public.staff
SET is_active = FALSE
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Staff deactivation'
);

UPDATE public.staff
SET is_active = TRUE
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Staff reactivation'
);

ROLLBACK TO SAVEPOINT staff_deactivation;

SAVEPOINT person_deactivation;

UPDATE public.people
SET is_active = FALSE
WHERE xie_id = 'TEST-AUTH-LIFECYCLE-001';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Person deactivation'
);

UPDATE public.people
SET is_active = TRUE
WHERE xie_id = 'TEST-AUTH-LIFECYCLE-001';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Person reactivation'
);

ROLLBACK TO SAVEPOINT person_deactivation;

-- Final revocation must not affect another account.

UPDATE public.staff
SET role = 'admin'
WHERE id = '00000000-0000-4000-8000-000000000501';

SELECT public.test_lifecycle_assert_revoked(
    '00000000-0000-4000-8000-000000000501',
    'Final account revocation'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE id_hash = repeat('b', 64)
    ),
    'Independent account session preserved'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.totp_challenges
        WHERE id_hash = repeat('b', 64)
          AND consumed_at IS NULL
    ),
    'Independent account TOTP challenge preserved'
);

SELECT public.test_assert(
    EXISTS (
        SELECT 1
        FROM public.login_otps
        WHERE email = 'lifecycle.control@xavier.ac.in'
          AND used = FALSE
          AND invalidated_at IS NULL
    ),
    'Independent account OTP preserved'
);

RESET ROLE;

ROLLBACK;

\echo AUTHENTICATION LIFECYCLE DATABASE TESTS: PASS
