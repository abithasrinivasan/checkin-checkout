-- =============================================================================
-- CAMPUSPASS — PHASE 4.1.14.1: CRITICAL DEFECT CORRECTION SQL PROPOSAL
-- Engine: PostgreSQL 15.19 / Hardened Supabase Stack
-- Authoritative Baseline: supabase/migrations/20261110_init_schema.sql
-- Authoritative Remediation: CAMPUSPASS_PHASE_2_4_12_6_CORRECTED_REMEDIATION_SQL.sql
-- Classification: Formal Pre-Implementation Specification (DO NOT EXECUTE DIRECTLY)
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. DYNAMIC PGCRYPTO DISCOVERY & EXTENSION SCHEMA AUTHORIZATION
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_digest_schema text;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    IF v_digest_schema IS NULL THEN
        RAISE EXCEPTION 'CRITICAL: pgcrypto digest(text, text) function not found.' USING ERRCODE = '39000';
    END IF;

    PERFORM set_config('campuspass.discovered_digest_schema', v_digest_schema, false);
END $$;

-- -----------------------------------------------------------------------------
-- 1.1 PRIVATE SCHEMA SPECIFICATION & SERVICE-ROLE ISOLATION BOUNDARY
-- Complete Service-Role Authorization Architecture (Requirement 10):
--
-- 1. Browser/Client calls Supabase Edge Function:
--    POST https://<project>.supabase.co/functions/v1/claim-group-member
--    Body: { "grant_id": "...", "visit_id": null, "consent_accepted": true }
--
-- 2. Server-side Supabase Edge Function (Deno Runtime) executes with secret key:
--    import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
--    const supabaseAdmin = createClient(
--      Deno.env.get('SUPABASE_URL')!,
--      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')! // Secret server-side service role key
--    )
--
-- 3. Edge Function calls PostgREST RPC via HTTPS:
--    const { data, error } = await supabaseAdmin.rpc('claim_group_member_pass', {
--      p_grant_id: grant_id,
--      p_visit_id: null,
--      p_consent_accepted: true
--    })
--
-- 4. PostgREST authenticates JWT and establishes transaction-level GUC context:
--    Headers: Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>
--             apikey: <SUPABASE_SERVICE_ROLE_KEY>
--    PostgreSQL Session GUCs injected by PostgREST:
--      SET LOCAL role = 'service_role';
--      SET LOCAL request.jwt.claim.role = 'service_role';
--      SET LOCAL request.jwt.claims = '{"role":"service_role",...}';
--
-- 5. Public RPC Wrapper (Section 5.9) validates caller:
--    IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
--        RAISE EXCEPTION 'PERMISSION DENIED' USING ERRCODE = '42501';
--    END IF;
--    RETURN private.claim_group_member_pass(...);
--
-- 6. Direct Pooler Option (Method A): Server functions connecting directly over pg wire protocol
--    as 'service_role' have USAGE on schema 'private' and execute private.* directly.
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- -----------------------------------------------------------------------------
-- 2. CREATE NOLOGIN REGISTRATION WORKFLOW OWNER ROLE (STRICT NOBYPASSRLS)
-- -----------------------------------------------------------------------------
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_registration_owner') THEN
        CREATE ROLE campuspass_registration_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
END $$;

ALTER ROLE campuspass_registration_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;

-- Bidirectional zero-membership sanitization
DO $$
DECLARE
    v_leak_count int;
BEGIN
    EXECUTE 'REVOKE anon, authenticated, service_role FROM campuspass_registration_owner';
    EXECUTE 'REVOKE campuspass_registration_owner FROM anon, authenticated, service_role, PUBLIC';

    SELECT COUNT(*) INTO v_leak_count
    FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE (r.rolname = 'campuspass_registration_owner' AND u.rolname IN ('anon', 'authenticated', 'service_role', 'public'))
       OR (u.rolname = 'campuspass_registration_owner' AND r.rolname IN ('anon', 'authenticated', 'service_role'));

    IF v_leak_count > 0 THEN
        RAISE EXCEPTION 'SECURITY AUDIT FAILED: % illicit role membership grant(s) detected for campuspass_registration_owner in pg_auth_members.', v_leak_count;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. TABLE DEFINITIONS & RLS POLICIES (NO BYPASSRLS)
-- -----------------------------------------------------------------------------

