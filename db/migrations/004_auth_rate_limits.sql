
-- Up Migration

-- ============================================================
-- XIE Library Attendance System
-- Migration 004: Persistent authentication rate limiting
-- ============================================================


-- ============================================================
-- 1. Authentication rate-limit events
-- ============================================================

CREATE TABLE public.auth_rate_limit_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    scope TEXT NOT NULL,

    key_hash TEXT NOT NULL,

    occurred_at TIMESTAMPTZ NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT auth_rate_limit_events_scope_check
        CHECK (
            scope IN (
                'otp_request_email',
                'otp_request_ip',
                'otp_verify_email',
                'otp_verify_ip'
            )
        ),

    CONSTRAINT auth_rate_limit_events_key_hash_check
        CHECK (
            key_hash ~ '^[0-9a-f]{64}$'
        )
);


-- ============================================================
-- 2. Sliding-window lookup index
-- ============================================================

CREATE INDEX auth_rate_limit_events_lookup_idx
    ON public.auth_rate_limit_events (
        scope,
        key_hash,
        occurred_at
    );


-- ============================================================
-- 3. Expired event cleanup index
-- ============================================================

CREATE INDEX auth_rate_limit_events_occurred_at_idx
    ON public.auth_rate_limit_events (occurred_at);


-- ============================================================
-- 4. Database documentation
-- ============================================================

COMMENT ON TABLE public.auth_rate_limit_events IS
    'Persistent authentication events for sliding-window rate limiting.';

COMMENT ON COLUMN public.auth_rate_limit_events.scope IS
    'Authentication operation and identifier category.';

COMMENT ON COLUMN public.auth_rate_limit_events.key_hash IS
    'Domain-separated HMAC-SHA-256 identifier fingerprint.';

COMMENT ON COLUMN public.auth_rate_limit_events.occurred_at IS
    'Server-controlled timestamp of an accepted rate-limit event.';


-- ============================================================
-- 5. Restricted application permissions
-- ============================================================

REVOKE ALL
ON public.auth_rate_limit_events
FROM PUBLIC, library_app;

GRANT SELECT, INSERT, DELETE
ON public.auth_rate_limit_events
TO library_app;

REVOKE ALL
ON SEQUENCE public.auth_rate_limit_events_id_seq
FROM PUBLIC, library_app;

GRANT USAGE
ON SEQUENCE public.auth_rate_limit_events_id_seq
TO library_app;


-- Down Migration

DROP TABLE public.auth_rate_limit_events;
