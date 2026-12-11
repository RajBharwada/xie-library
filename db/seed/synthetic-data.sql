
\set ON_ERROR_STOP on

BEGIN;

SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout = '120s';
SET LOCAL lock_timeout = '10s';

-- Prevent concurrent modifications during fixture generation.
LOCK TABLE public.people, public.visits
IN SHARE ROW EXCLUSIVE MODE;

-- Refuse unexpected database identities or populated databases.
DO $guard$
BEGIN
    IF current_database() <> 'xie_library'
       OR current_user <> 'library_migrate'
       OR session_user <> 'library_migrate'
    THEN
        RAISE EXCEPTION 'Unexpected seed database identity';
    END IF;

    IF EXISTS (SELECT 1 FROM public.people)
       OR EXISTS (SELECT 1 FROM public.visits)
       OR EXISTS (SELECT 1 FROM public.staff)
       OR EXISTS (SELECT 1 FROM public.sessions)
       OR EXISTS (SELECT 1 FROM public.login_otps)
       OR EXISTS (SELECT 1 FROM public.kiosk_devices)
       OR EXISTS (SELECT 1 FROM public.kiosk_scan_requests)
       OR EXISTS (SELECT 1 FROM public.totp_challenges)
       OR EXISTS (SELECT 1 FROM public.auth_rate_limit_events)
       OR EXISTS (SELECT 1 FROM public.audit_log)
       OR EXISTS (SELECT 1 FROM public.import_batches)
    THEN
        RAISE EXCEPTION
            'Seed operation requires an empty application database';
    END IF;
END;
$guard$;

-- Generate 180 students and 20 faculty.
INSERT INTO public.people (
    xie_id,
    person_type,
    full_name,
    department,
    year,
    division,
    designation,
    email,
    is_active,
    created_at,
    updated_at
)
SELECT
    'SYNTH-' || lpad(n::text, 4, '0'),

    CASE
        WHEN n <= 180 THEN 'student'
        ELSE 'faculty'
    END,

    CASE
        WHEN n <= 180 THEN 'Synthetic Student '
        ELSE 'Synthetic Faculty '
    END || lpad(n::text, 4, '0'),

    (ARRAY[
        'Computer Engineering',
        'Information Technology',
        'Electronics and Telecommunication',
        'Computer Science and Engineering',
        'Applied Sciences'
    ])[1 + ((n - 1) % 5)],

    CASE
        WHEN n <= 180
        THEN (1 + ((n - 1) % 4))::smallint
        ELSE NULL
    END,

    CASE
        WHEN n > 180 THEN NULL
        WHEN ((n - 1) / 4) % 2 = 0 THEN 'A'
        ELSE 'B'
    END,

    CASE
        WHEN n <= 180 THEN NULL
        WHEN n % 3 = 0 THEN 'Professor'
        WHEN n % 3 = 1 THEN 'Assistant Professor'
        ELSE 'Associate Professor'
    END,

    NULL,

    n % 20 <> 0,

    CURRENT_TIMESTAMP - INTERVAL '366 days',
    CURRENT_TIMESTAMP

FROM generate_series(1, 200) AS g(n);