-- 3.1 Registration Idempotency
CREATE TABLE IF NOT EXISTS public.registration_idempotency (
    idempotency_key UUID PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('IN_FLIGHT', 'COMMITTED')),
    visit_id UUID REFERENCES public.visit_records(id) ON DELETE CASCADE,
    cached_response JSONB,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (pg_catalog.now() + INTERVAL '24 hours'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS idx_reg_idempotency_expiry ON public.registration_idempotency(expires_at);

ALTER TABLE public.registration_idempotency ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reg_idempotency_owner_policy" ON public.registration_idempotency;
CREATE POLICY "reg_idempotency_owner_policy" ON public.registration_idempotency
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

-- 3.2 OTP Verification Challenges (Bound to Challenge ID, Phone, Purpose, Code)
CREATE TABLE IF NOT EXISTS public.visitor_otp_verifications (
    challenge_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('CHECKOUT_EXIT', 'PASS_RECOVERY', 'GROUP_MEMBER_CLAIM', 'REGISTRATION_ACTIVATION')),
    otp_hmac TEXT NOT NULL,
    attempts_count INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    expires_at TIMESTAMPTZ NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT false,
    consumed_at TIMESTAMPTZ,
    client_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS idx_visitor_otp_lookup ON public.visitor_otp_verifications(phone, is_verified, expires_at);
CREATE INDEX IF NOT EXISTS idx_visitor_otp_rate ON public.visitor_otp_verifications(phone, created_at DESC);

ALTER TABLE public.visitor_otp_verifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "otp_verifications_owner_policy" ON public.visitor_otp_verifications;
CREATE POLICY "otp_verifications_owner_policy" ON public.visitor_otp_verifications
    FOR ALL TO campuspass_checkout_owner USING (true) WITH CHECK (true);

-- 3.3 Verified Authorization Grants (Short-Lived 5-Minute Single-Use Token)
CREATE TABLE IF NOT EXISTS public.visitor_authorization_grants (
    grant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    challenge_id UUID NOT NULL REFERENCES public.visitor_otp_verifications(challenge_id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    purpose TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    is_consumed BOOLEAN NOT NULL DEFAULT false,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS idx_auth_grants_lookup ON public.visitor_authorization_grants(grant_id, is_consumed, expires_at);

ALTER TABLE public.visitor_authorization_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auth_grants_owner_policy" ON public.visitor_authorization_grants;
CREATE POLICY "auth_grants_owner_policy" ON public.visitor_authorization_grants
    FOR ALL TO campuspass_checkout_owner, campuspass_registration_owner USING (true) WITH CHECK (true);

-- 3.4 Group Member Individual Invitations (With Status & Consent Evidence)
-- Addresses expired-but-unclaimed invitation replacement without invalid time-dependent partial indexes (Requirement 9)
CREATE TABLE IF NOT EXISTS public.group_member_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.visitor_groups(id) ON DELETE CASCADE,
    visit_id UUID NOT NULL REFERENCES public.visit_records(id) ON DELETE CASCADE,
    visitor_id UUID NOT NULL REFERENCES public.visitors(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    invitation_code_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    is_claimed BOOLEAN NOT NULL DEFAULT false,
    claimed_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CLAIMED', 'EXPIRED', 'REVOKED')),
    consent_recorded BOOLEAN NOT NULL DEFAULT false,
    consent_timestamp TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS idx_group_inv_lookup ON public.group_member_invitations(visit_id, phone, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_invitation_group_phone ON public.group_member_invitations (group_id, phone) WHERE (status = 'ACTIVE');
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_invitation_visit ON public.group_member_invitations (visit_id) WHERE (status = 'ACTIVE');

ALTER TABLE public.group_member_invitations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_invitations_owner_policy" ON public.group_member_invitations;
CREATE POLICY "group_invitations_owner_policy" ON public.group_member_invitations
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

-- 3.5 Cross-Port In-App Handoff Tickets (Persistent Plaintext-Free Single-Use Tickets)
CREATE TABLE IF NOT EXISTS public.checkout_handoff_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visit_id UUID NOT NULL REFERENCES public.visit_records(id) ON DELETE CASCADE,
    visitor_id UUID NOT NULL REFERENCES public.visitors(id) ON DELETE CASCADE,
    ticket_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    is_consumed BOOLEAN NOT NULL DEFAULT false,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS idx_handoff_tickets_hash ON public.checkout_handoff_tickets(ticket_hash);

ALTER TABLE public.checkout_handoff_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "handoff_tickets_owner_policy" ON public.checkout_handoff_tickets;
CREATE POLICY "handoff_tickets_owner_policy" ON public.checkout_handoff_tickets
    FOR ALL TO campuspass_checkout_owner USING (true) WITH CHECK (true);

-- 3.6 Alter visit_records to store secret hash and encrypted active token envelope
ALTER TABLE public.visit_records 
    ADD COLUMN IF NOT EXISTS registration_secret_hash TEXT,
    ADD COLUMN IF NOT EXISTS active_token_ciphertext BYTEA,
    ADD COLUMN IF NOT EXISTS active_token_iv BYTEA;

-- Explicit RLS Policies on Baseline Tables for Registration Owner (Preserves NOBYPASSRLS)
DROP POLICY IF EXISTS "reg_owner_visit_records_policy" ON public.visit_records;
CREATE POLICY "reg_owner_visit_records_policy" ON public.visit_records
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "reg_owner_visitors_policy" ON public.visitors;
CREATE POLICY "reg_owner_visitors_policy" ON public.visitors
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "reg_owner_groups_policy" ON public.visitor_groups;
CREATE POLICY "reg_owner_groups_policy" ON public.visitor_groups
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "reg_owner_group_members_policy" ON public.visitor_group_members;
CREATE POLICY "reg_owner_group_members_policy" ON public.visitor_group_members
    FOR ALL TO campuspass_registration_owner USING (true) WITH CHECK (true);

-- Explicit Complete RLS Policies for Checkout Owner on visitor_access_tokens (Requirement 4)
-- Covers every SELECT, INSERT, and UPDATE operation performed by campuspass_checkout_owner.
DROP POLICY IF EXISTS "tokens_checkout_owner_select" ON public.visitor_access_tokens;
CREATE POLICY "tokens_checkout_owner_select" ON public.visitor_access_tokens
    FOR SELECT TO campuspass_checkout_owner USING (true);

DROP POLICY IF EXISTS "tokens_checkout_owner_insert" ON public.visitor_access_tokens;
CREATE POLICY "tokens_checkout_owner_insert" ON public.visitor_access_tokens
    FOR INSERT TO campuspass_checkout_owner WITH CHECK (true);

DROP POLICY IF EXISTS "tokens_checkout_owner_update" ON public.visitor_access_tokens;
CREATE POLICY "tokens_checkout_owner_update" ON public.visitor_access_tokens
    FOR UPDATE TO campuspass_checkout_owner USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "visitors_checkout_owner_select" ON public.visitors;
CREATE POLICY "visitors_checkout_owner_select" ON public.visitors
    FOR SELECT TO campuspass_checkout_owner USING (true);

-- -----------------------------------------------------------------------------
-- 3.7 SCHEMA PRIVILEGE SANITIZATION & OWNER TRANSFER MECHANICS (Requirement 3)
-- In PostgreSQL 15, changing object ownership (ALTER ... OWNER TO new_owner) succeeds
-- as long as the calling admin role is a member of new_owner.
-- It does NOT require new_owner to hold CREATE privilege on schema public.
-- To maintain zero-trust privilege boundaries, CREATE on schema public is permanently
-- REVOKED from all workflow roles. Workflow roles hold ONLY USAGE on schema public.
-- -----------------------------------------------------------------------------
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated,
    campuspass_approval_owner, campuspass_checkin_owner, 
    campuspass_checkout_owner, campuspass_registration_owner;

-- -----------------------------------------------------------------------------
-- 4. GRANT TABLE & EXTENSION PRIVILEGES TO WORKFLOW ROLES
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_schema text := current_setting('campuspass.discovered_digest_schema');
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO campuspass_registration_owner, campuspass_checkout_owner, campuspass_checkin_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.digest(text, text) TO campuspass_registration_owner, campuspass_checkout_owner, campuspass_checkin_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.gen_random_bytes(integer) TO campuspass_registration_owner, campuspass_checkout_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.encrypt_iv(bytea, bytea, bytea, text) TO campuspass_checkout_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.decrypt_iv(bytea, bytea, bytea, text) TO campuspass_checkout_owner;', v_schema);
END $$;

GRANT USAGE ON SCHEMA public TO campuspass_registration_owner, campuspass_checkout_owner, campuspass_checkin_owner;
GRANT USAGE ON SCHEMA private TO campuspass_registration_owner, campuspass_checkout_owner, service_role;

GRANT SELECT, INSERT, UPDATE ON public.registration_idempotency TO campuspass_registration_owner;
GRANT SELECT, INSERT, UPDATE ON public.visitors TO campuspass_registration_owner;
GRANT SELECT (id, phone, full_name) ON public.visitors TO campuspass_checkout_owner;
GRANT SELECT, INSERT, UPDATE ON public.visit_records TO campuspass_registration_owner;
GRANT SELECT, INSERT, UPDATE ON public.visitor_groups TO campuspass_registration_owner;
GRANT SELECT, INSERT, UPDATE ON public.visitor_group_members TO campuspass_registration_owner;
GRANT SELECT, INSERT, UPDATE ON public.group_member_invitations TO campuspass_registration_owner;

GRANT SELECT, INSERT, UPDATE ON public.visitor_otp_verifications TO campuspass_checkout_owner;
GRANT SELECT, INSERT, UPDATE ON public.visitor_authorization_grants TO campuspass_checkout_owner, campuspass_registration_owner;
GRANT SELECT, INSERT, UPDATE ON public.checkout_handoff_tickets TO campuspass_checkout_owner;
GRANT SELECT, INSERT, UPDATE ON public.visitor_access_tokens TO campuspass_checkout_owner;
GRANT SELECT, UPDATE (registration_secret_hash, active_token_ciphertext, active_token_iv, status, check_out_time, updated_at) ON public.visit_records TO campuspass_checkout_owner;

-- -----------------------------------------------------------------------------
-- 5. STORED PROCEDURES SPECIFICATION (ALL WITH PINNED SEARCH_PATH)
-- -----------------------------------------------------------------------------

-- 5.1 Atomic Individual Visitor Registration (Zero Secrets Disclosed Before Verification)
CREATE OR REPLACE FUNCTION public.register_visitor_application(
    p_idempotency_key UUID,
    p_full_name TEXT,
    p_phone TEXT,
    p_email TEXT DEFAULT NULL,
    p_company TEXT DEFAULT NULL,
    p_vehicle_number TEXT DEFAULT NULL,
    p_id_type TEXT DEFAULT 'GOVT_ID',
    p_id_number TEXT DEFAULT 'NOT_PROVIDED',
    p_host_name TEXT DEFAULT NULL,
    p_host_department TEXT DEFAULT NULL,
    p_purpose TEXT DEFAULT 'GENERAL_VISIT',
    p_expected_duration_hours INT DEFAULT 4,
    p_gate_id TEXT DEFAULT 'gate-01'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_norm_phone TEXT;
    v_canonical_jsonb JSONB;
    v_payload_hash TEXT;
    v_existing_hash TEXT;
    v_existing_status TEXT;
    v_existing_response JSONB;
    v_visitor_id UUID;
    v_record_id UUID;
    v_business_visit_id TEXT;
    v_business_visitor_id TEXT;
    v_rand_hex TEXT;
    v_digest_schema TEXT;
BEGIN
    IF p_idempotency_key IS NULL THEN
        RAISE EXCEPTION 'Idempotency key is required.' USING ERRCODE = '23502';
    END IF;

    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    IF v_digest_schema IS NULL THEN
        RAISE EXCEPTION 'CRITICAL: pgcrypto digest function not found.' USING ERRCODE = '39000';
    END IF;

    -- Strict E.164 International Phone Format Validation (Requirement 7)
    v_norm_phone := regexp_replace(p_phone, '[^\+0-9]', '', 'g');
    IF v_norm_phone !~ '^\+[1-9][0-9]{9,14}$' THEN
        RAISE EXCEPTION 'Invalid phone number format: %. Phone numbers must be in international E.164 format with country code (e.g., +919876543210 or +12025550123).', p_phone
            USING ERRCODE = '22023';
    END IF;

    -- Unambiguous canonical structured JSON serialization
    v_canonical_jsonb := jsonb_build_object(
        'company', trim(coalesce(p_company, '')),
        'email', lower(trim(coalesce(p_email, ''))),
        'expected_duration_hours', p_expected_duration_hours,
        'full_name', trim(p_full_name),
        'gate_id', trim(p_gate_id),
        'host_department', trim(coalesce(p_host_department, '')),
        'host_name', trim(coalesce(p_host_name, '')),
        'id_number', trim(coalesce(p_id_number, '')),
        'id_type', trim(coalesce(p_id_type, 'GOVT_ID')),
        'phone', v_norm_phone,
        'purpose', trim(coalesce(p_purpose, 'GENERAL_VISIT')),
        'vehicle_number', trim(coalesce(p_vehicle_number, ''))
    );

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_payload_hash USING v_canonical_jsonb::text;

    -- Concurrency-Safe Pre-Claim Insertion
    BEGIN
        INSERT INTO public.registration_idempotency (idempotency_key, payload_hash, status)
        VALUES (p_idempotency_key, v_payload_hash, 'IN_FLIGHT');
    EXCEPTION WHEN unique_violation THEN
        SELECT payload_hash, status, cached_response
        INTO v_existing_hash, v_existing_status, v_existing_response
        FROM public.registration_idempotency
        WHERE idempotency_key = p_idempotency_key
        FOR UPDATE;

        IF v_existing_hash IS DISTINCT FROM v_payload_hash THEN
            RAISE EXCEPTION '409 Conflict: Idempotency key reused with mismatched registration payload.'
                USING ERRCODE = '23505';
        END IF;

        IF v_existing_status = 'COMMITTED' THEN
            RETURN v_existing_response;
        ELSE
            RAISE EXCEPTION 'Concurrent registration in flight. Please retry.' USING ERRCODE = '40001';
        END IF;
    END;

    -- Resolve or Insert Visitor Profile
    SELECT id INTO v_visitor_id
    FROM public.visitors
    WHERE phone = v_norm_phone 
      AND lower(trim(full_name)) = lower(trim(p_full_name))
      AND (p_id_number IS NULL OR lower(trim(id_number)) = lower(trim(p_id_number)))
    LIMIT 1;

    IF v_visitor_id IS NOT NULL THEN
        UPDATE public.visitors
        SET company = COALESCE(p_company, company),
            vehicle_number = COALESCE(p_vehicle_number, vehicle_number),
            updated_at = pg_catalog.now()
        WHERE id = v_visitor_id;
    ELSE
        LOOP
            EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
            v_business_visitor_id := 'CPV-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
            EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visitors WHERE visitor_id = v_business_visitor_id);
        END LOOP;

        INSERT INTO public.visitors (visitor_id, full_name, phone, email, id_type, id_number, company, vehicle_number)
        VALUES (v_business_visitor_id, trim(p_full_name), v_norm_phone, lower(trim(p_email)), p_id_type, p_id_number, trim(p_company), trim(p_vehicle_number))
        RETURNING id INTO v_visitor_id;
    END IF;

    -- Create Visit Record (Secret is strictly NULL until phone ownership verified)
    LOOP
        EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
        v_business_visit_id := 'REC-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visit_records WHERE visit_id = v_business_visit_id);
    END LOOP;

    INSERT INTO public.visit_records (
        visit_id, visitor_id, visitor_type, purpose, host_faculty, 
        host_department, gate_id, status, registration_secret_hash
    ) VALUES (
        v_business_visit_id, v_visitor_id, 'INDIVIDUAL', p_purpose, 
        COALESCE(p_host_name, 'Campus Reception'), p_host_department, p_gate_id, 'PENDING', NULL
    ) RETURNING id INTO v_record_id;

    -- Cache Response without Secrets
    v_existing_response := jsonb_build_object(
        'success', true,
        'visit_id', v_business_visit_id,
        'badge_id', v_business_visit_id,
        'status', 'PENDING',
        'requires_phone_verification', true,
        'message', 'Registration submitted. Please verify phone number via OTP to activate pass.'
    );

    UPDATE public.registration_idempotency
    SET status = 'COMMITTED', visit_id = v_record_id, cached_response = v_existing_response
    WHERE idempotency_key = p_idempotency_key;

    RETURN v_existing_response;
END;
$$;
ALTER FUNCTION public.register_visitor_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT) OWNER TO campuspass_registration_owner;
REVOKE ALL ON FUNCTION public.register_visitor_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_visitor_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT) TO anon, authenticated, service_role;

-- 5.2 Group Visitor Registration with Idempotency & Unique Member Indexes
CREATE OR REPLACE FUNCTION public.register_visitor_group(
    p_idempotency_key UUID,
    p_group_name TEXT,
    p_leader JSONB,
    p_members JSONB,
    p_visit_details JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_group_id UUID;
    v_business_group_id TEXT;
    v_leader_visitor_id UUID;
    v_leader_visit_id UUID;
    v_leader_business_visit_id TEXT;
    v_digest_schema TEXT;
    v_member RECORD;
    v_member_visitor_id UUID;
    v_member_visit_id UUID;
    v_invitation_code TEXT;
    v_invitation_hash TEXT;
    v_member_phone TEXT;
    v_business_visit_id TEXT;
    v_business_visitor_id TEXT;
    v_rand_hex TEXT;
    v_member_index INT := 1;
    v_canonical_jsonb JSONB;
    v_payload_hash TEXT;
    v_existing_hash TEXT;
    v_existing_status TEXT;
    v_existing_response JSONB;
    v_norm_leader_phone TEXT;
    v_malformed_count INT;
    v_leader_dup_count INT;
    v_unique_member_phones INT;
    v_total_member_phones INT;
BEGIN
    IF p_idempotency_key IS NULL THEN
        RAISE EXCEPTION 'Idempotency key is required.' USING ERRCODE = '23502';
    END IF;

    IF p_group_name IS NULL OR btrim(p_group_name) = '' THEN
        RAISE EXCEPTION 'Group name is required.' USING ERRCODE = '22023';
    END IF;

    IF p_leader IS NULL OR jsonb_typeof(p_leader) <> 'object' OR
       btrim(COALESCE(p_leader->>'full_name', '')) = '' OR
       btrim(COALESCE(p_leader->>'phone', '')) = '' THEN
        RAISE EXCEPTION 'Leader details must include non-empty full_name and phone.' USING ERRCODE = '22023';
    END IF;

    -- Strict E.164 Leader Phone Validation (Requirement 7)
    v_norm_leader_phone := regexp_replace(p_leader->>'phone', '[^\+0-9]', '', 'g');
    IF v_norm_leader_phone !~ '^\+[1-9][0-9]{9,14}$' THEN
        RAISE EXCEPTION 'Leader phone number must be in valid international E.164 format with country code (e.g., +919876543210).', p_leader->>'phone'
            USING ERRCODE = '22023';
    END IF;

    -- Strict Group Members Array & Uniqueness Validation (Requirement 8)
    IF p_members IS NULL OR jsonb_typeof(p_members) <> 'array' OR jsonb_array_length(p_members) = 0 THEN
        RAISE EXCEPTION 'Group registration requires at least one member in the members array.' USING ERRCODE = '22023';
    END IF;

    WITH member_rows AS (
        SELECT 
            btrim(COALESCE(m->>'full_name', '')) AS m_name,
            regexp_replace(COALESCE(m->>'phone', ''), '[^\+0-9]', '', 'g') AS m_phone
        FROM jsonb_array_elements(p_members) AS x(m)
    )
    SELECT 
        count(*) FILTER (WHERE m_name = '' OR m_phone = '' OR m_phone !~ '^\+[1-9][0-9]{9,14}$'),
        count(*) FILTER (WHERE m_phone = v_norm_leader_phone),
        count(DISTINCT m_phone),
        count(*)
    INTO v_malformed_count, v_leader_dup_count, v_unique_member_phones, v_total_member_phones
    FROM member_rows;

    IF v_malformed_count > 0 THEN
        RAISE EXCEPTION 'Malformed member detected: each member must include full_name and a valid E.164 phone.' USING ERRCODE = '22023';
    END IF;

    IF v_leader_dup_count > 0 THEN
        RAISE EXCEPTION 'Duplicate phone detected: a group member cannot have the same phone number as the group leader.' USING ERRCODE = '23505';
    END IF;

    IF v_unique_member_phones < v_total_member_phones THEN
        RAISE EXCEPTION 'Duplicate phone detected: group members must have unique phone numbers.' USING ERRCODE = '23505';
    END IF;

    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    -- Canonical Idempotency Serialization
    v_canonical_jsonb := jsonb_build_object(
        'group_name', trim(p_group_name),
        'leader', p_leader,
        'members', p_members,
        'visit_details', p_visit_details
    );

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_payload_hash USING v_canonical_jsonb::text;

    BEGIN
        INSERT INTO public.registration_idempotency (idempotency_key, payload_hash, status)
        VALUES (p_idempotency_key, v_payload_hash, 'IN_FLIGHT');
    EXCEPTION WHEN unique_violation THEN
        SELECT payload_hash, status, cached_response
        INTO v_existing_hash, v_existing_status, v_existing_response
        FROM public.registration_idempotency
        WHERE idempotency_key = p_idempotency_key
        FOR UPDATE;

        IF v_existing_hash IS DISTINCT FROM v_payload_hash THEN
            RAISE EXCEPTION '409 Conflict: Idempotency key reused with mismatched registration payload.'
                USING ERRCODE = '23505';
        END IF;

        IF v_existing_status = 'COMMITTED' THEN
            RETURN v_existing_response;
        ELSE
            RAISE EXCEPTION 'Concurrent registration in flight. Please retry.' USING ERRCODE = '40001';
        END IF;
    END;

    -- 1. Create Group Profile
    LOOP
        EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
        v_business_group_id := 'GRP-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visitor_groups WHERE group_id = v_business_group_id);
    END LOOP;

    INSERT INTO public.visitor_groups (group_id, group_name, organization, total_expected_members, status)
    VALUES (v_business_group_id, trim(p_group_name), trim(p_visit_details->>'company'), (jsonb_array_length(p_members) + 1), 'DRAFT')
    RETURNING id INTO v_group_id;

    -- 2. Leader Registration (Secret is strictly NULL until phone verified via OTP)
    LOOP
        EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
        v_business_visitor_id := 'CPV-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visitors WHERE visitor_id = v_business_visitor_id);
    END LOOP;

    INSERT INTO public.visitors (visitor_id, full_name, phone, email, id_type, id_number, company)
    VALUES (v_business_visitor_id, trim(p_leader->>'full_name'), v_norm_leader_phone, trim(p_leader->>'email'), 'GOVT_ID', 'LEADER_SUBMITTED', trim(p_visit_details->>'company'))
    RETURNING id INTO v_leader_visitor_id;

    UPDATE public.visitor_groups SET leader_id = v_leader_visitor_id WHERE id = v_group_id;

    LOOP
        EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
        v_leader_business_visit_id := 'REC-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visit_records WHERE visit_id = v_leader_business_visit_id);
    END LOOP;

    INSERT INTO public.visit_records (visit_id, visitor_id, group_id, visitor_type, purpose, host_faculty, status, registration_secret_hash)
    VALUES (v_leader_business_visit_id, v_leader_visitor_id, v_group_id, 'GROUP_LEADER', trim(p_visit_details->>'purpose'), trim(p_visit_details->>'host_name'), 'PENDING', NULL)
    RETURNING id INTO v_leader_visit_id;

    INSERT INTO public.visitor_group_members (group_id, visitor_id, is_leader, member_index, verification_status, otp_verified)
    VALUES (v_group_id, v_leader_visitor_id, true, v_member_index, 'PENDING', false);

    -- 3. Loop Members: Create distinct visit_records and invitations with UNIQUE indexes
    FOR v_member IN SELECT * FROM jsonb_to_recordset(p_members) AS x(full_name TEXT, phone TEXT, email TEXT)
    LOOP
        v_member_index := v_member_index + 1;
        v_member_phone := regexp_replace(v_member.phone, '[^\+0-9]', '', 'g');

        LOOP
            EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
            v_business_visitor_id := 'CPV-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
            EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visitors WHERE visitor_id = v_business_visitor_id);
        END LOOP;

        INSERT INTO public.visitors (visitor_id, full_name, phone, email, id_type, id_number, company)
        VALUES (v_business_visitor_id, trim(v_member.full_name), v_member_phone, trim(v_member.email), 'GOVT_ID', 'PENDING_INDIVIDUAL_CLAIM', trim(p_visit_details->>'company'))
        RETURNING id INTO v_member_visitor_id;

        LOOP
            EXECUTE format('SELECT encode(%I.gen_random_bytes(8), ''hex'')', v_digest_schema) INTO v_rand_hex;
            v_business_visit_id := 'REC-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(v_rand_hex);
            EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visit_records WHERE visit_id = v_business_visit_id);
        END LOOP;

        INSERT INTO public.visit_records (visit_id, visitor_id, group_id, visitor_type, purpose, host_faculty, status, registration_secret_hash)
        VALUES (v_business_visit_id, v_member_visitor_id, v_group_id, 'GROUP_MEMBER', trim(p_visit_details->>'purpose'), trim(p_visit_details->>'host_name'), 'PENDING', NULL)
        RETURNING id INTO v_member_visit_id;

        INSERT INTO public.visitor_group_members (group_id, visitor_id, is_leader, member_index, verification_status, otp_verified)
        VALUES (v_group_id, v_member_visitor_id, false, v_member_index, 'PENDING', false);

        -- Serialize invitation creation with concurrent claims/resolutions per phone
        PERFORM pg_catalog.pg_advisory_xact_lock(hashtext('group_invitation:' || v_member_phone));

        -- Expired Unclaimed Invitation Replacement (Requirement 9):
        -- Transition expired active invitations to 'EXPIRED' so uq_active_invitation_group_phone permits replacement
        UPDATE public.group_member_invitations
        SET status = 'EXPIRED'
        WHERE group_id = v_group_id
          AND phone = v_member_phone
          AND status = 'ACTIVE'
          AND expires_at <= pg_catalog.now();

        EXECUTE format('SELECT encode(%I.gen_random_bytes(24), ''hex'')', v_digest_schema) INTO v_rand_hex;
        v_invitation_code := 'cpinv_' || v_rand_hex;
        EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
        INTO v_invitation_hash USING v_invitation_code;

        INSERT INTO public.group_member_invitations (group_id, visit_id, visitor_id, phone, invitation_code_hash, expires_at, status)
        VALUES (v_group_id, v_member_visit_id, v_member_visitor_id, v_member_phone, v_invitation_hash, pg_catalog.now() + INTERVAL '48 hours', 'ACTIVE');
    END LOOP;

    -- Response: ZERO secrets disclosed for leader or members before phone verification
    v_existing_response := jsonb_build_object(
        'success', true,
        'group_id', v_business_group_id,
        'leader_visit_id', v_leader_business_visit_id,
        'total_members', v_member_index,
        'requires_phone_verification', true,
        'message', 'Group registered. Leader and members must verify phone numbers via OTP to claim passes.'
    );

    UPDATE public.registration_idempotency
    SET status = 'COMMITTED', visit_id = v_leader_visit_id, cached_response = v_existing_response
    WHERE idempotency_key = p_idempotency_key;

    RETURN v_existing_response;
END;
$$;
ALTER FUNCTION public.register_visitor_group(UUID, TEXT, JSONB, JSONB, JSONB) OWNER TO campuspass_registration_owner;
REVOKE ALL ON FUNCTION public.register_visitor_group(UUID, TEXT, JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_visitor_group(UUID, TEXT, JSONB, JSONB, JSONB) TO anon, authenticated, service_role;

-- 5.3 Idempotent Active Token Envelope Retrieval (Non-Destructive)
CREATE OR REPLACE FUNCTION public.activate_and_retrieve_checkout_token(
    p_visit_id TEXT,
    p_registration_secret TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_record_id UUID;
    v_visitor_id UUID;
    v_status public.visit_status;
    v_expected_hash TEXT;
    v_input_hash TEXT;
    v_raw_token TEXT;
    v_token_hash TEXT;
    v_expires_at TIMESTAMPTZ;
    v_digest_schema TEXT;
    v_ciphertext BYTEA;
    v_iv BYTEA;
    v_existing_token_id UUID;
    v_existing_token_hash TEXT;
    v_recovered_hash TEXT;
    v_rand_hex TEXT;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_input_hash USING p_registration_secret;

    -- 1. Parent-First Row Lock
    SELECT id, visitor_id, status, registration_secret_hash, active_token_ciphertext, active_token_iv
    INTO v_record_id, v_visitor_id, v_status, v_expected_hash, v_ciphertext, v_iv
    FROM public.visit_records
    WHERE (visit_id = p_visit_id OR id::text = p_visit_id)
    FOR UPDATE;

    IF NOT FOUND OR v_expected_hash IS DISTINCT FROM v_input_hash THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid credentials or visit not found.');
    END IF;

    IF v_status <> 'INSIDE' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit is not in active INSIDE status.');
    END IF;

    -- 2. Non-Destructive Active Token Retrieval (Decrypts existing active token)
    IF v_ciphertext IS NOT NULL AND v_iv IS NOT NULL THEN
        SELECT id, token_hash, expires_at INTO v_existing_token_id, v_existing_token_hash, v_expires_at
        FROM public.visitor_access_tokens
        WHERE visit_id = v_record_id AND is_revoked = false AND expires_at > pg_catalog.now()
        ORDER BY created_at DESC LIMIT 1;

        IF v_existing_token_id IS NOT NULL THEN
            BEGIN
                EXECUTE format('SELECT convert_from(%I.decrypt_iv($1, %I.digest($2, ''sha256''), $3, ''aes-cbc/pad:pkcs''), ''UTF8'')', v_digest_schema, v_digest_schema)
                INTO v_raw_token
                USING v_ciphertext, p_registration_secret, v_iv;

                -- Cryptographic Authenticity Verification: Validate recovered token against stored token_hash
                EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
                INTO v_recovered_hash USING v_raw_token;

                IF v_recovered_hash = v_existing_token_hash THEN
                    RETURN jsonb_build_object(
                        'success', true,
                        'visit_id', p_visit_id,
                        'token', v_raw_token,
                        'expires_at', v_expires_at,
                        'reused_existing', true
                    );
                END IF;
            EXCEPTION WHEN OTHERS THEN
                NULL; -- Bit-flip or padding error: fall through to fresh mint
            END;
        END IF;
    END IF;

    -- 3. Mint Fresh Server-Side Random Token (First activation or expired)
    EXECUTE format('SELECT encode(%I.gen_random_bytes(32), ''hex'')', v_digest_schema) INTO v_rand_hex;
    v_raw_token := 'cptk_live_' || v_rand_hex;
    EXECUTE format('SELECT %I.gen_random_bytes(16)', v_digest_schema) INTO v_iv;
    v_expires_at := pg_catalog.now() + INTERVAL '12 hours';

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_token_hash USING v_raw_token;

    EXECUTE format('SELECT %I.encrypt_iv($1::bytea, %I.digest($2, ''sha256''), $3, ''aes-cbc/pad:pkcs'')', v_digest_schema, v_digest_schema)
    INTO v_ciphertext
    USING v_raw_token, p_registration_secret, v_iv;

    UPDATE public.visitor_access_tokens SET is_revoked = true WHERE visit_id = v_record_id AND is_revoked = false;

    INSERT INTO public.visitor_access_tokens (token_hash, visit_id, visitor_id, expires_at, is_revoked)
    VALUES (v_token_hash, v_record_id, v_visitor_id, v_expires_at, false);

    UPDATE public.visit_records
    SET active_token_ciphertext = v_ciphertext, active_token_iv = v_iv, updated_at = pg_catalog.now()
    WHERE id = v_record_id;

    RETURN jsonb_build_object(
        'success', true,
        'visit_id', p_visit_id,
        'token', v_raw_token,
        'expires_at', v_expires_at,
        'reused_existing', false
    );
END;
$$;
ALTER FUNCTION public.activate_and_retrieve_checkout_token(TEXT, TEXT) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION public.activate_and_retrieve_checkout_token(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.activate_and_retrieve_checkout_token(TEXT, TEXT) TO anon, authenticated, service_role;

-- 5.4 Cross-Port Handoff Request & Recoverable Claim
CREATE OR REPLACE FUNCTION public.request_checkout_handoff(
    p_visit_id TEXT,
    p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_record_id UUID;
    v_visitor_id UUID;
    v_status public.visit_status;
    v_token_id UUID;
    v_token_is_revoked BOOLEAN;
    v_token_expires_at TIMESTAMPTZ;
    v_token_hash TEXT;
    v_raw_ticket TEXT;
    v_ticket_hash TEXT;
    v_rand_hex TEXT;
    v_digest_schema TEXT;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_token_hash USING p_token;

    -- GLOBAL HIERARCHICAL LOCK ORDER (Requirement 5):
    -- Level 1: Parent Visit Record (Locked FIRST)
    SELECT id, visitor_id, status
    INTO v_record_id, v_visitor_id, v_status
    FROM public.visit_records
    WHERE (visit_id = p_visit_id OR id::text = p_visit_id)
    FOR UPDATE;

    IF NOT FOUND OR v_status <> 'INSIDE' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit is not in active INSIDE status.');
    END IF;

    -- Level 4: Child Access Token Row (Locked SECOND under Parent Lock)
    SELECT id, is_revoked, expires_at
    INTO v_token_id, v_token_is_revoked, v_token_expires_at
    FROM public.visitor_access_tokens
    WHERE token_hash = v_token_hash
      AND visit_id = v_record_id
      AND visitor_id = v_visitor_id
    FOR UPDATE;

    IF NOT FOUND OR v_token_is_revoked OR v_token_expires_at <= pg_catalog.now() THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid, revoked, or expired token.');
    END IF;

    EXECUTE format('SELECT encode(%I.gen_random_bytes(32), ''hex'')', v_digest_schema) INTO v_rand_hex;
    v_raw_ticket := 'cptk_ho_' || v_rand_hex;
    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_ticket_hash USING v_raw_ticket;

    INSERT INTO public.checkout_handoff_tickets (visit_id, visitor_id, ticket_hash, expires_at)
    VALUES (v_record_id, v_visitor_id, v_ticket_hash, pg_catalog.now() + INTERVAL '90 seconds');

    RETURN jsonb_build_object(
        'success', true, 
        'ticket', v_raw_ticket, 
        'handoff_ticket_id', v_raw_ticket, 
        'expires_in_seconds', 90
    );
END;
$$;
ALTER FUNCTION public.request_checkout_handoff(TEXT, TEXT) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION public.request_checkout_handoff(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_checkout_handoff(TEXT, TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.claim_checkout_handoff(
    p_ticket TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_ticket_hash TEXT;
    v_ticket_id UUID;
    v_visit_id UUID;
    v_visitor_id UUID;
    v_is_consumed BOOLEAN;
    v_expires_at TIMESTAMPTZ;
    v_raw_token TEXT;
    v_token_hash TEXT;
    v_digest_schema TEXT;
    v_status public.visit_status;
    v_rand_hex TEXT;
    v_reg_secret_hash TEXT;
    v_iv BYTEA;
    v_ciphertext BYTEA;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_ticket_hash USING p_ticket;

    -- Non-locking lookup to resolve target visit entity
    SELECT id, visit_id, visitor_id, is_consumed, expires_at
    INTO v_ticket_id, v_visit_id, v_visitor_id, v_is_consumed, v_expires_at
    FROM public.checkout_handoff_tickets
    WHERE ticket_hash = v_ticket_hash;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid handoff ticket.');
    END IF;

    -- Strict single-use pre-check
    IF v_is_consumed THEN
        RETURN jsonb_build_object('success', false, 'message', 'Handoff ticket has expired or already been consumed.');
    END IF;

    IF pg_catalog.now() > v_expires_at THEN
        RETURN jsonb_build_object('success', false, 'message', 'Handoff ticket has expired.');
    END IF;

    -- GLOBAL HIERARCHICAL LOCK ORDER (Requirement 5):
    -- Level 1: Parent Visit Record (Locked FIRST)
    SELECT status, registration_secret_hash
    INTO v_status, v_reg_secret_hash
    FROM public.visit_records
    WHERE id = v_visit_id
    FOR UPDATE;

    IF NOT FOUND OR v_status <> 'INSIDE' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit is not in active INSIDE status.');
    END IF;

    -- Level 3: Child Handoff Ticket (Locked SECOND under Parent Lock)
    SELECT id, is_consumed, expires_at
    INTO v_ticket_id, v_is_consumed, v_expires_at
    FROM public.checkout_handoff_tickets
    WHERE ticket_hash = v_ticket_hash
    FOR UPDATE;

    IF NOT FOUND OR v_is_consumed OR pg_catalog.now() > v_expires_at THEN
        RETURN jsonb_build_object('success', false, 'message', 'Handoff ticket has expired or already been consumed.');
    END IF;

    -- Issue active checkout token
    EXECUTE format('SELECT encode(%I.gen_random_bytes(32), ''hex'')', v_digest_schema) INTO v_rand_hex;
    v_raw_token := 'cptk_live_' || v_rand_hex;
    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_token_hash USING v_raw_token;

    -- Revoke any prior tokens for this visit
    UPDATE public.visitor_access_tokens SET is_revoked = true WHERE visit_id = v_visit_id AND is_revoked = false;

    -- Insert newly minted active token
    INSERT INTO public.visitor_access_tokens (token_hash, visit_id, visitor_id, expires_at, is_revoked)
    VALUES (v_token_hash, v_visit_id, v_visitor_id, pg_catalog.now() + INTERVAL '12 hours', false);

    -- Synchronize active_token_ciphertext and active_token_iv on visit_records (Requirement 2)
    -- Guarantees that subsequent activate_and_retrieve_checkout_token() decrypts and reuses this token
    IF v_reg_secret_hash IS NOT NULL THEN
        EXECUTE format('SELECT %I.gen_random_bytes(16)', v_digest_schema) INTO v_iv;
        EXECUTE format('SELECT %I.encrypt_iv($1::bytea, decode($2, ''hex''), $3, ''aes-cbc/pad:pkcs'')', v_digest_schema)
        INTO v_ciphertext
        USING v_raw_token, v_reg_secret_hash, v_iv;

        UPDATE public.visit_records
        SET active_token_ciphertext = v_ciphertext,
            active_token_iv = v_iv,
            updated_at = pg_catalog.now()
        WHERE id = v_visit_id;
    END IF;

    -- Mark Consumed (strictly without storing plaintext bearer token in ticket table!)
    UPDATE public.checkout_handoff_tickets
    SET is_consumed = true, consumed_at = pg_catalog.now()
    WHERE id = v_ticket_id;

    RETURN jsonb_build_object('success', true, 'token', v_raw_token, 'visit_id', v_visit_id);
END;
$$;
ALTER FUNCTION public.claim_checkout_handoff(TEXT) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION public.claim_checkout_handoff(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_checkout_handoff(TEXT) TO anon, authenticated, service_role;

-- 5.5 OTP Challenge Recording (Advisory Serialized with Optional Pre-Generated Challenge ID)
CREATE OR REPLACE FUNCTION private.record_otp_challenge(
    p_phone TEXT,
    p_purpose TEXT,
    p_otp_hmac TEXT,
    p_client_ip INET,
    p_challenge_id UUID DEFAULT gen_random_uuid()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_norm_phone TEXT;
    v_recent_requests INT;
    v_challenge_id UUID;
BEGIN
    v_challenge_id := COALESCE(p_challenge_id, gen_random_uuid());
    v_norm_phone := btrim(p_phone);

    -- Strict International E.164 Phone Format Validation (Requirement 7)
    IF v_norm_phone !~ '^\+[1-9][0-9]{9,14}$' THEN
        RAISE EXCEPTION 'Invalid phone number format: %. Phone numbers must be in international E.164 format with country code (e.g., +919876543210 or +12025550123).', p_phone
            USING ERRCODE = '22023';
    END IF;

    IF p_purpose NOT IN ('CHECKOUT_EXIT', 'PASS_RECOVERY', 'GROUP_MEMBER_CLAIM', 'REGISTRATION_ACTIVATION') THEN
        RAISE EXCEPTION 'Invalid OTP challenge purpose.' USING ERRCODE = '22023';
    END IF;

    -- Concurrency-Safe Advisory Serialization per Phone Number
    PERFORM pg_catalog.pg_advisory_xact_lock(hashtext('otp_rate_' || v_norm_phone));

    -- Anti-Flood Limit: Max 3 requests per phone per 15 minutes
    SELECT count(*) INTO v_recent_requests
    FROM public.visitor_otp_verifications
    WHERE phone = v_norm_phone AND created_at > pg_catalog.now() - INTERVAL '15 minutes';

    IF v_recent_requests >= 3 THEN
        RETURN jsonb_build_object('success', false, 'message', 'Too many verification requests. Please wait 15 minutes.');
    END IF;

    -- Cooldown: 60s minimum between requests
    IF EXISTS (
        SELECT 1 FROM public.visitor_otp_verifications
        WHERE phone = v_norm_phone AND created_at > pg_catalog.now() - INTERVAL '60 seconds'
    ) THEN
        RETURN jsonb_build_object('success', false, 'message', 'Please wait 60 seconds before requesting another code.');
    END IF;

    INSERT INTO public.visitor_otp_verifications (challenge_id, phone, purpose, otp_hmac, client_ip, expires_at)
    VALUES (v_challenge_id, v_norm_phone, p_purpose, p_otp_hmac, p_client_ip, pg_catalog.now() + INTERVAL '5 minutes')
    RETURNING challenge_id INTO v_challenge_id;

    RETURN jsonb_build_object('success', true, 'challenge_id', v_challenge_id, 'expires_in_seconds', 300);
END;
$$;
ALTER FUNCTION private.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION private.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) TO service_role;

-- 5.6 OTP Challenge Verification
CREATE OR REPLACE FUNCTION private.verify_otp_challenge(
    p_challenge_id UUID,
    p_phone TEXT,
    p_submitted_hmac TEXT,
    p_client_ip INET
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_stored_hmac TEXT;
    v_attempts INT;
    v_max_attempts INT;
    v_expires_at TIMESTAMPTZ;
    v_purpose TEXT;
    v_grant_id UUID;
    v_norm_phone TEXT;
BEGIN
    v_norm_phone := btrim(p_phone);

    -- Strict International E.164 Phone Format Validation (Requirement 7)
    IF v_norm_phone !~ '^\+[1-9][0-9]{9,14}$' THEN
        RAISE EXCEPTION 'Invalid phone number format: %. Phone numbers must be in international E.164 format with country code (e.g., +919876543210 or +12025550123).', p_phone
            USING ERRCODE = '22023';
    END IF;

    SELECT otp_hmac, attempts_count, max_attempts, expires_at, purpose
    INTO v_stored_hmac, v_attempts, v_max_attempts, v_expires_at, v_purpose
    FROM public.visitor_otp_verifications
    WHERE challenge_id = p_challenge_id 
      AND phone = v_norm_phone 
      AND is_verified = false 
      AND consumed_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid or expired verification challenge.');
    END IF;

    UPDATE public.visitor_otp_verifications
    SET attempts_count = attempts_count + 1
    WHERE challenge_id = p_challenge_id;

    IF v_attempts + 1 > v_max_attempts OR pg_catalog.now() > v_expires_at THEN
        UPDATE public.visitor_otp_verifications SET consumed_at = pg_catalog.now() WHERE challenge_id = p_challenge_id;
        RETURN jsonb_build_object('success', false, 'message', 'Challenge expired or maximum attempts exceeded.');
    END IF;

    IF v_stored_hmac IS DISTINCT FROM p_submitted_hmac THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid verification code.');
    END IF;

    UPDATE public.visitor_otp_verifications
    SET is_verified = true, consumed_at = pg_catalog.now()
    WHERE challenge_id = p_challenge_id;

    INSERT INTO public.visitor_authorization_grants (challenge_id, phone, purpose, expires_at)
    VALUES (p_challenge_id, v_norm_phone, v_purpose, pg_catalog.now() + INTERVAL '5 minutes')
    RETURNING grant_id INTO v_grant_id;

    RETURN jsonb_build_object(
        'success', true, 
        'grant_id', v_grant_id,
        'authorization_grant_id', v_grant_id, 
        'expires_in_seconds', 300
    );
END;
$$;
ALTER FUNCTION private.verify_otp_challenge(UUID, TEXT, TEXT, INET) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION private.verify_otp_challenge(UUID, TEXT, TEXT, INET) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.verify_otp_challenge(UUID, TEXT, TEXT, INET) TO service_role;

-- 5.7 Claim Visit with Authorized Checkout Transition & Re-ordered Consumption
CREATE OR REPLACE FUNCTION private.claim_visit_with_authorization_grant(
    p_grant_id UUID,
    p_visit_id UUID,
    p_required_purpose TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_phone TEXT;
    v_purpose TEXT;
    v_grant_expires TIMESTAMPTZ;
    v_is_consumed BOOLEAN;
    v_visitor_phone TEXT;
    v_visitor_id UUID;
    v_status public.visit_status;
    v_digest_schema TEXT;
    v_new_secret TEXT;
    v_secret_hash TEXT;
BEGIN
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    -- 1. PARENT-FIRST ROW LOCK: Lock and Validate Visit
    SELECT vr.status, vr.visitor_id, v.phone
    INTO v_status, v_visitor_id, v_visitor_phone
    FROM public.visit_records vr
    JOIN public.visitors v ON v.id = vr.visitor_id
    WHERE vr.id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit not found.');
    END IF;

    -- 2. CHILD ROW LOCK: Lock and Validate Grant under Parent Visit Lock
    SELECT phone, purpose, expires_at, is_consumed
    INTO v_phone, v_purpose, v_grant_expires, v_is_consumed
    FROM public.visitor_authorization_grants
    WHERE grant_id = p_grant_id
    FOR UPDATE;

    IF NOT FOUND OR v_is_consumed OR pg_catalog.now() > v_grant_expires THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid, expired, or consumed authorization grant.');
    END IF;

    -- Strict Purpose & Identity Gate
    IF v_purpose IS DISTINCT FROM p_required_purpose THEN
        RETURN jsonb_build_object('success', false, 'message', 'Authorization grant purpose mismatch.');
    END IF;

    IF v_visitor_phone IS DISTINCT FROM v_phone THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit phone number does not match authorization grant.');
    END IF;

    -- 3. Execute Core Business Action Prior to Grant Consumption
    IF p_required_purpose = 'CHECKOUT_EXIT' THEN
        IF v_status <> 'INSIDE' THEN
            RETURN jsonb_build_object('success', false, 'message', 'Visit is not in active INSIDE status.');
        END IF;

        -- Validate authorization grant without mutating visit lifecycle state and WITHOUT
        -- consuming the grant prematurely. The grant is consumed atomically inside public.visitor_checkout().
        -- This guarantees that a failed checkout cannot silently consume a valid authorization grant.
        RETURN jsonb_build_object(
            'success', true,
            'authorized', true,
            'grant_id', p_grant_id,
            'visit_id', p_visit_id,
            'status', v_status,
            'message', 'Phone authorization verified. Authoritative checkout must be executed via public.visitor_checkout().'
        );

    ELSIF p_required_purpose IN ('PASS_RECOVERY', 'REGISTRATION_ACTIVATION') THEN
        EXECUTE format('SELECT encode(%I.gen_random_bytes(32), ''hex'')', v_digest_schema) INTO v_new_secret;
        v_new_secret := 'reg_sec_' || v_new_secret;
        EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
        INTO v_secret_hash USING v_new_secret;

        UPDATE public.visit_records
        SET registration_secret_hash = v_secret_hash, active_token_ciphertext = NULL, active_token_iv = NULL, updated_at = pg_catalog.now()
        WHERE id = p_visit_id;

        UPDATE public.visitor_access_tokens SET is_revoked = true WHERE visit_id = p_visit_id AND is_revoked = false;

        -- Consume grant as final step
        UPDATE public.visitor_authorization_grants SET is_consumed = true, consumed_at = pg_catalog.now() WHERE grant_id = p_grant_id;

        RETURN jsonb_build_object('success', true, 'registration_secret', v_new_secret, 'visit_id', p_visit_id);

    ELSE
        RETURN jsonb_build_object('success', false, 'message', 'Unsupported purpose action.');
    END IF;
END;
$$;
ALTER FUNCTION private.claim_visit_with_authorization_grant(UUID, UUID, TEXT) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION private.claim_visit_with_authorization_grant(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.claim_visit_with_authorization_grant(UUID, UUID, TEXT) TO service_role;

-- 5.8 Group Member Claim with Group Membership & Consent Validation
-- Strictly adheres to Global Hierarchical Lock Order:
-- Level 1: visit_records FOR UPDATE (Locked FIRST)
-- Level 2: visitor_authorization_grants FOR UPDATE (Locked SECOND)
-- Level 3: group_member_invitations FOR UPDATE (Locked THIRD)
CREATE OR REPLACE FUNCTION private.claim_group_member_pass(
    p_grant_id UUID,
    p_visit_id UUID DEFAULT NULL,
    p_consent_accepted BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_grant_phone TEXT;
    v_grant_purpose TEXT;
    v_grant_expires TIMESTAMPTZ;
    v_grant_consumed BOOLEAN;
    v_inv_id UUID;
    v_match_count INT;
    v_reval_count INT;
    v_target_visit_id UUID;
    v_group_id UUID;
    v_visitor_id UUID;
    v_visit_status public.visit_status;
    v_visit_visitor_id UUID;
    v_visit_group_id UUID;
    v_visit_type public.visitor_type;
    v_locked_inv_id UUID;
    v_inv_claimed BOOLEAN;
    v_inv_expires TIMESTAMPTZ;
    v_inv_group_id UUID;
    v_inv_visitor_id UUID;
    v_member_secret TEXT;
    v_secret_hash TEXT;
    v_rand_hex TEXT;
    v_digest_schema TEXT;
BEGIN
    -- 0. Validate Consent
    IF NOT COALESCE(p_consent_accepted, false) THEN
        RETURN jsonb_build_object('success', false, 'message', 'Campus safety consent must be explicitly accepted.');
    END IF;

    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    -- 1. Inspect Authorization Grant Metadata (Non-locking pre-check to resolve verified phone)
    SELECT phone, purpose, expires_at, is_consumed
    INTO v_grant_phone, v_grant_purpose, v_grant_expires, v_grant_consumed
    FROM public.visitor_authorization_grants
    WHERE grant_id = p_grant_id;

    IF NOT FOUND OR v_grant_consumed OR pg_catalog.now() > v_grant_expires THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid, expired, or consumed authorization grant.');
    END IF;

    IF v_grant_purpose <> 'GROUP_MEMBER_CLAIM' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Grant purpose must be GROUP_MEMBER_CLAIM.');
    END IF;

    -- Serialize invitation creation, resolution, and claim per phone via transaction advisory lock
    PERFORM pg_catalog.pg_advisory_xact_lock(hashtext('group_invitation:' || v_grant_phone));

    -- 2. Resolve Candidate Invitation & Target Visit Record
    IF p_visit_id IS NOT NULL THEN
        -- Deterministic Resolution without min() aggregate (Requirement 1)
        SELECT count(*)
        INTO v_match_count
        FROM public.group_member_invitations
        WHERE visit_id = p_visit_id
          AND phone = v_grant_phone
          AND status = 'ACTIVE'
          AND is_claimed = false
          AND expires_at > pg_catalog.now();

        IF v_match_count = 0 THEN
            RETURN jsonb_build_object('success', false, 'message', 'No active unclaimed invitation matches this phone number and visit.');
        END IF;

        SELECT id, group_id, visitor_id
        INTO v_inv_id, v_group_id, v_visitor_id
        FROM public.group_member_invitations
        WHERE visit_id = p_visit_id
          AND phone = v_grant_phone
          AND status = 'ACTIVE'
          AND is_claimed = false
          AND expires_at > pg_catalog.now()
        LIMIT 1;

        v_target_visit_id := p_visit_id;
    ELSE
        -- Ambiguity Rejection: Count active unclaimed invitations matching verified phone (Requirement 1)
        SELECT count(*)
        INTO v_match_count
        FROM public.group_member_invitations
        WHERE phone = v_grant_phone
          AND status = 'ACTIVE'
          AND is_claimed = false
          AND expires_at > pg_catalog.now();

        IF v_match_count = 0 THEN
            RETURN jsonb_build_object('success', false, 'message', 'No active unclaimed invitation matches this phone number.');
        ELSIF v_match_count > 1 THEN
            RETURN jsonb_build_object('success', false, 'message', 'Ambiguous invitations found for this phone number. Please specify visit_id.');
        END IF;

        -- Strictly single matching invitation: deterministic row selection without min() aggregate
        SELECT id, visit_id, group_id, visitor_id
        INTO v_inv_id, v_target_visit_id, v_group_id, v_visitor_id
        FROM public.group_member_invitations
        WHERE phone = v_grant_phone
          AND status = 'ACTIVE'
          AND is_claimed = false
          AND expires_at > pg_catalog.now()
        LIMIT 1;
    END IF;

    -- 3. GLOBAL HIERARCHICAL ROW LOCK ACQUISITION ORDER:
    -- Level 1: Parent Visit Record (Locked FIRST)
    SELECT vr.status, vr.visitor_id, vr.group_id, vr.visitor_type
    INTO v_visit_status, v_visit_visitor_id, v_visit_group_id, v_visit_type
    FROM public.visit_records vr
    WHERE vr.id = v_target_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record not found.');
    END IF;

    -- Valid Visit Lifecycle State & Expected Visitor Type Enforcement (Requirement 6)
    IF v_visit_type IS DISTINCT FROM 'GROUP_MEMBER' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record is not a group member pass.');
    END IF;

    IF v_visit_status NOT IN ('PENDING', 'APPROVED') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record is not in a claimable status (must be PENDING or APPROVED).');
    END IF;

    -- Level 2: Authorization Grant (Locked SECOND under Parent Lock)
    SELECT phone, purpose, expires_at, is_consumed
    INTO v_grant_phone, v_grant_purpose, v_grant_expires, v_grant_consumed
    FROM public.visitor_authorization_grants
    WHERE grant_id = p_grant_id
    FOR UPDATE;

    IF NOT FOUND OR v_grant_consumed OR pg_catalog.now() > v_grant_expires OR v_grant_purpose <> 'GROUP_MEMBER_CLAIM' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invalid, expired, or consumed authorization grant.');
    END IF;

    -- Level 3: Group Member Invitation (Locked THIRD)
    SELECT id, is_claimed, expires_at, group_id, visitor_id
    INTO v_locked_inv_id, v_inv_claimed, v_inv_expires, v_inv_group_id, v_inv_visitor_id
    FROM public.group_member_invitations
    WHERE id = v_inv_id
    FOR UPDATE;

    IF NOT FOUND OR v_inv_claimed OR pg_catalog.now() > v_inv_expires THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invitation has already been claimed or expired.');
    END IF;

    -- 4. Revalidate Ambiguity After Row Lock Acquisition
    IF p_visit_id IS NULL THEN
        SELECT count(*)
        INTO v_reval_count
        FROM public.group_member_invitations
        WHERE phone = v_grant_phone
          AND status = 'ACTIVE'
          AND is_claimed = false
          AND expires_at > pg_catalog.now();

        IF v_reval_count > 1 THEN
            RETURN jsonb_build_object('success', false, 'message', 'Ambiguous invitations found for this phone number. Please specify visit_id.');
        END IF;
    END IF;

    -- 5. Complete Relational Integrity Verification
    IF v_visit_visitor_id IS DISTINCT FROM v_inv_visitor_id OR
       v_visit_group_id IS DISTINCT FROM v_inv_group_id THEN
        RETURN jsonb_build_object('success', false, 'message', 'Invitation records do not match visit and group membership.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.visitor_group_members vgm
        WHERE vgm.group_id = v_inv_group_id AND vgm.visitor_id = v_inv_visitor_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'message', 'Group membership record missing.');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.visitors v
        WHERE v.id = v_inv_visitor_id AND v.phone = v_grant_phone
    ) THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visitor phone mismatch with authorization grant.');
    END IF;

    -- 5. Mint Member Individual Registration Secret (Dynamic pgcrypto)
    EXECUTE format('SELECT encode(%I.gen_random_bytes(32), ''hex'')', v_digest_schema) INTO v_rand_hex;
    v_member_secret := 'reg_sec_' || v_rand_hex;

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_secret_hash USING v_member_secret;

    -- 6. Atomic State Mutations
    UPDATE public.group_member_invitations
    SET status = 'CLAIMED',
        is_claimed = true,
        claimed_at = pg_catalog.now(),
        consent_recorded = true,
        consent_timestamp = pg_catalog.now()
    WHERE id = v_inv_id;

    UPDATE public.visitor_group_members
    SET verification_status = 'VERIFIED', otp_verified = true
    WHERE group_id = v_inv_group_id AND visitor_id = v_inv_visitor_id;

    UPDATE public.visit_records
    SET registration_secret_hash = v_secret_hash, updated_at = pg_catalog.now()
    WHERE id = v_target_visit_id;

    -- 7. Consume Grant as Final Step
    UPDATE public.visitor_authorization_grants
    SET is_consumed = true, consumed_at = pg_catalog.now()
    WHERE grant_id = p_grant_id;

    RETURN jsonb_build_object(
        'success', true,
        'visit_id', v_target_visit_id,
        'registration_secret', v_member_secret,
        'message', 'Member pass claimed successfully.'
    );
END;
$$;
ALTER FUNCTION private.claim_group_member_pass(UUID, UUID, BOOLEAN) OWNER TO campuspass_registration_owner;
REVOKE ALL ON FUNCTION private.claim_group_member_pass(UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.claim_group_member_pass(UUID, UUID, BOOLEAN) TO service_role;

-- -----------------------------------------------------------------------------
-- 5.9 SECURE PUBLIC RPC WRAPPERS (POSTGREST SERVICE-ROLE PROTECTED)
-- PostgREST exposes the public schema. These wrappers permit Edge Functions
-- using supabase.rpc() to invoke private procedures while strictly checking
-- request.jwt.claim.role = 'service_role'. Anon and authenticated clients are blocked.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_otp_challenge(
    p_phone TEXT,
    p_purpose TEXT,
    p_otp_hmac TEXT,
    p_client_ip INET,
    p_challenge_id UUID DEFAULT gen_random_uuid()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
        RAISE EXCEPTION 'PERMISSION DENIED: This procedure can only be executed via the trusted service-role boundary.'
            USING ERRCODE = '42501';
    END IF;
    RETURN private.record_otp_challenge(p_phone, p_purpose, p_otp_hmac, p_client_ip, p_challenge_id);
END;
$$;
ALTER FUNCTION public.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION public.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.verify_otp_challenge(
    p_challenge_id UUID,
    p_phone TEXT,
    p_submitted_hmac TEXT,
    p_client_ip INET
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
        RAISE EXCEPTION 'PERMISSION DENIED: This procedure can only be executed via the trusted service-role boundary.'
            USING ERRCODE = '42501';
    END IF;
    RETURN private.verify_otp_challenge(p_challenge_id, p_phone, p_submitted_hmac, p_client_ip);
END;
$$;
ALTER FUNCTION public.verify_otp_challenge(UUID, TEXT, TEXT, INET) OWNER TO campuspass_checkout_owner;
REVOKE ALL ON FUNCTION public.verify_otp_challenge(UUID, TEXT, TEXT, INET) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_otp_challenge(UUID, TEXT, TEXT, INET) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.claim_group_member_pass(
    p_grant_id UUID,
    p_visit_id UUID DEFAULT NULL,
    p_consent_accepted BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
        RAISE EXCEPTION 'PERMISSION DENIED: This procedure can only be executed via the trusted service-role boundary.'
            USING ERRCODE = '42501';
    END IF;
    RETURN private.claim_group_member_pass(p_grant_id, p_visit_id, p_consent_accepted);
END;
$$;
ALTER FUNCTION public.claim_group_member_pass(UUID, UUID, BOOLEAN) OWNER TO campuspass_registration_owner;
REVOKE ALL ON FUNCTION public.claim_group_member_pass(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_group_member_pass(UUID, UUID, BOOLEAN) TO anon, authenticated, service_role;

COMMIT;
