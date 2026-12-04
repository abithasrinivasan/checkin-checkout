-- =====================================================================
-- CAMPUSPASS — SUPABASE HARDENED DATABASE SCHEMA MIGRATION
-- Migration Version: 20261110_init_schema.sql (Stage S1.2 Remediated)
-- Target: PostgreSQL 15+ (Supabase Cloud / Local)
-- 
-- DESCRIPTION:
-- Hardened relational schema, strict least-privilege Row-Level Security (RLS),
-- tamper-proof audit trails, secure atomic stored procedures (check_in_visitor,
-- visitor_checkout, record_visitor_location), user profile provisioning triggers,
-- private storage bucket policies, and selective Realtime publications.
-- 
-- REMEDIATIONS APPLIED (Stage S1.2):
-- 1. Arbitrary Visitor Checkout eliminated: Mandatory token/staff validation.
-- 2. Tokenless GPS Injection eliminated: Mandatory token/session verification.
-- 3. Self-Approval upon Registration eliminated: Strict PENDING status check.
-- 4. Profile Provisioning: Automatic safe default trigger on auth.users.
-- 5. Hardened search_path = public, pg_temp and explicit EXECUTE grants.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EXTENSIONS
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ---------------------------------------------------------------------
-- 2. CUSTOM ENUM TYPES
-- ---------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE public.security_role AS ENUM ('ADMIN', 'SECURITY', 'VISITOR');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.visit_status AS ENUM ('PENDING', 'APPROVED', 'INSIDE', 'CHECKED_OUT', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.visitor_type AS ENUM ('INDIVIDUAL', 'GROUP_LEADER', 'GROUP_MEMBER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.geofence_status AS ENUM (
        'INSIDE_CAMPUS',
        'OUTSIDE_CAMPUS',
        'LOCATION_UNCERTAIN',
        'LOCATION_STALE',
        'LOCATION_UNAVAILABLE',
        'PERMISSION_NOT_GRANTED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.group_status AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'COMPLETED', 'CANCELLED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.verification_status AS ENUM ('PENDING', 'CAPTURED', 'VERIFIED', 'FAILED', 'BYPASS');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ---------------------------------------------------------------------
-- 3. UPDATED_AT TRIGGER FUNCTION
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- ---------------------------------------------------------------------
-- 4. TABLE DEFINITIONS
-- ---------------------------------------------------------------------

-- 4.1 Profiles Table (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role public.security_role NOT NULL DEFAULT 'VISITOR',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.2 Individual Visitors (Permanent Profile Identity)
CREATE TABLE IF NOT EXISTS public.visitors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visitor_id TEXT NOT NULL UNIQUE, -- e.g. "CPV-2026-0001"
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    id_type TEXT NOT NULL DEFAULT 'GOVT_ID',
    id_number TEXT NOT NULL DEFAULT 'NOT_PROVIDED',
    photo_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.3 Visitor Groups (For delegation and team contingent visits)
CREATE TABLE IF NOT EXISTS public.visitor_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL UNIQUE, -- e.g. "GRP-2026-0001"
    group_name TEXT NOT NULL,
    organization TEXT,
    leader_id UUID REFERENCES public.visitors(id) ON DELETE RESTRICT,
    total_expected_members INT NOT NULL CHECK (total_expected_members >= 1),
    status public.group_status NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.4 Visitor Group Members (Junction table linking group to members)
CREATE TABLE IF NOT EXISTS public.visitor_group_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.visitor_groups(id) ON DELETE CASCADE,
    visitor_id UUID NOT NULL REFERENCES public.visitors(id) ON DELETE RESTRICT,
    is_leader BOOLEAN NOT NULL DEFAULT false,
    member_index INT NOT NULL CHECK (member_index >= 1),
    verification_status public.verification_status NOT NULL DEFAULT 'PENDING',
    otp_verified BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(group_id, visitor_id)
);

-- 4.5 Visit Records (Individual Physical Entry & Exit Sessions)
CREATE TABLE IF NOT EXISTS public.visit_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visit_id TEXT NOT NULL UNIQUE, -- e.g. "REC-2026-0001"
    visitor_id UUID NOT NULL REFERENCES public.visitors(id) ON DELETE RESTRICT,
    group_id UUID REFERENCES public.visitor_groups(id) ON DELETE SET NULL,
    visitor_type public.visitor_type NOT NULL DEFAULT 'INDIVIDUAL',
    purpose TEXT NOT NULL,
    host_faculty TEXT NOT NULL,
    host_department TEXT,
    gate_id TEXT NOT NULL DEFAULT 'gate-01',
    status public.visit_status NOT NULL DEFAULT 'PENDING',
    check_in_time TIMESTAMPTZ,
    check_out_time TIMESTAMPTZ,
    security_officer_notes TEXT,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_visit_timestamps CHECK (
        check_out_time IS NULL OR 
        check_in_time IS NULL OR 
        check_out_time >= check_in_time
    )
);

-- 4.6 Visitor Access Tokens (Secure, time-limited tokens for mobile GPS & checkout)
CREATE TABLE IF NOT EXISTS public.visitor_access_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash TEXT NOT NULL UNIQUE,
    visit_id UUID NOT NULL REFERENCES public.visit_records(id) ON DELETE CASCADE,
    visitor_id UUID NOT NULL REFERENCES public.visitors(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.7 Location Events (GPS breadcrumbs recorded during visit)
CREATE TABLE IF NOT EXISTS public.location_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visit_id UUID NOT NULL REFERENCES public.visit_records(id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude >= -90.0 AND latitude <= 90.0),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude >= -180.0 AND longitude <= 180.0),
    accuracy DOUBLE PRECISION NOT NULL CHECK (accuracy >= 0.0),
    geofence_status public.geofence_status NOT NULL DEFAULT 'OUTSIDE_CAMPUS',
    distance_from_center_meters DOUBLE PRECISION,
    client_timestamp TIMESTAMPTZ NOT NULL,
    server_timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.8 Audit Logs (Immutable, tamper-proof record of all administrative & security actions)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL DEFAULT 'SYSTEM',
    action TEXT NOT NULL,
    target_entity TEXT NOT NULL,
    target_id TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 5. ATTACH UPDATED_AT TRIGGERS
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_visitors_updated_at ON public.visitors;
CREATE TRIGGER trg_visitors_updated_at BEFORE UPDATE ON public.visitors
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_visitor_groups_updated_at ON public.visitor_groups;
CREATE TRIGGER trg_visitor_groups_updated_at BEFORE UPDATE ON public.visitor_groups
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_visit_records_updated_at ON public.visit_records;
CREATE TRIGGER trg_visit_records_updated_at BEFORE UPDATE ON public.visit_records
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------
-- 6. PERFORMANCE & LOOKUP INDEXES
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_visitors_phone ON public.visitors(phone);
CREATE INDEX IF NOT EXISTS idx_visitors_visitor_id ON public.visitors(visitor_id);

CREATE INDEX IF NOT EXISTS idx_visit_records_status ON public.visit_records(status);
CREATE INDEX IF NOT EXISTS idx_visit_records_visit_id ON public.visit_records(visit_id);
CREATE INDEX IF NOT EXISTS idx_visit_records_visitor_id ON public.visit_records(visitor_id);
CREATE INDEX IF NOT EXISTS idx_visit_records_group_id ON public.visit_records(group_id);
CREATE INDEX IF NOT EXISTS idx_visit_records_created_at ON public.visit_records(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_visitor_groups_group_id ON public.visitor_groups(group_id);
CREATE INDEX IF NOT EXISTS idx_visitor_groups_status ON public.visitor_groups(status);

CREATE INDEX IF NOT EXISTS idx_group_members_group_id ON public.visitor_group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_visitor_id ON public.visitor_group_members(visitor_id);

CREATE INDEX IF NOT EXISTS idx_access_tokens_hash ON public.visitor_access_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_access_tokens_visit_id ON public.visitor_access_tokens(visit_id);

CREATE INDEX IF NOT EXISTS idx_location_events_visit_id ON public.location_events(visit_id);
CREATE INDEX IF NOT EXISTS idx_location_events_timestamp ON public.location_events(server_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);

-- ---------------------------------------------------------------------
-- 7. SECURITY HELPER FUNCTIONS
-- ---------------------------------------------------------------------

-- 7.1 Extract caller's current security role from profiles table
CREATE OR REPLACE FUNCTION public.get_current_role()
RETURNS public.security_role AS $$
DECLARE
    v_role public.security_role;
BEGIN
    SELECT role INTO v_role
    FROM public.profiles
    WHERE id = auth.uid() AND is_active = true;
    
    RETURN v_role;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- 7.2 Check if caller is authenticated staff (SECURITY or ADMIN)
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN AS $$
DECLARE
    v_role public.security_role;
BEGIN
    v_role := public.get_current_role();
    RETURN v_role IN ('SECURITY', 'ADMIN');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- 7.3 Check if caller is an ADMIN
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
DECLARE
    v_role public.security_role;
BEGIN
    v_role := public.get_current_role();
    RETURN v_role = 'ADMIN';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- 7.4 Automatic Profile Provisioning Trigger on auth.users
-- Assigns safe non-privileged default 'VISITOR' role; NEVER trusts client-supplied role metadata
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        role,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'Visitor'),
        'VISITOR', -- Hardcoded non-privileged default role; staff roles (SECURITY/ADMIN) must be granted by an existing ADMIN
        true,
        now(),
        now()
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 7.5 Authorized Admin Role Assignment RPC
-- Allows authenticated ADMIN to elevate or modify staff roles
CREATE OR REPLACE FUNCTION public.admin_assign_staff_role(
    p_user_id UUID,
    p_new_role public.security_role
)
RETURNS JSONB AS $$
DECLARE
    v_caller_id UUID;
    v_prev_role public.security_role;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Only an active ADMIN can assign staff roles.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_id := auth.uid();

    SELECT role INTO v_prev_role
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Target user profile not found.');
    END IF;

    -- Prevent self-demotion if caller is demoting their own admin account
    IF v_caller_id = p_user_id AND p_new_role <> 'ADMIN' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Administrators cannot demote their own account.');
    END IF;

    UPDATE public.profiles
    SET role = p_new_role,
        updated_at = now()
    WHERE id = p_user_id;

    INSERT INTO public.audit_logs (
        actor_id,
        actor_role,
        action,
        target_entity,
        target_id,
        details
    ) VALUES (
        v_caller_id,
        'ADMIN',
        'STAFF_ROLE_CHANGE',
        'profiles',
        p_user_id::text,
        jsonb_build_object(
            'previous_role', v_prev_role,
            'new_role', p_new_role
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'user_id', p_user_id,
        'new_role', p_new_role
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ---------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ---------------------------------------------------------------------

-- Enable RLS across all application tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 8.1 PROFILES POLICIES
DROP POLICY IF EXISTS "profiles_select_self" ON public.profiles;
CREATE POLICY "profiles_select_self" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_admin_manage" ON public.profiles;
CREATE POLICY "profiles_admin_manage" ON public.profiles
    FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- 8.2 VISITORS POLICIES
DROP POLICY IF EXISTS "visitors_staff_select" ON public.visitors;
CREATE POLICY "visitors_staff_select" ON public.visitors
    FOR SELECT TO authenticated
    USING (public.is_staff());

DROP POLICY IF EXISTS "visitors_public_insert" ON public.visitors;
CREATE POLICY "visitors_public_insert" ON public.visitors
    FOR INSERT TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "visitors_staff_update" ON public.visitors;
CREATE POLICY "visitors_staff_update" ON public.visitors
    FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

-- 8.3 VISITOR GROUPS POLICIES
DROP POLICY IF EXISTS "groups_staff_select" ON public.visitor_groups;
CREATE POLICY "groups_staff_select" ON public.visitor_groups
    FOR SELECT TO authenticated
    USING (public.is_staff());

DROP POLICY IF EXISTS "groups_public_insert" ON public.visitor_groups;
CREATE POLICY "groups_public_insert" ON public.visitor_groups
    FOR INSERT TO anon, authenticated
    WITH CHECK (status = 'DRAFT' OR status = 'PENDING');

DROP POLICY IF EXISTS "groups_staff_update" ON public.visitor_groups;
CREATE POLICY "groups_staff_update" ON public.visitor_groups
    FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

-- 8.4 GROUP MEMBERS POLICIES
DROP POLICY IF EXISTS "group_members_staff_select" ON public.visitor_group_members;
CREATE POLICY "group_members_staff_select" ON public.visitor_group_members
    FOR SELECT TO authenticated
    USING (public.is_staff());

DROP POLICY IF EXISTS "group_members_public_insert" ON public.visitor_group_members;
CREATE POLICY "group_members_public_insert" ON public.visitor_group_members
    FOR INSERT TO anon, authenticated
    WITH CHECK (verification_status = 'PENDING');

-- 8.5 VISIT RECORDS POLICIES
DROP POLICY IF EXISTS "visit_records_staff_select" ON public.visit_records;
CREATE POLICY "visit_records_staff_select" ON public.visit_records
    FOR SELECT TO authenticated
    USING (public.is_staff());

-- Strict Self-Approval Prevention: Public registration MUST start in PENDING state only
DROP POLICY IF EXISTS "visit_records_public_insert" ON public.visit_records;
CREATE POLICY "visit_records_public_insert" ON public.visit_records
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        status = 'PENDING' AND
        check_in_time IS NULL AND
        check_out_time IS NULL AND
        approved_by IS NULL AND
        security_officer_notes IS NULL
    );

DROP POLICY IF EXISTS "visit_records_staff_update" ON public.visit_records;
CREATE POLICY "visit_records_staff_update" ON public.visit_records
    FOR UPDATE TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());

-- 8.6 VISITOR ACCESS TOKENS POLICIES (Strictly token-governed or staff-managed)
DROP POLICY IF EXISTS "tokens_staff_select" ON public.visitor_access_tokens;
CREATE POLICY "tokens_staff_select" ON public.visitor_access_tokens
    FOR SELECT TO authenticated
    USING (public.is_staff());

-- 8.7 LOCATION EVENTS POLICIES (Privacy: Staff-only read; inserts strictly via RPC)
DROP POLICY IF EXISTS "location_events_staff_select" ON public.location_events;
CREATE POLICY "location_events_staff_select" ON public.location_events
    FOR SELECT TO authenticated
    USING (public.is_staff());

-- Direct inserts restricted to authenticated staff; visitors MUST use record_visitor_location RPC
DROP POLICY IF EXISTS "location_events_staff_insert" ON public.location_events;
CREATE POLICY "location_events_staff_insert" ON public.location_events
    FOR INSERT TO authenticated
    WITH CHECK (public.is_staff());

-- STRICT: No direct updates or deletions permitted on location breadcrumbs
DROP POLICY IF EXISTS "location_events_no_update" ON public.location_events;
DROP POLICY IF EXISTS "location_events_no_delete" ON public.location_events;

-- 8.8 AUDIT LOGS POLICIES (Strictly Append-Only)
DROP POLICY IF EXISTS "audit_logs_staff_select" ON public.audit_logs;
CREATE POLICY "audit_logs_staff_select" ON public.audit_logs
    FOR SELECT TO authenticated
    USING (public.is_staff());

DROP POLICY IF EXISTS "audit_logs_staff_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_staff_insert" ON public.audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (public.is_staff());

-- CRITICAL AUDIT SECURITY: No user role can update or delete audit records
CREATE POLICY "audit_logs_deny_update" ON public.audit_logs FOR UPDATE USING (false);
CREATE POLICY "audit_logs_deny_delete" ON public.audit_logs FOR DELETE USING (false);

-- ---------------------------------------------------------------------
-- 9. SECURE STORED PROCEDURES (RPCs)
-- ---------------------------------------------------------------------

-- 9.1 Staff Check-in Stored Procedure
-- Atomically transitions a visitor to 'INSIDE' with concurrency lock and duplicate prevention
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
    -- 1. Enforce caller authentication & authorization
    IF NOT public.is_staff() THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Only authorized security staff can check in visitors.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_id := auth.uid();

    -- 2. Lock row for update to eliminate race conditions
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

    -- 3. Prevent duplicate check-in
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

    -- 4. Apply atomic status update
    UPDATE public.visit_records
    SET status = 'INSIDE',
        check_in_time = now(),
        gate_id = COALESCE(p_gate_id, gate_id),
        security_officer_notes = COALESCE(p_guard_notes, security_officer_notes),
        approved_by = v_caller_id,
        updated_at = now()
    WHERE id = v_record.id;

    -- 5. Record tamper-proof audit log entry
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

-- 9.2 Hardened Visitor Checkout Stored Procedure
-- Requires authenticated staff authorization OR a valid, active, unexpired visitor access token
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
    -- 1. Always lock the visit record first to eliminate concurrency race conditions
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

    -- 2. Immediate duplicate checkout prevention
    IF v_record.status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Visitor has already checked out of campus.',
            'status', 'CHECKED_OUT',
            'check_out_time', v_record.check_out_time
        );
    END IF;

    -- 3. Strict Authorization Check
    IF public.is_staff() THEN
        v_is_authorized := true;
        v_caller_id := auth.uid();
        SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
    ELSIF p_staff_user_id IS NOT NULL THEN
        -- Strictly require caller to be authenticated as that user OR call must originate from trusted service_role
        IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
                USING ERRCODE = '42501';
        END IF;

        -- Verify staff credentials from trusted profiles table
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
        -- Compute candidate hash exclusively from raw plaintext token
        v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');

        -- Verify matching, active, unexpired token for this specific visit record (no fallback to pre-hashed token)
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
        -- Strictly disallow unauthenticated checkout without valid token
        RAISE EXCEPTION 'PERMISSION DENIED: A valid visitor access token or authenticated staff authorization is required for checkout.'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Must be currently INSIDE to check out
    IF v_record.status <> 'INSIDE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Cannot check out visitor who is not currently inside campus (Current status: ' || v_record.status || ').',
            'status', v_record.status
        );
    END IF;

    -- 5. Atomic checkout update
    UPDATE public.visit_records
    SET status = 'CHECKED_OUT',
        check_out_time = now(),
        updated_at = now()
    WHERE id = v_record.id;

    -- 6. Revoke access tokens for this completed visit (Prevents token reuse)
    UPDATE public.visitor_access_tokens
    SET is_revoked = true
    WHERE visit_id = v_record.id;

    -- 7. Record tamper-proof audit log entry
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

