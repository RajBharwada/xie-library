
-- Up Migration

-- ============================================================
-- XIE Library Attendance System
-- Migration 003: TOTP challenges and replay prevention
-- ============================================================


-- ============================================================
-- 1. Staff TOTP replay protection
-- ============================================================

ALTER TABLE public.staff
    ADD COLUMN totp_last_used_step BIGINT DEFAULT NULL;

ALTER TABLE public.staff
    ADD CONSTRAINT staff_totp_last_used_step_check
    CHECK (
        totp_last_used_step IS NULL
        OR totp_last_used_step >= 0
    );

COMMENT ON COLUMN public.staff.totp_last_used_step IS
    'Last successfully accepted TOTP time step for replay prevention.';

GRANT UPDATE (totp_last_used_step)
ON public.staff
TO library_app;


-- ============================================================
-- 2. Pending TOTP authentication challenges
-- ============================================================

CREATE TABLE public.totp_challenges (
    id_hash TEXT PRIMARY KEY,

    staff_id UUID NOT NULL
        REFERENCES public.staff (id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    expires_at TIMESTAMPTZ NOT NULL,

    attempts INTEGER NOT NULL DEFAULT 0,

    consumed_at TIMESTAMPTZ DEFAULT NULL,

    CONSTRAINT totp_challenges_id_hash_check
        CHECK (
            id_hash ~ '^[0-9a-f]{64}$'
        ),

    CONSTRAINT totp_challenges_attempts_check
        CHECK (
            attempts BETWEEN 0 AND 5
        ),

    CONSTRAINT totp_challenges_expiry_check
        CHECK (
            expires_at > created_at
            AND expires_at <=
                created_at + INTERVAL '5 minutes'
        ),

    CONSTRAINT totp_challenges_consumed_at_check
        CHECK (
            consumed_at IS NULL
            OR consumed_at >= created_at
        )
);


-- ============================================================
-- 3. Challenge lookup and cleanup indexes
-- ============================================================

CREATE INDEX totp_challenges_staff_id_idx
    ON public.totp_challenges (staff_id);

CREATE INDEX totp_challenges_expires_at_idx
    ON public.totp_challenges (expires_at);

CREATE UNIQUE INDEX totp_challenges_one_pending_idx
    ON public.totp_challenges (staff_id)
    WHERE consumed_at IS NULL;


-- ============================================================
-- 4. Database documentation
-- ============================================================

COMMENT ON TABLE public.totp_challenges IS
    'Short-lived second-factor authentication challenges.';

COMMENT ON COLUMN public.totp_challenges.id_hash IS
    'SHA-256 hash of a cryptographically random challenge token.';

COMMENT ON COLUMN public.totp_challenges.staff_id IS
    'Staff identity associated with the pending authentication.';

COMMENT ON COLUMN public.totp_challenges.attempts IS
    'Number of failed TOTP verification attempts.';

COMMENT ON COLUMN public.totp_challenges.consumed_at IS
    'Timestamp when the challenge was consumed or invalidated.';


-- ============================================================
-- 5. Restricted application permissions
-- ============================================================

REVOKE ALL
ON public.totp_challenges
FROM PUBLIC, library_app;

GRANT SELECT, INSERT, DELETE
ON public.totp_challenges
TO library_app;

GRANT UPDATE (attempts, consumed_at)
ON public.totp_challenges
TO library_app;


-- Down Migration

DROP TABLE public.totp_challenges;

ALTER TABLE public.staff
    DROP COLUMN totp_last_used_step;
