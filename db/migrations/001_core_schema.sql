
-- Up Migration

-- ============================================================
-- XIE Library Attendance System
-- Migration 001: Core application schema
-- ============================================================

-- ============================================================
-- 1. PEOPLE
-- ============================================================

CREATE TABLE public.people (
    xie_id TEXT PRIMARY KEY,
    person_type TEXT NOT NULL,
    full_name TEXT NOT NULL,
    department TEXT NOT NULL,
    year SMALLINT,
    division TEXT,
    designation TEXT,
    email TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT people_xie_id_check
        CHECK (
            char_length(xie_id) BETWEEN 1 AND 128
            AND xie_id = btrim(xie_id)
        ),

    CONSTRAINT people_person_type_check
        CHECK (person_type IN ('student', 'faculty')),

    CONSTRAINT people_full_name_check
        CHECK (
            char_length(full_name) BETWEEN 1 AND 250
            AND full_name = btrim(full_name)
        ),

    CONSTRAINT people_department_check
        CHECK (
            char_length(department) BETWEEN 1 AND 128
            AND department = btrim(department)
        ),

    CONSTRAINT people_academic_fields_check
        CHECK (
            (
                person_type = 'student'
                AND year IS NOT NULL
                AND year BETWEEN 1 AND 4
                AND division IS NOT NULL
                AND char_length(btrim(division)) BETWEEN 1 AND 32
            )
            OR
            (
                person_type = 'faculty'
                AND year IS NULL
                AND division IS NULL
            )
        ),

    CONSTRAINT people_email_check
        CHECK (
            email IS NULL
            OR (
                char_length(email) BETWEEN 3 AND 254
                AND email = lower(btrim(email))
                AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
            )
        ),

    CONSTRAINT people_timestamps_check
        CHECK (updated_at >= created_at)
);

CREATE INDEX people_active_department_idx
    ON public.people (department, person_type, year, division)
    WHERE is_active = TRUE;

CREATE INDEX people_email_idx
    ON public.people (email)
    WHERE email IS NOT NULL;


-- ============================================================
-- 2. VISITS
-- ============================================================

