-- =============================================================================
-- CAMPUSPASS — PHASE 2.4.12.6: CORRECTED REMEDIATION SQL
-- Target Engine: PostgreSQL 15.19 (Hardened Local Container / Supabase Cloud)
-- Authoritative Baseline: supabase/migrations/20261110_init_schema.sql (921 lines)
-- SHA-256: 04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68
-- =============================================================================

-- Execution Pre-requisite:
-- This script MUST be executed as the PostgreSQL database superuser ('postgres')
-- or equivalent administrative cloud role possessing CREATEROLE and ownership
-- reassignment privileges.

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. DYNAMICALLY RESOLVE PGCRYPTO DIGEST FUNCTION SCHEMA
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_digest_schema text;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_get_function_identity_arguments(p.oid) = 'text, text';

    IF v_digest_schema IS NULL THEN
        RAISE EXCEPTION 'CRITICAL: pgcrypto digest(text, text) function not found in database.';
    END IF;

    PERFORM set_config('campuspass.discovered_digest_schema', v_digest_schema, false);
END $$;

-- -----------------------------------------------------------------------------
-- 2. CREATE, INVENTORY & HARDEN NOLOGIN WORKFLOW OWNER ROLES
-- -----------------------------------------------------------------------------
-- Create if missing with all security restrictions explicitly enforced
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_approval_owner') THEN
        CREATE ROLE campuspass_approval_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_checkin_owner') THEN
        CREATE ROLE campuspass_checkin_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_checkout_owner') THEN
        CREATE ROLE campuspass_checkout_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
END $$;

-- Explicitly enforce/harden attributes on already-existing workflow roles
ALTER ROLE campuspass_approval_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
ALTER ROLE campuspass_checkin_owner  WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
ALTER ROLE campuspass_checkout_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;

-- Inventory & Sanitize: Ensure bidirectional zero role membership
-- Prevents workflow roles from inheriting client roles:
DO $$
DECLARE
    v_leak_count int;
BEGIN
    EXECUTE 'REVOKE anon, authenticated, service_role FROM campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner';
    EXECUTE 'REVOKE campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner FROM anon, authenticated, service_role, PUBLIC';

    -- Explicit verification: Assert zero illicit memberships in pg_auth_members
    SELECT COUNT(*) INTO v_leak_count
    FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE (r.rolname IN ('campuspass_approval_owner', 'campuspass_checkin_owner', 'campuspass_checkout_owner')
           AND u.rolname IN ('anon', 'authenticated', 'service_role', 'public'))
       OR (u.rolname IN ('campuspass_approval_owner', 'campuspass_checkin_owner', 'campuspass_checkout_owner')
           AND r.rolname IN ('anon', 'authenticated', 'service_role'));

    IF v_leak_count > 0 THEN
        RAISE EXCEPTION 'SECURITY AUDIT FAILED: % illicit role membership grant(s) detected in pg_auth_members.', v_leak_count;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. SCHEMA HARDENING & PREREQUISITE PRIVILEGES
-- (Must occur BEFORE ALTER FUNCTION ... OWNER TO)
-- -----------------------------------------------------------------------------
-- Prevent object-shadowing and Trojan object creation in public schema
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

-- Schema USAGE
GRANT USAGE ON SCHEMA public TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT USAGE ON SCHEMA auth TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Enums actually referenced by procedure signatures and local variables
GRANT USAGE ON TYPE public.visit_status TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT USAGE ON TYPE public.security_role TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Authentication & Authorization Helper Functions
GRANT EXECUTE ON FUNCTION auth.uid() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT EXECUTE ON FUNCTION public.is_staff() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT EXECUTE ON FUNCTION public.get_current_role() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Dynamic pgcrypto Schema and Function Grant for Checkout Owner
DO $$
DECLARE
    v_schema text := current_setting('campuspass.discovered_digest_schema');
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO campuspass_checkout_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.digest(text, text) TO campuspass_checkout_owner;', v_schema);
END $$;

-- -----------------------------------------------------------------------------
-- 4. GRANT COLUMN-LEVEL PRIVILEGES (LEAST PRIVILEGE)
-- -----------------------------------------------------------------------------

-- 4.1 Profiles Table (Role verification)
GRANT SELECT (id, role, is_active) ON public.profiles TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;

-- 4.2 Audit Logs Table (Append-only audit recording)
GRANT INSERT (actor_id, actor_role, action, target_entity, target_id, details) ON public.audit_logs TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;

