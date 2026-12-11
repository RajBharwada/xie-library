
-- Up Migration

-- ============================================================
-- XIE Library Attendance System
-- Migration 002: Persistent kiosk scan idempotency
-- ============================================================

CREATE TABLE public.kiosk_scan_requests (
    device_id UUID NOT NULL
        REFERENCES public.kiosk_devices (id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    scan_id UUID NOT NULL,

    request_hash TEXT NOT NULL,

    scanned_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL,

    http_status SMALLINT NOT NULL,
    response JSONB NOT NULL,

    CONSTRAINT kiosk_scan_requests_pkey
        PRIMARY KEY (device_id, scan_id),

    CONSTRAINT kiosk_scan_requests_scan_id_check
        CHECK (
            scan_id::TEXT ~
                '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        ),

    CONSTRAINT kiosk_scan_requests_hash_check
        CHECK (
            request_hash ~ '^[0-9a-f]{64}$'
        ),

    CONSTRAINT kiosk_scan_requests_processing_order_check
        CHECK (
            processed_at >= received_at
        ),

    CONSTRAINT kiosk_scan_requests_status_check
        CHECK (
            http_status BETWEEN 200 AND 299
            OR http_status BETWEEN 400 AND 499
        ),

    CONSTRAINT kiosk_scan_requests_retryable_status_check
        CHECK (
            http_status NOT IN (
                401,
                403,
                408,
                425,
                429
            )
        ),

    CONSTRAINT kiosk_scan_requests_response_check
        CHECK (
            jsonb_typeof(response) = 'object'
        )
);


-- Supports expiration cleanup and processing history.

CREATE INDEX kiosk_scan_requests_processed_at_idx
    ON public.kiosk_scan_requests (processed_at);


-- ============================================================
-- Documentation
-- ============================================================

COMMENT ON TABLE public.kiosk_scan_requests IS
    'Persisted kiosk scan results for idempotent request replay.';

COMMENT ON COLUMN public.kiosk_scan_requests.device_id IS
    'Authenticated kiosk device identity, never trusted from request body.';

COMMENT ON COLUMN public.kiosk_scan_requests.scan_id IS
    'Client-generated UUIDv4 reused for every retry of the same scan.';

COMMENT ON COLUMN public.kiosk_scan_requests.request_hash IS
    'SHA-256 fingerprint of the canonical normalized scan payload.';

COMMENT ON COLUMN public.kiosk_scan_requests.scanned_at IS
    'Original client scan timestamp; validity enforced by the service.';

COMMENT ON COLUMN public.kiosk_scan_requests.received_at IS
    'Server-side request receipt timestamp.';

COMMENT ON COLUMN public.kiosk_scan_requests.processed_at IS
    'Server-side processing completion timestamp.';

COMMENT ON COLUMN public.kiosk_scan_requests.http_status IS
    'Persisted final response status; transient failures are excluded.';

COMMENT ON COLUMN public.kiosk_scan_requests.response IS
    'Persisted response body used for identical request replay.';


-- ============================================================
-- Application permissions
-- ============================================================

REVOKE ALL
ON public.kiosk_scan_requests
FROM PUBLIC, library_app;

GRANT SELECT, INSERT, DELETE
ON public.kiosk_scan_requests
TO library_app;


-- Down Migration

DROP TABLE public.kiosk_scan_requests;