-- Generate 500 visits for each person.
-- Two non-overlapping visits on each of 250 historical days.
WITH generated AS (
    SELECT
        p.*,
        g.visit_number,

        substring(p.xie_id FROM 7)::integer AS person_number,

        (
            (
                (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date
                - 1
                - (
                    ((g.visit_number - 1) / 2) * 364 / 249
                )
            )::timestamp

            + CASE
                WHEN g.visit_number % 2 = 1
                    THEN INTERVAL '9 hours'
                ELSE INTERVAL '13 hours'
              END

            + (
                (
                    substring(p.xie_id FROM 7)::integer * 17
                    + g.visit_number * 13
                ) % 45
              ) * INTERVAL '1 minute'

        ) AT TIME ZONE 'Asia/Kolkata' AS generated_entry_at

    FROM public.people AS p

    CROSS JOIN generate_series(1, 500)
        AS g(visit_number)
),
classified AS (
    SELECT
        generated.*,

        CASE
            WHEN visit_number % 2 = 1
                THEN 'entry_only'
            ELSE 'entry_exit'
        END AS generated_mode,

        visit_number % 20 = 0 AS generated_auto_closed,

        (
            15 + (
                person_number * 11
                + visit_number * 7
            ) % 151
        ) * INTERVAL '1 minute' AS generated_duration

    FROM generated
)
INSERT INTO public.visits (
    xie_id,
    entry_at,
    exit_at,
    mode,
    source,
    auto_closed,
    person_type,
    department,
    year,
    division
)
SELECT
    xie_id,

    generated_entry_at,

    CASE
        WHEN generated_mode = 'entry_only'
            THEN NULL

        WHEN generated_auto_closed
            THEN NULL

        ELSE generated_entry_at + generated_duration
    END,

    generated_mode,

    CASE
        WHEN (visit_number + person_number) % 10 = 0
            THEN 'manual'
        ELSE 'scan'
    END,

    generated_auto_closed,

    person_type,

    CASE
        WHEN person_type = 'student'
             AND visit_number > 250
             AND person_number % 10 = 0
            THEN 'Synthetic Previous Department'
        ELSE department
    END,

    CASE
        WHEN person_type = 'student'
             AND visit_number > 250
            THEN greatest(1, year - 1)::smallint
        ELSE year
    END,

    division

FROM classified;

-- Verify exact dataset counts before committing.
DO $verify$
BEGIN
    IF (SELECT count(*) FROM public.people) <> 200 THEN
        RAISE EXCEPTION 'Unexpected person count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.people
        WHERE person_type = 'student'
    ) <> 180 THEN
        RAISE EXCEPTION 'Unexpected student count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.people
        WHERE person_type = 'faculty'
    ) <> 20 THEN
        RAISE EXCEPTION 'Unexpected faculty count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.people
        WHERE NOT is_active
    ) <> 10 THEN
        RAISE EXCEPTION 'Unexpected inactive-person count';
    END IF;

    IF (SELECT count(*) FROM public.visits) <> 100000 THEN
        RAISE EXCEPTION 'Unexpected visit count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.visits
        WHERE mode = 'entry_only'
    ) <> 50000 THEN
        RAISE EXCEPTION 'Unexpected entry-only count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.visits
        WHERE mode = 'entry_exit'
          AND exit_at IS NOT NULL
          AND NOT auto_closed
    ) <> 45000 THEN
        RAISE EXCEPTION 'Unexpected completed-visit count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.visits
        WHERE auto_closed
          AND exit_at IS NULL
    ) <> 5000 THEN
        RAISE EXCEPTION 'Unexpected automatic-closure count';
    END IF;

    IF (
        SELECT count(*)
        FROM public.visits
        WHERE source = 'manual'
    ) <> 10000 THEN
        RAISE EXCEPTION 'Unexpected manual-visit count';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.visits
        WHERE entry_at >= CURRENT_TIMESTAMP
           OR exit_at >= CURRENT_TIMESTAMP
    ) THEN
        RAISE EXCEPTION 'Unexpected future attendance';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.visits
        WHERE mode = 'entry_exit'
          AND exit_at IS NULL
          AND NOT auto_closed
    ) THEN
        RAISE EXCEPTION 'Unexpected open historical visit';
    END IF;

    IF EXISTS (
        SELECT xie_id
        FROM public.visits
        GROUP BY xie_id
        HAVING count(*) <> 500
    ) THEN
        RAISE EXCEPTION 'Unexpected per-person visit count';
    END IF;

    RAISE NOTICE 'All synthetic dataset assertions passed';
END;
$verify$;

COMMIT;

\echo SYNTHETIC DATASET: CREATED