-- 4.3 Visit Records Table
-- Approval Owner:
GRANT SELECT (id, visit_id, status, security_officer_notes, approved_by) ON public.visit_records TO campuspass_approval_owner;
GRANT UPDATE (status, approved_by, security_officer_notes, updated_at) ON public.visit_records TO campuspass_approval_owner;

-- Check-in Owner (approved_by UPDATE is strictly excluded!):
GRANT SELECT (id, visit_id, status, check_in_time, gate_id, security_officer_notes, approved_by) ON public.visit_records TO campuspass_checkin_owner;
GRANT UPDATE (status, check_in_time, gate_id, security_officer_notes, updated_at) ON public.visit_records TO campuspass_checkin_owner;

-- Checkout Owner:
GRANT SELECT (id, visit_id, visitor_id, status, check_in_time, check_out_time) ON public.visit_records TO campuspass_checkout_owner;
GRANT UPDATE (status, check_out_time, updated_at) ON public.visit_records TO campuspass_checkout_owner;

-- 4.4 Visitor Access Tokens Table
GRANT SELECT (id, token_hash, visit_id, visitor_id, expires_at, is_revoked) ON public.visitor_access_tokens TO campuspass_checkout_owner;
GRANT UPDATE (is_revoked) ON public.visitor_access_tokens TO campuspass_checkout_owner;

-- 4.5 Visitors Table (Identity & Phone Verification for Checkout Owner)
GRANT SELECT (id, phone, full_name) ON public.visitors TO campuspass_checkout_owner;

-- -----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) POLICIES FOR WORKFLOW OWNERS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_workflow_owners_select" ON public.profiles;
CREATE POLICY "profiles_workflow_owners_select" ON public.profiles
    FOR SELECT TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner
    USING (true);

DROP POLICY IF EXISTS "audit_logs_workflow_owners_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_workflow_owners_insert" ON public.audit_logs
    FOR INSERT TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner
    WITH CHECK (true);

DROP POLICY IF EXISTS "visit_records_approval_owner_select" ON public.visit_records;
CREATE POLICY "visit_records_approval_owner_select" ON public.visit_records
    FOR SELECT TO campuspass_approval_owner USING (true);

DROP POLICY IF EXISTS "visit_records_approval_owner_update" ON public.visit_records;
CREATE POLICY "visit_records_approval_owner_update" ON public.visit_records
    FOR UPDATE TO campuspass_approval_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "visit_records_checkin_owner_select" ON public.visit_records;
CREATE POLICY "visit_records_checkin_owner_select" ON public.visit_records
    FOR SELECT TO campuspass_checkin_owner USING (true);

DROP POLICY IF EXISTS "visit_records_checkin_owner_update" ON public.visit_records;
CREATE POLICY "visit_records_checkin_owner_update" ON public.visit_records
    FOR UPDATE TO campuspass_checkin_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "visit_records_checkout_owner_select" ON public.visit_records;
CREATE POLICY "visit_records_checkout_owner_select" ON public.visit_records
    FOR SELECT TO campuspass_checkout_owner USING (true);

DROP POLICY IF EXISTS "visit_records_checkout_owner_update" ON public.visit_records;
CREATE POLICY "visit_records_checkout_owner_update" ON public.visit_records
    FOR UPDATE TO campuspass_checkout_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "tokens_checkout_owner_select" ON public.visitor_access_tokens;
CREATE POLICY "tokens_checkout_owner_select" ON public.visitor_access_tokens
    FOR SELECT TO campuspass_checkout_owner USING (true);

DROP POLICY IF EXISTS "tokens_checkout_owner_update" ON public.visitor_access_tokens;
CREATE POLICY "tokens_checkout_owner_update" ON public.visitor_access_tokens
    FOR UPDATE TO campuspass_checkout_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "visitors_checkout_owner_select" ON public.visitors;
CREATE POLICY "visitors_checkout_owner_select" ON public.visitors
    FOR SELECT TO campuspass_checkout_owner USING (true);

-- -----------------------------------------------------------------------------
-- 6. CLIENT PRIVILEGE REVOCATIONS (ELIMINATING DIRECT INJECTION)
-- -----------------------------------------------------------------------------
-- Revoke direct audit and GPS inserts from authenticated and anon
REVOKE INSERT ON public.audit_logs FROM authenticated, anon;
DROP POLICY IF EXISTS "audit_logs_staff_insert" ON public.audit_logs;

REVOKE INSERT ON public.location_events FROM authenticated, anon;
DROP POLICY IF EXISTS "location_events_staff_insert" ON public.location_events;

