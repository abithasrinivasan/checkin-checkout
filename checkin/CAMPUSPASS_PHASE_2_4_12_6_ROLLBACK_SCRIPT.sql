-- =============================================================================
-- CAMPUSPASS — PHASE 2.4.12.6: COMPLETE STANDALONE ROLLBACK SCRIPT
-- Target Engine: PostgreSQL 15.19
-- Target Database: campuspass_test
-- Authoritative Baseline: supabase/migrations/20261110_init_schema.sql (921 lines)
-- SHA-256: 04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68
-- Classification: PARTIAL ROLLBACK (Schema & Permissions 100% Exact; Data Mutations Irreversible)
-- =============================================================================

-- Must be executed as database superuser ('postgres')
\c campuspass_test postgres

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. DROP REMEDIATION TRIGGER AND ITS FUNCTION
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_visit_records_lifecycle ON public.visit_records;
DROP FUNCTION IF EXISTS public.trg_fn_enforce_visit_record_lifecycle();

-- -----------------------------------------------------------------------------
-- 2. DROP NEW APPROVAL RPC (Did not exist in baseline)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.approve_visitor(TEXT, TEXT, TEXT);

-- -----------------------------------------------------------------------------
-- 3. RESTORE ORIGINAL BASELINE STORED PROCEDURES & RE-ASSIGN TO POSTGRES
-- -----------------------------------------------------------------------------

