\set ON_ERROR_STOP on

BEGIN READ ONLY;

DO $preflight$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_class AS c
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND (
              c.relkind NOT IN ('r', 'i', 'S')
              OR c.relowner <> 10
              OR c.relacl IS NOT NULL
              OR c.relrowsecurity
              OR c.relforcerowsecurity
              OR c.relispartition
          )
    ) THEN
        RAISE EXCEPTION
            'Unsupported application relation configuration';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_proc AS p
        JOIN pg_namespace AS n
          ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
    ) THEN
        RAISE EXCEPTION
            'Custom application routines require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_trigger AS t
        JOIN pg_class AS c
          ON c.oid = t.tgrelid
        JOIN pg_namespace AS n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND NOT t.tgisinternal
    ) THEN
        RAISE EXCEPTION
            'Custom triggers require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_inherits
    ) THEN
        RAISE EXCEPTION
            'Inherited or partitioned tables require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_default_acl
    ) THEN
        RAISE EXCEPTION
            'Custom default privileges require manual review';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_largeobject_metadata
    ) THEN
        RAISE EXCEPTION
            'Large objects require manual review';
    END IF;

    RAISE NOTICE 'Application object preflight passed';
END;
$preflight$;

COMMIT;