-- Restrict authenticated UPDATE on visit_records strictly to security notes
REVOKE UPDATE ON public.visit_records FROM authenticated, anon;
GRANT UPDATE (security_officer_notes, updated_at) ON public.visit_records TO authenticated;

DROP POLICY IF EXISTS "visit_records_staff_update" ON public.visit_records;
CREATE POLICY "visit_records_staff_update" ON public.visit_records
    FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

-- -----------------------------------------------------------------------------
-- 7. SECURITY INVOKER COMPREHENSIVE LIFECYCLE & FIELD-LOCK TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_enforce_visit_record_lifecycle()
RETURNS TRIGGER AS $$
BEGIN
    -- Diagnostic probe handling:
    -- When the test probe is explicitly enabled, execute without swallowing errors.
    -- When disabled (normal production operation), this block is skipped with zero overhead.
    IF current_setting('campuspass.test_probe_active', true) = 'on' THEN
        EXECUTE 'INSERT INTO public._test_trigger_identity_log (operation, status_transition, observed_current_user, observed_session_user) VALUES ($1, $2, $3, $4)'
        USING TG_OP, OLD.status || ' -> ' || NEW.status, current_user, session_user;
    END IF;

    -- 1. Protect immutable identifying fields
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.visit_id IS DISTINCT FROM OLD.visit_id OR
       NEW.visitor_id IS DISTINCT FROM OLD.visitor_id OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'SECURITY VIOLATION: Cannot modify immutable visit identity fields.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Non-lifecycle updates (Status is NOT changing)
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        IF NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: approved_by can only be set during approval transition.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.check_in_time IS DISTINCT FROM OLD.check_in_time THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: check_in_time can only be set during check-in transition.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.check_out_time IS DISTINCT FROM OLD.check_out_time THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: check_out_time can only be set during checkout transition.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- 3. Transition: PENDING -> APPROVED
    IF OLD.status = 'PENDING' AND NEW.status = 'APPROVED' THEN
        IF current_user <> 'campuspass_approval_owner' THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Transition to APPROVED must occur through approve_visitor() RPC.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.approved_by IS NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Approved visit records must specify approved_by.'
                USING ERRCODE = '23502';
        END IF;
        IF NEW.check_in_time IS NOT NULL OR NEW.check_out_time IS NOT NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Check-in and check-out timestamps must be NULL upon approval.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- 4. Transition: PENDING -> REJECTED
    IF OLD.status = 'PENDING' AND NEW.status = 'REJECTED' THEN
        IF current_user <> 'campuspass_approval_owner' THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Transition to REJECTED must occur through approve_visitor() RPC.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.approved_by IS NOT NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Rejected visit records must not set approved_by.'
                USING ERRCODE = '23514';
        END IF;
        IF NEW.check_in_time IS NOT NULL OR NEW.check_out_time IS NOT NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Check-in and check-out timestamps must be NULL upon rejection.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- 5. Transition: APPROVED -> INSIDE
    IF OLD.status = 'APPROVED' AND NEW.status = 'INSIDE' THEN
        IF current_user <> 'campuspass_checkin_owner' THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Transition to INSIDE must occur through check_in_visitor() RPC.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.check_in_time IS NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Checked-in visit records must record check_in_time.'
                USING ERRCODE = '23502';
        END IF;
        IF NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: check_in_visitor cannot alter approved_by.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.check_out_time IS NOT NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: check_out_time must be NULL during check-in.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- 6. Transition: INSIDE -> CHECKED_OUT
    IF OLD.status = 'INSIDE' AND NEW.status = 'CHECKED_OUT' THEN
        IF current_user <> 'campuspass_checkout_owner' THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Transition to CHECKED_OUT must occur through visitor_checkout() RPC.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.check_out_time IS NULL THEN
            RAISE EXCEPTION 'DATA INTEGRITY VIOLATION: Checked-out visit records must record check_out_time.'
                USING ERRCODE = '23502';
        END IF;
        IF NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.check_in_time IS DISTINCT FROM OLD.check_in_time THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: visitor_checkout cannot alter approved_by or check_in_time.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- 7. Reject all other invalid status transitions
    RAISE EXCEPTION 'SECURITY VIOLATION: Invalid lifecycle transition from % to %.', OLD.status, NEW.status
        USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp;

DROP TRIGGER IF EXISTS trg_visit_records_lifecycle ON public.visit_records;
CREATE TRIGGER trg_visit_records_lifecycle
    BEFORE UPDATE ON public.visit_records
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_enforce_visit_record_lifecycle();

