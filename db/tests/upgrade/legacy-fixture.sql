BEGIN;

CREATE TABLE public.legacy_upgrade_fixture (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

INSERT INTO public.legacy_upgrade_fixture (
    reference,
    description,
    created_at
)
SELECT
    'LEGACY-' || LPAD(i::TEXT, 5, '0'),
    'Synthetic legacy record ' || i,
    TIMESTAMPTZ '2026-01-01 00:00:00+00'
        + i * INTERVAL '1 minute'
FROM generate_series(1, 1000) AS i;

COMMIT;