CREATE TABLE public.visits (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    xie_id TEXT NOT NULL
        REFERENCES public.people (xie_id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    entry_at TIMESTAMPTZ NOT NULL,
    exit_at TIMESTAMPTZ,

    mode TEXT NOT NULL,
    source TEXT NOT NULL,

    auto_closed BOOLEAN NOT NULL DEFAULT FALSE,

    person_type TEXT NOT NULL,
    department TEXT NOT NULL,
    year SMALLINT,
    division TEXT,

    CONSTRAINT visits_mode_check
        CHECK (mode IN ('entry_only', 'entry_exit')),

    CONSTRAINT visits_source_check
        CHECK (source IN ('scan', 'manual')),

    CONSTRAINT visits_person_type_check
        CHECK (person_type IN ('student', 'faculty')),

    CONSTRAINT visits_department_check
        CHECK (
            char_length(department) BETWEEN 1 AND 128
            AND department = btrim(department)
        ),

    CONSTRAINT visits_academic_snapshot_check
        CHECK (
            (
                person_type = 'student'
                AND year IS NOT NULL
                AND year BETWEEN 1 AND 4
                AND division IS NOT NULL
                AND char_length(btrim(division)) BETWEEN 1 AND 32
            )
            OR
            (
                person_type = 'faculty'
                AND year IS NULL
                AND division IS NULL
            )
        ),

    CONSTRAINT visits_timestamp_order_check
        CHECK (exit_at IS NULL OR exit_at >= entry_at),

    CONSTRAINT visits_entry_only_check
        CHECK (
            mode <> 'entry_only'
            OR (
                exit_at IS NULL
                AND auto_closed = FALSE
            )
        ),

    CONSTRAINT visits_auto_closed_check
        CHECK (
            auto_closed = FALSE
            OR (
                mode = 'entry_exit'
                AND exit_at IS NULL
            )
        )
);

CREATE UNIQUE INDEX visits_one_open_visit_idx
    ON public.visits (xie_id)
    WHERE mode = 'entry_exit'
        AND exit_at IS NULL
        AND auto_closed = FALSE;

CREATE INDEX visits_entry_at_idx
    ON public.visits (entry_at DESC);

CREATE INDEX visits_person_entry_idx
    ON public.visits (xie_id, entry_at DESC);

CREATE INDEX visits_department_entry_idx
    ON public.visits (department, entry_at DESC);

CREATE INDEX visits_academic_entry_idx
    ON public.visits (
        department,
        year,
        division,
        entry_at DESC
    );

CREATE INDEX visits_person_type_entry_idx
    ON public.visits (person_type, entry_at DESC);

CREATE INDEX visits_open_entry_idx
    ON public.visits (entry_at)
    WHERE mode = 'entry_exit'
        AND exit_at IS NULL
        AND auto_closed = FALSE;


-- ============================================================
-- 3. STAFF
-- ============================================================

CREATE TABLE public.staff (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    xie_id TEXT NOT NULL UNIQUE
        REFERENCES public.people (xie_id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,

    totp_secret_encrypted BYTEA,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT staff_role_check
        CHECK (role IN ('faculty', 'librarian', 'admin')),

    CONSTRAINT staff_email_format_check
        CHECK (
            char_length(email) BETWEEN 3 AND 254
            AND email = lower(btrim(email))
            AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
        ),

    CONSTRAINT staff_role_domain_check
        CHECK (
            (
                role IN ('faculty', 'librarian')
                AND split_part(email, '@', 2) = 'xavier.ac.in'
            )
            OR
            (
                role = 'admin'
                AND split_part(email, '@', 2) IN (
                    'xavier.ac.in',
                    'student.xavier.ac.in'
                )
            )
        ),

    CONSTRAINT staff_totp_secret_check
        CHECK (
            totp_secret_encrypted IS NULL
            OR octet_length(totp_secret_encrypted) > 0
        )
);

CREATE INDEX staff_active_role_idx
    ON public.staff (role)
    WHERE is_active = TRUE;


-- ============================================================
-- 4. SESSIONS
-- ============================================================

CREATE TABLE public.sessions (
    id_hash TEXT PRIMARY KEY,

    staff_id UUID NOT NULL
        REFERENCES public.staff (id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL,
    last_seen TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,

    ip INET,
    user_agent TEXT,

    CONSTRAINT sessions_id_hash_check
        CHECK (id_hash ~ '^[0-9a-f]{64}$'),

    CONSTRAINT sessions_timestamp_order_check
        CHECK (
            last_seen >= created_at
            AND expires_at > created_at
            AND last_seen < expires_at
        ),

    CONSTRAINT sessions_user_agent_check
        CHECK (
            user_agent IS NULL
            OR char_length(user_agent) <= 2048
        )
);

CREATE INDEX sessions_staff_id_idx
    ON public.sessions (staff_id);

CREATE INDEX sessions_expires_at_idx
    ON public.sessions (expires_at);

CREATE INDEX sessions_last_seen_idx
    ON public.sessions (last_seen);


-- ============================================================
-- 5. LOGIN OTPS
-- ============================================================

CREATE TABLE public.login_otps (
    email TEXT PRIMARY KEY,

    issuance_id UUID NOT NULL UNIQUE,

    staff_id UUID NOT NULL
        REFERENCES public.staff (id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    code_hash TEXT NOT NULL,

    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    cooldown_until TIMESTAMPTZ NOT NULL,

    attempts INTEGER NOT NULL DEFAULT 0,
    used BOOLEAN NOT NULL DEFAULT FALSE,

    invalidated_at TIMESTAMPTZ,

    CONSTRAINT login_otps_email_check
        CHECK (
            char_length(email) BETWEEN 3 AND 254
            AND email = lower(btrim(email))
            AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
        ),

    CONSTRAINT login_otps_code_hash_check
        CHECK (code_hash ~ '^[0-9a-f]{64}$'),

    CONSTRAINT login_otps_attempts_check
        CHECK (attempts BETWEEN 0 AND 5),

    CONSTRAINT login_otps_timestamp_order_check
        CHECK (
            expires_at > issued_at
            AND cooldown_until > issued_at
            AND cooldown_until <= expires_at
        ),

    CONSTRAINT login_otps_invalidation_check
        CHECK (
            invalidated_at IS NULL
            OR invalidated_at >= issued_at
        ),

    CONSTRAINT login_otps_state_check
        CHECK (
            used = FALSE
            OR invalidated_at IS NULL
        )
);

CREATE INDEX login_otps_staff_id_idx
    ON public.login_otps (staff_id);

CREATE INDEX login_otps_expires_at_idx
    ON public.login_otps (expires_at);


-- ============================================================
-- 6. KIOSK DEVICES
-- ============================================================

CREATE TABLE public.kiosk_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    last_seen TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT kiosk_devices_name_check
        CHECK (
            char_length(name) BETWEEN 1 AND 128
            AND name = btrim(name)
        ),

    CONSTRAINT kiosk_devices_token_hash_check
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),

    CONSTRAINT kiosk_devices_timestamp_order_check
        CHECK (
            last_seen IS NULL
            OR last_seen >= created_at
        )
);

CREATE INDEX kiosk_devices_active_idx
    ON public.kiosk_devices (id)
    WHERE is_active = TRUE;


-- ============================================================
-- 7. SETTINGS
-- ============================================================

CREATE TABLE public.settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,

    CONSTRAINT settings_key_check
        CHECK (
            char_length(key) BETWEEN 1 AND 128
            AND key ~ '^[a-z][a-z0-9_]*$'
        ),

    CONSTRAINT settings_value_check
        CHECK (jsonb_typeof(value) <> 'null'),

    CONSTRAINT settings_known_values_check
        CHECK (
            CASE key
                WHEN 'scan_mode' THEN
                    value IN (
                        '"entry_only"'::JSONB,
                        '"entry_exit"'::JSONB
                    )

                WHEN 'duplicate_window_entry_only' THEN
                    CASE
                        WHEN jsonb_typeof(value) = 'number'
                        THEN
                            (value #>> '{}')::NUMERIC
                                BETWEEN 1 AND 86400
                            AND trunc(
                                (value #>> '{}')::NUMERIC
                            ) = (value #>> '{}')::NUMERIC
                        ELSE FALSE
                    END

                WHEN 'duplicate_window_entry_exit' THEN
                    CASE
                        WHEN jsonb_typeof(value) = 'number'
                        THEN
                            (value #>> '{}')::NUMERIC
                                BETWEEN 1 AND 86400
                            AND trunc(
                                (value #>> '{}')::NUMERIC
                            ) = (value #>> '{}')::NUMERIC
                        ELSE FALSE
                    END

                WHEN 'close_time' THEN
                    jsonb_typeof(value) = 'string'
                    AND (value #>> '{}')
                        ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'

                ELSE TRUE
            END
        )
);

INSERT INTO public.settings (key, value)
VALUES
    ('scan_mode', '"entry_only"'::JSONB),
    ('duplicate_window_entry_only', '600'::JSONB),
    ('duplicate_window_entry_exit', '60'::JSONB),
    ('close_time', '"16:30"'::JSONB);


-- ============================================================
-- 8. AUDIT LOG
-- ============================================================

CREATE TABLE public.audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    actor_type TEXT NOT NULL,
    actor_id TEXT,

    action TEXT NOT NULL,
    target TEXT,

    details JSONB NOT NULL DEFAULT '{}'::JSONB,
    ip INET,

    CONSTRAINT audit_log_actor_type_check
        CHECK (
            actor_type IN (
                'staff',
                'kiosk',
                'system',
                'anonymous'
            )
        ),

    CONSTRAINT audit_log_actor_id_check
        CHECK (
            actor_type NOT IN ('staff', 'kiosk')
            OR (
                actor_id IS NOT NULL
                AND char_length(btrim(actor_id)) > 0
            )
        ),

    CONSTRAINT audit_log_action_check
        CHECK (
            char_length(action) BETWEEN 1 AND 128
            AND action = btrim(action)
        ),

    CONSTRAINT audit_log_details_check
        CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX audit_log_at_idx
    ON public.audit_log (at DESC);

CREATE INDEX audit_log_actor_idx
    ON public.audit_log (actor_type, actor_id, at DESC);

CREATE INDEX audit_log_action_idx
    ON public.audit_log (action, at DESC);


-- ============================================================
-- 9. IMPORT BATCHES
-- ============================================================

CREATE TABLE public.import_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    filename TEXT NOT NULL,

    imported_by UUID NOT NULL
        REFERENCES public.staff (id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    added INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0,
    deactivated INTEGER NOT NULL DEFAULT 0,
    rejected INTEGER NOT NULL DEFAULT 0,

    report JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT import_batches_filename_check
        CHECK (
            char_length(filename) BETWEEN 1 AND 255
            AND filename = btrim(filename)
        ),

    CONSTRAINT import_batches_counts_check
        CHECK (
            added >= 0
            AND updated >= 0
            AND deactivated >= 0
            AND rejected >= 0
        ),

    CONSTRAINT import_batches_report_check
        CHECK (jsonb_typeof(report) = 'object')
);

CREATE INDEX import_batches_at_idx
    ON public.import_batches (at DESC);

CREATE INDEX import_batches_imported_by_idx
    ON public.import_batches (imported_by, at DESC);


-- ============================================================
-- 10. DATABASE DOCUMENTATION
-- ============================================================

COMMENT ON TABLE public.people IS
    'Master identity records for students and faculty.';

COMMENT ON TABLE public.visits IS
    'Historical library attendance records with academic snapshots.';

COMMENT ON TABLE public.staff IS
    'Explicitly authorized staff and administrator accounts.';

COMMENT ON TABLE public.sessions IS
    'Server-side sessions identified by hashed opaque tokens.';

COMMENT ON TABLE public.login_otps IS
    'Current email OTP issuance and verification state.';

COMMENT ON TABLE public.kiosk_devices IS
    'Authorized library kiosk devices with hashed credentials.';

COMMENT ON TABLE public.settings IS
    'Library operating configuration.';

COMMENT ON TABLE public.audit_log IS
    'Application activity history with append-only runtime privileges.';

COMMENT ON TABLE public.import_batches IS
    'Historical results of authorized people-data imports.';

COMMENT ON COLUMN public.visits.person_type IS
    'Person type at the time of attendance.';

COMMENT ON COLUMN public.visits.department IS
    'Department at the time of attendance.';

COMMENT ON COLUMN public.visits.year IS
    'Academic year at the time of attendance.';

COMMENT ON COLUMN public.visits.division IS
    'Division at the time of attendance.';

COMMENT ON COLUMN public.visits.auto_closed IS
    'Visit closed without a recorded exit timestamp.';

COMMENT ON COLUMN public.login_otps.cooldown_until IS
    'Earliest timestamp at which replacement issuance is permitted.';

COMMENT ON COLUMN public.staff.totp_secret_encrypted IS
    'Encrypted TOTP secret; never plaintext.';

COMMENT ON COLUMN public.settings.value IS
    'JSON configuration; duplicate windows use seconds and close_time uses IST.';


-- ============================================================
-- 11. APPLICATION DATABASE PRIVILEGES
-- ============================================================

REVOKE ALL ON TABLE
    public.people,
    public.visits,
    public.staff,
    public.sessions,
    public.login_otps,
    public.kiosk_devices,
    public.settings,
    public.audit_log,
    public.import_batches
FROM PUBLIC, library_app;

REVOKE ALL ON SEQUENCE
    public.visits_id_seq,
    public.audit_log_id_seq
FROM PUBLIC, library_app;


-- People: identity lookup, imports and deactivation.
GRANT SELECT, INSERT ON public.people TO library_app;

GRANT UPDATE (
    person_type,
    full_name,
    department,
    year,
    division,
    designation,
    email,
    is_active,
    updated_at
)
ON public.people TO library_app;


-- Visits: attendance insertion and exit/closure updates.
GRANT SELECT, INSERT ON public.visits TO library_app;

GRANT UPDATE (
    exit_at,
    auto_closed
)
ON public.visits TO library_app;


-- Staff: allowlist management and TOTP enrollment.
GRANT SELECT, INSERT ON public.staff TO library_app;

GRANT UPDATE (
    email,
    role,
    totp_secret_encrypted,
    is_active
)
ON public.staff TO library_app;


-- Sessions: creation, validation, activity and revocation.
GRANT SELECT, INSERT, DELETE
ON public.sessions TO library_app;

GRANT UPDATE (last_seen)
ON public.sessions TO library_app;


-- OTP records: issuance, consumption and expiration cleanup.
GRANT SELECT, INSERT, DELETE
ON public.login_otps TO library_app;

GRANT UPDATE (
    issuance_id,
    staff_id,
    code_hash,
    issued_at,
    expires_at,
    cooldown_until,
    attempts,
    used,
    invalidated_at
)
ON public.login_otps TO library_app;


-- Kiosk devices: registration, credential rotation and revocation.
GRANT SELECT, INSERT ON public.kiosk_devices TO library_app;

GRANT UPDATE (
    name,
    token_hash,
    is_active,
    last_seen
)
ON public.kiosk_devices TO library_app;


-- Settings: read and modify existing configuration.
GRANT SELECT ON public.settings TO library_app;

GRANT UPDATE (value)
ON public.settings TO library_app;


-- Audit records: insert only.
GRANT INSERT ON public.audit_log TO library_app;


-- Import batches: create and inspect completed import records.
GRANT SELECT, INSERT ON public.import_batches TO library_app;


-- Identity sequence access.
GRANT USAGE ON SEQUENCE
    public.visits_id_seq,
    public.audit_log_id_seq
TO library_app;


-- Down Migration

-- Destructive rollback is restricted by the migration runner
-- to explicitly designated disposable databases.

DROP TABLE public.import_batches;
DROP TABLE public.audit_log;
DROP TABLE public.settings;
DROP TABLE public.kiosk_devices;
DROP TABLE public.login_otps;
DROP TABLE public.sessions;
DROP TABLE public.staff;
DROP TABLE public.visits;
DROP TABLE public.people;