-- -----------------------------------------------------------------------------
-- 8. REWRITTEN WORKFLOW PROCEDURES
-- -----------------------------------------------------------------------------

-- 8.1 approve_visitor() RPC
CREATE OR REPLACE FUNCTION public.approve_visitor(
    p_visit_id TEXT,
    p_decision TEXT,
    p_officer_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role TEXT;
    v_clean_decision TEXT;
    v_record_id UUID;
    v_current_status public.visit_status;
    v_existing_notes TEXT;
    v_existing_approved_by UUID;
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Only authorized security staff can approve or reject visits.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_id := auth.uid();
    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;

    v_clean_decision := upper(btrim(COALESCE(p_decision, '')));
    IF v_clean_decision NOT IN ('APPROVED', 'REJECTED') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid decision value. Must be APPROVED or REJECTED.');
    END IF;

    SELECT id, status, security_officer_notes, approved_by
    INTO v_record_id, v_current_status, v_existing_notes, v_existing_approved_by
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record not found for Visit ID: ' || p_visit_id);
    END IF;

    IF v_current_status <> 'PENDING' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Only PENDING visits can be approved or rejected. Current status: ' || v_current_status::text, 'status', v_current_status);
    END IF;

    IF v_clean_decision = 'APPROVED' THEN
        UPDATE public.visit_records
        SET status = 'APPROVED',
            approved_by = v_caller_id,
            security_officer_notes = COALESCE(p_officer_notes, v_existing_notes),
            updated_at = pg_catalog.now()
        WHERE id = v_record_id;
    ELSE
        UPDATE public.visit_records
        SET status = 'REJECTED',
            approved_by = NULL,
            security_officer_notes = COALESCE(p_officer_notes, v_existing_notes),
            updated_at = pg_catalog.now()
        WHERE id = v_record_id;
    END IF;

    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, target_entity, target_id, details
    ) VALUES (
        v_caller_id,
        COALESCE(v_caller_role, 'SECURITY'),
        CASE WHEN v_clean_decision = 'APPROVED' THEN 'VISITOR_APPROVED' ELSE 'VISITOR_REJECTED' END,
        'visit_records',
        p_visit_id,
        jsonb_build_object('decision', v_clean_decision, 'notes', p_officer_notes, 'previous_status', 'PENDING')
    );

    RETURN jsonb_build_object('success', true, 'message', 'Visit ' || pg_catalog.lower(v_clean_decision) || ' successfully.', 'visit_id', p_visit_id, 'status', v_clean_decision);
END;
$$;

-- 8.2 check_in_visitor() RPC (Attribution Decoupled)
CREATE OR REPLACE FUNCTION public.check_in_visitor(
    p_visit_id TEXT,
    p_gate_id TEXT DEFAULT 'gate-01',
    p_guard_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role TEXT;
    v_record_id UUID;
    v_current_status public.visit_status;
    v_check_in_time TIMESTAMPTZ;
    v_gate_id TEXT;
    v_existing_notes TEXT;
    v_approved_by UUID;
BEGIN
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Only authorized security staff can check in visitors.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_id := auth.uid();
    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;

    SELECT id, status, check_in_time, gate_id, security_officer_notes, approved_by
    INTO v_record_id, v_current_status, v_check_in_time, v_gate_id, v_existing_notes, v_approved_by
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record not found for Visit ID: ' || p_visit_id);
    END IF;

    IF v_current_status = 'PENDING' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Cannot check in a visitor whose application is still PENDING approval.', 'status', 'PENDING');
    END IF;

    IF v_current_status = 'INSIDE' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visitor is already checked in and currently inside the campus.', 'status', 'INSIDE', 'check_in_time', v_check_in_time);
    END IF;

    IF v_current_status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit session has already completed (Visitor checked out).', 'status', 'CHECKED_OUT');
    END IF;

    IF v_current_status = 'REJECTED' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Cannot check in a visitor whose application was rejected by security.', 'status', 'REJECTED');
    END IF;

    IF v_current_status <> 'APPROVED' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Unexpected visit status: ' || v_current_status::text, 'status', v_current_status);
    END IF;

    -- NOTE: approved_by is NEVER altered during check-in!
    UPDATE public.visit_records
    SET status = 'INSIDE',
        check_in_time = pg_catalog.now(),
        gate_id = COALESCE(p_gate_id, v_gate_id),
        security_officer_notes = COALESCE(p_guard_notes, v_existing_notes),
        updated_at = pg_catalog.now()
    WHERE id = v_record_id;

    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, target_entity, target_id, details
    ) VALUES (
        v_caller_id,
        COALESCE(v_caller_role, 'SECURITY'),
        'VISITOR_CHECK_IN',
        'visit_records',
        p_visit_id,
        jsonb_build_object('gate_id', p_gate_id, 'notes', p_guard_notes, 'previous_status', 'APPROVED', 'approved_by', v_approved_by)
    );

    RETURN jsonb_build_object('success', true, 'message', 'Visitor checked in successfully.', 'visit_id', p_visit_id, 'status', 'INSIDE', 'check_in_time', pg_catalog.now());