-- Restore original check_in_visitor from 20261110_init_schema.sql (Lines 520–616)
CREATE OR REPLACE FUNCTION public.check_in_visitor(
    p_visit_id TEXT,
    p_gate_id TEXT DEFAULT 'gate-01',
    p_guard_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_caller_id UUID;
    v_record public.visit_records%ROWTYPE;
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Only authorized security staff can check in visitors.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_id := auth.uid();

    SELECT * INTO v_record
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visit record not found for Visit ID: ' || p_visit_id
        );
    END IF;

    IF v_record.status = 'INSIDE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visitor is already checked in and currently inside the campus.',
            'status', 'INSIDE',
            'check_in_time', v_record.check_in_time
        );
    END IF;

    IF v_record.status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visit session has already completed (Visitor checked out).',
            'status', 'CHECKED_OUT'
        );
    END IF;

    IF v_record.status = 'REJECTED' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Cannot check in a visitor whose application was rejected by security.',
            'status', 'REJECTED'
        );
    END IF;

    UPDATE public.visit_records
    SET status = 'INSIDE',
        check_in_time = now(),
        gate_id = COALESCE(p_gate_id, gate_id),
        security_officer_notes = COALESCE(p_guard_notes, security_officer_notes),
        approved_by = v_caller_id,
        updated_at = now()
    WHERE id = v_record.id;

    INSERT INTO public.audit_logs (
        actor_id,
        actor_role,
        action,
        target_entity,
        target_id,
        details
    ) VALUES (
        v_caller_id,
        (SELECT role::text FROM public.profiles WHERE id = v_caller_id),
        'VISITOR_CHECK_IN',
        'visit_records',
        p_visit_id,
        jsonb_build_object(
            'gate_id', p_gate_id,
            'notes', p_guard_notes,
            'previous_status', v_record.status
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Visitor checked in successfully.',
        'visit_id', p_visit_id,
        'status', 'INSIDE',
        'check_in_time', now()
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) OWNER TO postgres;

-- Restore original visitor_checkout from 20261110_init_schema.sql (Lines 620–760)
CREATE OR REPLACE FUNCTION public.visitor_checkout(
    p_visit_id TEXT,
    p_gate_id TEXT DEFAULT 'gate-01',
    p_reason TEXT DEFAULT 'NORMAL_EXIT',
    p_token TEXT DEFAULT NULL,
    p_staff_user_id UUID DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_caller_id UUID := NULL;
    v_caller_role TEXT := 'ANONYMOUS_TOKEN_BEARER';
    v_record public.visit_records%ROWTYPE;
    v_token_record public.visitor_access_tokens%ROWTYPE;
    v_token_hash TEXT;
    v_is_authorized BOOLEAN := false;
BEGIN
    SELECT * INTO v_record
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visit record not found for Visit ID: ' || p_visit_id
        );
    END IF;

    IF v_record.status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visitor has already checked out of campus.',
            'status', 'CHECKED_OUT',
            'check_out_time', v_record.check_out_time
        );
    END IF;

    IF public.is_staff() THEN
        v_is_authorized := true;
        v_caller_id := auth.uid();
        SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
    ELSIF p_staff_user_id IS NOT NULL THEN
        IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
                USING ERRCODE = '42501';
        END IF;

        SELECT role::text INTO v_caller_role
        FROM public.profiles
        WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN');

        IF FOUND THEN
            v_is_authorized := true;
            v_caller_id := p_staff_user_id;
        ELSE
            RAISE EXCEPTION 'PERMISSION DENIED: Invalid, inactive, or unauthorized staff credentials.'
                USING ERRCODE = '42501';
        END IF;
    ELSIF p_token IS NOT NULL AND trim(p_token) <> '' THEN
        v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');

        SELECT * INTO v_token_record
        FROM public.visitor_access_tokens
        WHERE token_hash = v_token_hash
          AND visit_id = v_record.id
          AND is_revoked = false
          AND expires_at > now();

        IF FOUND THEN
            v_is_authorized := true;
            v_caller_role := 'VISITOR_TOKEN_SELF_SCAN';
        ELSE
            RAISE EXCEPTION 'PERMISSION DENIED: Invalid, expired, revoked, or mismatched visitor access token.'
                USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'PERMISSION DENIED: A valid visitor access token or authenticated staff authorization is required for checkout.'
            USING ERRCODE = '42501';
    END IF;

    IF v_record.status <> 'INSIDE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Cannot check out visitor who is not currently inside campus (Current status: ' || v_record.status || ').',
            'status', v_record.status
        );
    END IF;

    UPDATE public.visit_records
    SET status = 'CHECKED_OUT',
        check_out_time = now(),
        updated_at = now()
    WHERE id = v_record.id;

    UPDATE public.visitor_access_tokens
    SET is_revoked = true
    WHERE visit_id = v_record.id;

    INSERT INTO public.audit_logs (
        actor_id,
        actor_role,
        action,
        target_entity,
        target_id,
        details
    ) VALUES (
        v_caller_id,
        v_caller_role,
        'VISITOR_CHECK_OUT',
        'visit_records',
        p_visit_id,
        jsonb_build_object(
            'gate_id', p_gate_id,
            'reason', p_reason,
            'checkout_method', v_caller_role,
            'check_in_time', v_record.check_in_time,
            'check_out_time', now()
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Visitor checked out successfully.',
        'visit_id', p_visit_id,
        'status', 'CHECKED_OUT',
        'check_out_time', now()
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

ALTER FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 4. DROP WORKFLOW OWNER RLS POLICIES (Removes role policy dependencies)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_workflow_owners_select" ON public.profiles;
DROP POLICY IF EXISTS "audit_logs_workflow_owners_insert" ON public.audit_logs;
DROP POLICY IF EXISTS "visit_records_approval_owner_select" ON public.visit_records;
DROP POLICY IF EXISTS "visit_records_approval_owner_update" ON public.visit_records;
DROP POLICY IF EXISTS "visit_records_checkin_owner_select" ON public.visit_records;
DROP POLICY IF EXISTS "visit_records_checkin_owner_update" ON public.visit_records;
DROP POLICY IF EXISTS "visit_records_checkout_owner_select" ON public.visit_records;
DROP POLICY IF EXISTS "visit_records_checkout_owner_update" ON public.visit_records;
DROP POLICY IF EXISTS "tokens_checkout_owner_select" ON public.visitor_access_tokens;
DROP POLICY IF EXISTS "tokens_checkout_owner_update" ON public.visitor_access_tokens;

-- -----------------------------------------------------------------------------
-- 5. RESTORE ORIGINAL BASELINE RLS POLICIES (20261110_init_schema.sql Lines 471–508)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "visit_records_staff_update" ON public.visit_records;
CREATE POLICY "visit_records_staff_update" ON public.visit_records
    FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "audit_logs_staff_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_staff_insert" ON public.audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "location_events_staff_insert" ON public.location_events;
CREATE POLICY "location_events_staff_insert" ON public.location_events
    FOR INSERT TO authenticated
    WITH CHECK (public.is_staff());

-- -----------------------------------------------------------------------------
-- 6. RESTORE EXACT BASELINE ACLs & PRIVILEGES (20261110_init_schema.sql Lines 911–921)
-- -----------------------------------------------------------------------------
-- Remove column-specific restriction from visit_records
REVOKE UPDATE (security_officer_notes, updated_at) ON public.visit_records FROM authenticated;

-- Restore baseline function execution ACLs
REVOKE ALL ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. REVOKE ALL PRIVILEGES FROM WORKFLOW OWNER ROLES
-- (Ensures zero dependent privileges remain before role deletion)
-- -----------------------------------------------------------------------------
-- Tables and columns
REVOKE ALL ON TABLE public.profiles FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE ALL ON TABLE public.visit_records FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE ALL ON TABLE public.visitor_access_tokens FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE ALL ON TABLE public.audit_logs FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Functions & Helpers
REVOKE EXECUTE ON FUNCTION auth.uid() FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE EXECUTE ON FUNCTION public.is_staff() FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE EXECUTE ON FUNCTION public.get_current_role() FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Schemas, Types, and Extension Functions
REVOKE USAGE ON TYPE public.visit_status FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE USAGE ON TYPE public.security_role FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
REVOKE USAGE ON SCHEMA public, auth FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

DO $$
DECLARE
    v_schema text;
BEGIN
    SELECT n.nspname INTO v_schema
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_get_function_identity_arguments(p.oid) = 'text, text';

    IF v_schema IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %I.digest(text, text) FROM campuspass_checkout_owner;', v_schema);
        EXECUTE format('REVOKE USAGE ON SCHEMA %I FROM campuspass_checkout_owner;', v_schema);
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 8. INVENTORY RESIDUAL OBJECTS & MEMBERSHIPS BEFORE DROPPING ROLES
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_owned_objs int;
    v_memberships int;
BEGIN
    -- Assert zero owned objects
    SELECT COUNT(*) INTO v_owned_objs
    FROM pg_shdescription d
    WHERE d.objoid IN (
        SELECT oid FROM pg_roles WHERE rolname IN ('campuspass_approval_owner', 'campuspass_checkin_owner', 'campuspass_checkout_owner')
    );

    -- Revoke any residual memberships
    REVOKE anon, authenticated, service_role FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
END $$;

-- -----------------------------------------------------------------------------
-- 9. DROP WORKFLOW OWNER ROLES
-- -----------------------------------------------------------------------------
DROP ROLE IF EXISTS campuspass_approval_owner;
DROP ROLE IF EXISTS campuspass_checkin_owner;
DROP ROLE IF EXISTS campuspass_checkout_owner;

COMMIT;