-- 9.3 Hardened Location Event Recording Stored Procedure
-- Mandates valid active visitor token OR staff authentication; validates coordinate boundaries
CREATE OR REPLACE FUNCTION public.record_visitor_location(
    p_visit_id TEXT,
    p_token TEXT,
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_accuracy DOUBLE PRECISION,
    p_geofence_status public.geofence_status DEFAULT 'OUTSIDE_CAMPUS',
    p_distance_meters DOUBLE PRECISION DEFAULT NULL,
    p_client_timestamp TIMESTAMPTZ DEFAULT now(),
    p_staff_user_id UUID DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_record public.visit_records%ROWTYPE;
    v_token_record public.visitor_access_tokens%ROWTYPE;
    v_token_hash TEXT;
BEGIN
    -- 1. Input coordinate boundary validation
    IF p_latitude < -90.0 OR p_latitude > 90.0 OR
       p_longitude < -180.0 OR p_longitude > 180.0 OR
       p_accuracy < 0.0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Invalid geographical coordinates or accuracy value.'
        );
    END IF;

    -- 2. Lookup visit record
    SELECT * INTO v_record
    FROM public.visit_records
    WHERE visit_id = p_visit_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Visit record not found for Visit ID: ' || p_visit_id
        );
    END IF;

    -- 3. Authorization check: Staff session OR verified staff user OR verified active visitor token
    IF public.is_staff() THEN
        -- caller is authenticated staff via direct Supabase client session
        NULL;
    ELSIF p_staff_user_id IS NOT NULL THEN
        -- Strictly require caller to be authenticated as that user OR call must originate from trusted service_role
        IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
            );
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN')
        ) THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Unauthorized: Invalid, inactive, or unauthorized staff credentials.'
            );
        END IF;
    ELSE
        IF p_token IS NULL OR trim(p_token) = '' THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Authentication required: A valid visitor access token must be provided.'
            );
        END IF;

        -- Compute candidate hash exclusively from raw plaintext token
        v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');

        SELECT * INTO v_token_record
        FROM public.visitor_access_tokens
        WHERE token_hash = v_token_hash
          AND visit_id = v_record.id
          AND is_revoked = false
          AND expires_at > now();

        IF NOT FOUND THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Unauthorized: Invalid, expired, revoked, or mismatched visitor access token.'
            );
        END IF;
    END IF;

    -- 4. Only record locations for visits currently actively INSIDE
    IF v_record.status <> 'INSIDE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Location updates are only accepted while visitor is actively inside campus.'
        );
    END IF;

    -- 5. Insert location event
    INSERT INTO public.location_events (
        visit_id,
        latitude,
        longitude,
        accuracy,
        geofence_status,
        distance_from_center_meters,
        client_timestamp,
        server_timestamp
    ) VALUES (
        v_record.id,
        p_latitude,
        p_longitude,
        p_accuracy,
        p_geofence_status,
        p_distance_meters,
        COALESCE(p_client_timestamp, now()),
        now()
    );

    RETURN jsonb_build_object(
        'success', true,
        'visit_id', p_visit_id,
        'geofence_status', p_geofence_status
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ---------------------------------------------------------------------
-- 10. REALTIME PUBLICATION CONFIGURATION
-- ---------------------------------------------------------------------
-- Only publish tables where live subscription is necessary for operational UIs
-- Sensitive tables (audit_logs, visitor_access_tokens, profiles) are strictly excluded

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.visit_records;
EXCEPTION
    WHEN duplicate_object THEN null;
    WHEN undefined_object THEN null;
END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.location_events;
EXCEPTION
    WHEN duplicate_object THEN null;
    WHEN undefined_object THEN null;
END $$;

-- ---------------------------------------------------------------------
-- 11. EXPLICIT EXECUTE PRIVILEGES & GRANTS (Least Privilege Hardening)
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_visitor_location(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, public.geofence_status, DOUBLE PRECISION, TIMESTAMPTZ, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_visitor_location(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, public.geofence_status, DOUBLE PRECISION, TIMESTAMPTZ, UUID) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_assign_staff_role(UUID, public.security_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_staff_role(UUID, public.security_role) TO authenticated;