END;
$$;

-- 8.3 visitor_checkout() RPC (Normalized Zero-Info-Disclosure & Parent-First Lock Ordering)
DROP FUNCTION IF EXISTS public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.visitor_checkout(
    p_visit_id TEXT,
    p_gate_id TEXT DEFAULT 'gate-01',
    p_reason TEXT DEFAULT 'NORMAL_EXIT',
    p_token TEXT DEFAULT NULL,
    p_staff_user_id UUID DEFAULT NULL,
    p_grant_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caller_id UUID := NULL;
    v_caller_role TEXT := 'ANONYMOUS_TOKEN_BEARER';
    v_audit_details JSONB := '{}'::jsonb;
    v_token_hash TEXT;
    v_token_id UUID;
    v_token_is_revoked BOOLEAN;
    v_token_expires_at TIMESTAMPTZ;
    v_record_id UUID;
    v_visitor_id UUID;
    v_current_status public.visit_status;
    v_check_in_time TIMESTAMPTZ;
    v_check_out_time TIMESTAMPTZ;
    v_is_service_role BOOLEAN := false;
    v_grant_phone TEXT;
    v_grant_purpose TEXT;
    v_grant_expires TIMESTAMPTZ;
    v_grant_consumed BOOLEAN;
    v_visitor_phone TEXT;
    v_digest_schema TEXT;
BEGIN
    v_is_service_role := (COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role');

    -- =========================================================================
    -- STEP 1: INITIAL CREDENTIAL PRESENCE VALIDATION
    -- Normalized response: Unauthorized callers learn nothing about visit existence.
    -- =========================================================================
    IF NOT (public.is_staff() OR p_staff_user_id IS NOT NULL OR (p_token IS NOT NULL AND btrim(p_token) <> '') OR p_grant_id IS NOT NULL) THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Authentication required or invalid credentials.'
        );
    END IF;

    -- =========================================================================
    -- STEP 2: PARENT-FIRST ROW LOCK (visit_records)
    -- All checkout operations for the same visit serialize on this lock FIRST.
    -- Enforces Level 1 (Parent visit) before Level 2 (Grants) or Level 4 (Tokens).
    -- =========================================================================
    SELECT id, visitor_id, status, check_in_time, check_out_time
    INTO v_record_id, v_visitor_id, v_current_status, v_check_in_time, v_check_out_time
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        -- Normalized generic error: does not disclose whether visit exists
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Authentication required or invalid credentials.'
        );
    END IF;

    -- =========================================================================
    -- STEP 3: REVALIDATE TOKEN / STAFF / OTP GRANT CREDENTIALS UNDER PARENT LOCK
    -- Locks the specific presented grant/token row SECOND (parent-then-child order)
    -- =========================================================================
    IF public.is_staff() THEN
        v_caller_id := auth.uid();
        SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;

    ELSIF p_staff_user_id IS NOT NULL THEN
        IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) AND NOT v_is_service_role THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
                USING ERRCODE = '42501';
        END IF;

        SELECT role::text INTO v_caller_role
        FROM public.profiles
        WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN');

        IF FOUND THEN
            v_caller_id := p_staff_user_id;
            IF v_is_service_role THEN
                v_caller_role := 'SERVICE_ROLE_DELEGATED_STAFF';
                v_audit_details := jsonb_build_object('delegated_by', 'service_role', 'delegated_staff_user_id', p_staff_user_id);
            END IF;
        ELSE
            RAISE EXCEPTION 'PERMISSION DENIED: Invalid, inactive, or unauthorized staff credentials.'
                USING ERRCODE = '42501';
        END IF;

    ELSIF p_grant_id IS NOT NULL THEN
        -- Level 2 Child Row Lock: Atomic OTP Authorization Grant Verification
        SELECT phone, purpose, expires_at, is_consumed
        INTO v_grant_phone, v_grant_purpose, v_grant_expires, v_grant_consumed
        FROM public.visitor_authorization_grants
        WHERE grant_id = p_grant_id
        FOR UPDATE;

        IF NOT FOUND OR v_grant_consumed OR pg_catalog.now() > v_grant_expires OR v_grant_purpose <> 'CHECKOUT_EXIT' THEN
            RETURN jsonb_build_object(
                'success', false,
                'message', 'Authentication required or invalid credentials.'
            );
        END IF;

        -- Verify grant phone matches visitor phone
        SELECT phone INTO v_visitor_phone FROM public.visitors WHERE id = v_visitor_id;
        IF v_visitor_phone IS DISTINCT FROM v_grant_phone THEN
            RETURN jsonb_build_object(
                'success', false,
                'message', 'Authentication required or invalid credentials.'
            );
        END IF;

        v_caller_role := 'VISITOR_OTP_GRANT';
        v_audit_details := jsonb_build_object('authorization_grant_id', p_grant_id);

    ELSIF p_token IS NOT NULL AND btrim(p_token) <> '' THEN
        SELECT n.nspname INTO v_digest_schema
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE p.proname = 'digest'
          AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

        EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
        INTO v_token_hash USING btrim(p_token);

        -- Level 4 Child Row Lock: Re-validate and lock presented token row under parent lock:
        SELECT id, is_revoked, expires_at
        INTO v_token_id, v_token_is_revoked, v_token_expires_at
        FROM public.visitor_access_tokens
        WHERE token_hash = v_token_hash
          AND visit_id = v_record_id
          AND visitor_id = v_visitor_id
        FOR UPDATE;

        -- Normalized response: token missing, revoked, expired, or bound to wrong visit/visitor
        IF NOT FOUND OR v_token_is_revoked OR v_token_expires_at <= pg_catalog.now() THEN
            RETURN jsonb_build_object(
                'success', false,
                'message', 'Authentication required or invalid credentials.'
            );
        END IF;

        v_caller_role := 'VISITOR_TOKEN_SELF_SCAN';
    END IF;

    -- =========================================================================
    -- STEP 4: STATE VALIDATION & DUPLICATE PREVENTION
    -- (If validation fails, grant is NEVER consumed!)
    -- =========================================================================
    IF v_current_status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visitor has already checked out of campus.',
            'status', 'CHECKED_OUT',
            'check_out_time', v_check_out_time
        );
    END IF;

    IF v_current_status <> 'INSIDE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Cannot check out visitor who is not currently inside campus.',
            'status', v_current_status
        );
    END IF;

    -- =========================================================================
    -- STEP 5: ATOMIC STATUS UPDATE, BATCH TOKEN REVOCATION & GRANT CONSUMPTION
    -- visit_records lock is held; revoking all tokens for this visit cannot deadlock.
    -- =========================================================================
    UPDATE public.visit_records
    SET status = 'CHECKED_OUT',
        check_out_time = pg_catalog.now(),
        updated_at = pg_catalog.now()
    WHERE id = v_record_id;

    UPDATE public.visitor_access_tokens
    SET is_revoked = true
    WHERE visit_id = v_record_id;

    -- Atomic grant consumption strictly upon successful checkout execution
    IF p_grant_id IS NOT NULL THEN
        UPDATE public.visitor_authorization_grants
        SET is_consumed = true, consumed_at = pg_catalog.now()
        WHERE grant_id = p_grant_id;
    END IF;

    -- =========================================================================
    -- STEP 6: TAMPER-PROOF AUDIT LOGGING
    -- =========================================================================
    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, target_entity, target_id, details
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
            'check_in_time', v_check_in_time,
            'check_out_time', pg_catalog.now()
        ) || v_audit_details
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Visitor checked out successfully.',
        'visit_id', p_visit_id,
        'status', 'CHECKED_OUT',
        'check_out_time', pg_catalog.now()
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. TRANSFER FUNCTION OWNERSHIP (SUPERUSER EXECUTION)
-- -----------------------------------------------------------------------------
ALTER FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) OWNER TO campuspass_approval_owner;
ALTER FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) OWNER TO campuspass_checkin_owner;
ALTER FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID, UUID) OWNER TO campuspass_checkout_owner;

-- -----------------------------------------------------------------------------
-- 10. CONFIGURE CLIENT EXECUTE PRIVILEGES
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID, UUID) TO anon, authenticated, service_role;

COMMIT;
