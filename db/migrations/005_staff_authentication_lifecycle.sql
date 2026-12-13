-- Up Migration

-- ============================================================
-- XIE Library Attendance System
-- Migration 005: Staff authentication lifecycle protection
-- ============================================================

CREATE FUNCTION public.revoke_staff_authentication(
    target_staff_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
    DELETE FROM public.sessions
    WHERE staff_id = target_staff_id;

    UPDATE public.login_otps
    SET invalidated_at = GREATEST(
        issued_at,
        clock_timestamp()
    )
    WHERE staff_id = target_staff_id
      AND used = FALSE
      AND invalidated_at IS NULL;

    UPDATE public.totp_challenges
    SET consumed_at = GREATEST(
        created_at,
        clock_timestamp()
    )
    WHERE staff_id = target_staff_id
      AND consumed_at IS NULL;
END;
$function$;

REVOKE ALL
ON FUNCTION public.revoke_staff_authentication(UUID)
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.revoke_staff_authentication(UUID)
TO library_app;


CREATE FUNCTION public.reset_staff_totp_replay_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
    IF OLD.totp_secret_encrypted
       IS DISTINCT FROM NEW.totp_secret_encrypted
    THEN
        NEW.totp_last_used_step := NULL;
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL
ON FUNCTION public.reset_staff_totp_replay_state()
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.reset_staff_totp_replay_state()
TO library_app;

CREATE TRIGGER staff_totp_secret_reset_replay_state
BEFORE UPDATE OF totp_secret_encrypted
ON public.staff
FOR EACH ROW
EXECUTE FUNCTION public.reset_staff_totp_replay_state();


CREATE FUNCTION public.handle_staff_security_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
    IF OLD.role IS DISTINCT FROM NEW.role
       OR OLD.email IS DISTINCT FROM NEW.email
       OR OLD.is_active IS DISTINCT FROM NEW.is_active
       OR OLD.totp_secret_encrypted
          IS DISTINCT FROM NEW.totp_secret_encrypted
    THEN
        PERFORM public.revoke_staff_authentication(NEW.id);
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL
ON FUNCTION public.handle_staff_security_change()
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.handle_staff_security_change()
TO library_app;


CREATE TRIGGER staff_security_change_revoke_authentication
AFTER UPDATE OF
    role,
    email,
    is_active,
    totp_secret_encrypted
ON public.staff
FOR EACH ROW
EXECUTE FUNCTION public.handle_staff_security_change();


CREATE FUNCTION public.handle_person_security_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
    linked_staff_id UUID;
BEGIN
    IF OLD.is_active IS DISTINCT FROM NEW.is_active THEN
        FOR linked_staff_id IN
            SELECT id
            FROM public.staff
            WHERE xie_id = NEW.xie_id
            ORDER BY id
        LOOP
            PERFORM public.revoke_staff_authentication(
                linked_staff_id
            );
        END LOOP;
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL
ON FUNCTION public.handle_person_security_change()
FROM PUBLIC;

GRANT EXECUTE
ON FUNCTION public.handle_person_security_change()
TO library_app;


CREATE TRIGGER person_security_change_revoke_authentication
AFTER UPDATE OF is_active
ON public.people
FOR EACH ROW
EXECUTE FUNCTION public.handle_person_security_change();


COMMENT ON FUNCTION public.revoke_staff_authentication(UUID)
IS 'Transactionally revokes staff sessions and pending authentication.';

COMMENT ON TRIGGER staff_security_change_revoke_authentication
ON public.staff
IS 'Prevents authentication credentials surviving staff security changes.';

COMMENT ON TRIGGER person_security_change_revoke_authentication
ON public.people
IS 'Revokes linked staff authentication after person status changes.';


-- Down Migration

DROP TRIGGER person_security_change_revoke_authentication
ON public.people;

DROP TRIGGER staff_security_change_revoke_authentication
ON public.staff;

DROP FUNCTION public.handle_person_security_change();

DROP TRIGGER staff_totp_secret_reset_replay_state
ON public.staff;

DROP FUNCTION public.reset_staff_totp_replay_state();

DROP FUNCTION public.handle_staff_security_change();

DROP FUNCTION public.revoke_staff_authentication(UUID);
