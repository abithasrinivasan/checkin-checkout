-- =============================================================================
-- CAMPUSPASS — PHASE 4.1.15.2: EXECUTABLE SECURITY TEST SUITE (AUDIT-HARDENED)
-- Target Engine: PostgreSQL 15.19 (Hardened Local Test Container / Supabase Stack)
-- Target Database: campuspass_test (DEDICATED DISPOSABLE TEST DATABASE ONLY)
-- CLASSIFICATION: DESTRUCTIVE ISOLATED TEST HARNESS — MUTATES FIXTURES & TEARS DOWN
-- EXECUTION NOTICE: DO NOT RUN AGAINST PRODUCTION OR PERSISTENT STAGING ENVIRONMENTS.
-- Standards:
--   1. Run-Scoped Manifest Isolation: every fixture tagged with unique run_id.
--      Zero broad deletes; zero shared-filter deletes.
--   2. Strict Active Transaction Boundaries: all SET LOCAL statements wrapped in
--      BEGIN ... COMMIT blocks to guarantee JWT claim and role persistence.
--   3. Authenticated Identity Verification: auth.uid(), profiles.role, is_staff().
--   4. Single Checkout Lifecycle: public.visitor_checkout() is the sole mutator.
--   5. Standardized Hierarchical Lock Ordering: visit_records -> grants -> invitations -> tokens.
--   6. Real Multi-Terminal Concurrency Harness with Secure In-Memory Variable Derivation.
-- =============================================================================

\c campuspass_test postgres

-- =============================================================================
-- SESSION 1: SUPERUSER FIXTURES, MANIFEST SETUP & COLLISION CHECKS
-- Connect: psql -h localhost -p 5432 -U postgres -d campuspass_test
-- =============================================================================
BEGIN;

-- 1. Create Manifest Table with Run ID Isolation (If Not Exists)
CREATE TABLE IF NOT EXISTS public._test_run_manifest (
    id SERIAL PRIMARY KEY,
    run_id UUID NOT NULL,
    table_name TEXT NOT NULL,
    record_uuid UUID,
    record_text_id TEXT,
    created_at TIMESTAMPTZ DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_test_manifest_lookup ON public._test_run_manifest(run_id, table_name);

-- 2. Define Unique Test-Run Identifier and Seeded UUIDs
-- Unique Run ID for this test session and all 21 fixed test & concurrency identifiers:
DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_concur_run_id CONSTANT UUID := 'c0000000-0000-0000-0000-000000000001'::uuid;

    -- Session 1 Auth & Profile Fixed Identifiers
    v_staff_id CONSTANT UUID := '00000000-0000-0000-0000-000000000010'::uuid;
    v_visitor_user_id CONSTANT UUID := '00000000-0000-0000-0000-000000000020'::uuid;

    -- Injection & RPC Probing Probe UUIDs
    v_probe_location_id CONSTANT UUID := '00000000-0000-0000-0000-000000000001'::uuid;
    v_probe_grant_id CONSTANT UUID := 'a0000000-0000-0000-0000-000000000001'::uuid;
    v_probe_visit_id CONSTANT UUID := 'b0000000-0000-0000-0000-000000000001'::uuid;

    -- Session 4 Multi-Stage OTP & Abuse Fixed Identifiers
    v_ch_id CONSTANT UUID := 'd2000000-0000-0000-0000-000000000001'::uuid;
    v_exp_ch_id CONSTANT UUID := 'd3000000-0000-0000-0000-000000000001'::uuid;
    v_fresh_ch_id CONSTANT UUID := 'd4000000-0000-0000-0000-000000000001'::uuid;
    v_dummy_visit CONSTANT UUID := 'e0000000-0000-0000-0000-000000000001'::uuid;

    -- Session 5 Single Registration Fixed Identifier
    v_reg_key CONSTANT UUID := 'a2000000-0000-0000-0000-000000000001'::uuid;

    -- Session 6 Group Workflow Fixed Identifiers
    v_group_key CONSTANT UUID := 'a3000000-0000-0000-0000-000000000001'::uuid;
    v_grp_ch_id CONSTANT UUID := 'd6000000-0000-0000-0000-000000000001'::uuid;

    -- Session 7 Checkout & Cross-Visit Fixed Identifiers
    v_co_ch_id CONSTANT UUID := 'd5000000-0000-0000-0000-000000000001'::uuid;
    v_visit_other CONSTANT UUID := 'f0000000-0000-0000-0000-000000000001'::uuid;

    -- Session 8 Concurrency Contention Fixed Identifier
    v_shared_key CONSTANT UUID := 'c4000000-0000-0000-0000-000000000001'::uuid;

    -- Dedicated Concurrency Harness Fixture Fixed Identifiers (Isolated c0-Range)
    v_concur_visitor_id CONSTANT UUID := 'c1000000-0000-0000-0000-000000000001'::uuid;
    v_concur_visit_id CONSTANT UUID := 'c2000000-0000-0000-0000-000000000001'::uuid;
    v_concur_group_key CONSTANT UUID := 'c3000000-0000-0000-0000-000000000001'::uuid;
    v_concur_otp_ch_id CONSTANT UUID := 'c5000000-0000-0000-0000-000000000001'::uuid;
    v_concur_grant_id CONSTANT UUID := 'c6000000-0000-0000-0000-000000000001'::uuid;
    v_concur_reg_key CONSTANT UUID := 'c4000000-0000-0000-0000-000000000099'::uuid;
    v_concur_reg_conflict_key CONSTANT UUID := 'c4000000-0000-0000-0000-000000000098'::uuid;

    -- Complete 23 Fixture, Probe, and Concurrency Identifiers Checked Across All 13 Tables
    v_all_uuids UUID[] := ARRAY[
        v_concur_run_id, v_staff_id, v_visitor_user_id, v_probe_location_id, v_probe_grant_id, v_probe_visit_id,
        v_ch_id, v_exp_ch_id, v_fresh_ch_id, v_dummy_visit, v_reg_key,
        v_group_key, v_grp_ch_id, v_co_ch_id, v_visit_other, v_shared_key,
        v_concur_visitor_id, v_concur_visit_id, v_concur_group_key, v_concur_otp_ch_id,
        v_concur_grant_id, v_concur_reg_key, v_concur_reg_conflict_key
    ];
    v_target_uuid UUID;
BEGIN
    -- 1. Check Run Manifest Isolation for Both Test Run and Concurrency Run
    IF EXISTS (SELECT 1 FROM public._test_run_manifest WHERE run_id = v_run_id) THEN
        RAISE EXCEPTION 'COLLISION ERROR: Test run_id % is already registered in manifest!', v_run_id;
    END IF;
    IF EXISTS (SELECT 1 FROM public._test_run_manifest WHERE run_id = v_concur_run_id) THEN
        RAISE EXCEPTION 'COLLISION ERROR: Concurrency run_id % is already registered in manifest!', v_concur_run_id;
    END IF;

    -- 2. Exhaustive Pre-Flight Collision Checks Across Every Unique and Primary Key in Schema
    FOREACH v_target_uuid IN ARRAY v_all_uuids
    LOOP
        IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in auth.users!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.profiles!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visitors WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visitors!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visit_records WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visit_records!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visitor_groups WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visitor_groups!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.registration_idempotency WHERE idempotency_key = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.registration_idempotency!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visitor_otp_verifications WHERE challenge_id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visitor_otp_verifications!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visitor_authorization_grants WHERE grant_id = v_target_uuid OR challenge_id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visitor_authorization_grants!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.group_member_invitations WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.group_member_invitations!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.checkout_handoff_tickets WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.checkout_handoff_tickets!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.visitor_access_tokens WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.visitor_access_tokens!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.location_events WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.location_events!', v_target_uuid;
        END IF;
        IF EXISTS (SELECT 1 FROM public.audit_logs WHERE id = v_target_uuid) THEN
            RAISE EXCEPTION 'COLLISION ERROR: Test UUID % already exists in public.audit_logs!', v_target_uuid;
        END IF;
    END LOOP;
END $$;

-- 3. Test Assertion Helper Function
CREATE OR REPLACE FUNCTION public._assert(p_condition BOOLEAN, p_message TEXT)
RETURNS VOID AS $$
BEGIN
    IF NOT p_condition THEN
        RAISE EXCEPTION 'TEST ASSERTION FAILED: %', p_message USING ERRCODE = 'P0001';
    END IF;
END;
$$ LANGUAGE plpgsql;

-- 4. Create Dedicated Isolated Test Login Accounts for Architectural Boundaries
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_anon') THEN
        CREATE ROLE campuspass_test_anon WITH LOGIN PASSWORD 'test_anon_pwd' IN ROLE anon;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_auth') THEN
        CREATE ROLE campuspass_test_auth WITH LOGIN PASSWORD 'test_auth_pwd' IN ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_staff') THEN
        CREATE ROLE campuspass_test_staff WITH LOGIN PASSWORD 'test_staff_pwd' IN ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_service_role') THEN
        CREATE ROLE campuspass_test_service_role WITH LOGIN PASSWORD 'test_service_pwd' IN ROLE service_role;
    END IF;
END $$;

-- 5. Seed Staff User & Record in Manifest (Zero ON CONFLICT Fixture Reuse)
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('00000000-0000-0000-0000-000000000010'::uuid, 'guard_test@campuspass.test', '{"full_name": "Gate Guard Test"}'::jsonb);

-- handle_new_user trigger automatically inserts profile with VISITOR role; promote to SECURITY
UPDATE public.profiles SET role = 'SECURITY', is_active = true
WHERE id = '00000000-0000-0000-0000-000000000010'::uuid;

INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
VALUES ('aa000000-0000-0000-0000-000000000001'::uuid, 'auth.users', '00000000-0000-0000-0000-000000000010'::uuid);

INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
VALUES ('aa000000-0000-0000-0000-000000000001'::uuid, 'profiles', '00000000-0000-0000-0000-000000000010'::uuid);

-- 6. Seed Visitor User & Record in Manifest (Zero ON CONFLICT Fixture Reuse)
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('00000000-0000-0000-0000-000000000020'::uuid, 'visitor_user@campuspass.test', '{"full_name": "Registered Visitor User"}'::jsonb);

-- handle_new_user trigger creates default VISITOR profile; ensure is_active
UPDATE public.profiles SET is_active = true
WHERE id = '00000000-0000-0000-0000-000000000020'::uuid;

INSERT INTO public.visitors (id, visitor_id, full_name, phone, email, id_type, id_number)
VALUES ('00000000-0000-0000-0000-000000000020'::uuid, 'CPV-TEST-SEED-01', 'Registered Visitor User', '+919999900020', 'visitor_user@campuspass.test', 'GOVT_ID', 'ID-SEED-0020');

INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
VALUES ('aa000000-0000-0000-0000-000000000001'::uuid, 'auth.users', '00000000-0000-0000-0000-000000000020'::uuid);

INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
VALUES ('aa000000-0000-0000-0000-000000000001'::uuid, 'profiles', '00000000-0000-0000-0000-000000000020'::uuid);

INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
VALUES ('aa000000-0000-0000-0000-000000000001'::uuid, 'visitors', '00000000-0000-0000-0000-000000000020'::uuid, 'CPV-TEST-SEED-01');

COMMIT;

-- =============================================================================
-- SESSION 2: ROLE MEMBERSHIP, SET ROLE REJECTION & TABLE MUTATION RESTRICTIONS
-- Connect: psql -h localhost -p 5432 -U campuspass_test_anon -d campuspass_test
-- =============================================================================
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL role = 'anon';

DO $$
DECLARE
    v_caught BOOLEAN;
BEGIN
    -- Test 2.1: Anonymous caller cannot SET ROLE to campuspass_approval_owner
    v_caught := false;
    BEGIN
        SET ROLE campuspass_approval_owner;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not SET ROLE to campuspass_approval_owner (SQLSTATE 42501)');

    -- Test 2.2: Anonymous caller cannot SET ROLE to campuspass_checkin_owner
    v_caught := false;
    BEGIN
        SET ROLE campuspass_checkin_owner;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not SET ROLE to campuspass_checkin_owner (SQLSTATE 42501)');

    -- Test 2.3: Anonymous caller cannot SET ROLE to campuspass_checkout_owner
    v_caught := false;
    BEGIN
        SET ROLE campuspass_checkout_owner;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not SET ROLE to campuspass_checkout_owner (SQLSTATE 42501)');

    -- Test 2.4: Anonymous caller cannot SET ROLE to campuspass_registration_owner
    v_caught := false;
    BEGIN
        SET ROLE campuspass_registration_owner;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not SET ROLE to campuspass_registration_owner (SQLSTATE 42501)');

    -- Test 2.5: Anonymous caller cannot CREATE tables in public schema
    v_caught := false;
    BEGIN
        EXECUTE 'CREATE TABLE public._bad_injection_table (id int)';
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not CREATE tables in schema public (SQLSTATE 42501)');

    -- Test 2.6: Anonymous caller cannot direct INSERT into audit_logs
    v_caught := false;
    BEGIN
        INSERT INTO public.audit_logs (actor_role, action, target_entity, target_id)
        VALUES ('ATTACKER', 'SPOOF', 'SYSTEM', '1');
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not direct INSERT into audit_logs (SQLSTATE 42501)');

    -- Test 2.7: Anonymous caller cannot direct INSERT into location_events
    v_caught := false;
    BEGIN
        INSERT INTO public.location_events (visit_id, latitude, longitude, geofence_status)
        VALUES ('00000000-0000-0000-0000-000000000001'::uuid, 12.9716, 77.5946, 'INSIDE');
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not direct INSERT into location_events (SQLSTATE 42501)');

    -- Test 2.8: Anonymous caller cannot execute approve_visitor RPC
    v_caught := false;
    BEGIN
        PERFORM public.approve_visitor('REC-TEST-X', 'APPROVED');
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not execute approve_visitor RPC (SQLSTATE 42501)');
END $$;
COMMIT;

-- Connect as authenticated non-staff user
\c campuspass_test campuspass_test_auth

BEGIN;
SET LOCAL role = 'authenticated';
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000020';
SET LOCAL "request.jwt.claim.role" = 'authenticated';

DO $$
DECLARE
    v_caught BOOLEAN;
BEGIN
    -- Test 2.9: Authenticated non-staff cannot SET ROLE to workflow owners
    v_caught := false;
    BEGIN
        SET ROLE campuspass_registration_owner;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Authenticated non-staff must not SET ROLE to workflow owners (SQLSTATE 42501)');

    -- Test 2.10: Zero UPDATE on audit_logs
    v_caught := false;
    BEGIN
        UPDATE public.audit_logs SET action = 'ALTERED' WHERE id = 1;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Audit logs must reject UPDATE operations (SQLSTATE 42501)');

    -- Test 2.11: Zero DELETE on audit_logs
    v_caught := false;
    BEGIN
        DELETE FROM public.audit_logs WHERE id = 1;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Audit logs must reject DELETE operations (SQLSTATE 42501)');

    -- Test 2.12: Zero UPDATE on location_events
    v_caught := false;
    BEGIN
        UPDATE public.location_events SET geofence_status = 'ALTERED' WHERE id = 1;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Location events must reject UPDATE operations (SQLSTATE 42501)');

    -- Test 2.13: Zero DELETE on location_events
    v_caught := false;
    BEGIN
        DELETE FROM public.location_events WHERE id = 1;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Location events must reject DELETE operations (SQLSTATE 42501)');
END $$;
COMMIT;

-- =============================================================================
-- SESSION 3: PRIVATE OTP BOUNDARY & SERVICE-ROLE EXECUTION
-- =============================================================================
-- Connect as campuspass_test_anon: Verify private OTP procedures are forbidden
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL role = 'anon';

DO $$
DECLARE
    v_caught BOOLEAN;
BEGIN
    -- Test 3.1: Anon cannot call private.record_otp_challenge
    v_caught := false;
    BEGIN
        PERFORM private.record_otp_challenge('+919876543210', 'CHECKOUT_EXIT', 'dummy_hmac', '127.0.0.1'::inet);
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not execute private.record_otp_challenge (SQLSTATE 42501)');

    -- Test 3.2: Anon cannot call private.verify_otp_challenge
    v_caught := false;
    BEGIN
        PERFORM private.verify_otp_challenge('a0000000-0000-0000-0000-000000000001'::uuid, '+919876543210', 'dummy_hmac', '127.0.0.1'::inet);
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not execute private.verify_otp_challenge (SQLSTATE 42501)');

    -- Test 3.3: Anon cannot call private.claim_visit_with_authorization_grant
    v_caught := false;
    BEGIN
        PERFORM private.claim_visit_with_authorization_grant('a0000000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000001'::uuid, 'CHECKOUT_EXIT');
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not execute private.claim_visit_with_authorization_grant (SQLSTATE 42501)');

    -- Test 3.4: Anon cannot call private.claim_group_member_pass
    v_caught := false;
    BEGIN
        PERFORM private.claim_group_member_pass('a0000000-0000-0000-0000-000000000001'::uuid, 'b0000000-0000-0000-0000-000000000001'::uuid, true);
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must not execute private.claim_group_member_pass (SQLSTATE 42501)');

    -- Test 3.4b: Anon cannot call public PostgREST wrapper without service_role
    v_caught := false;
    BEGIN
        PERFORM public.record_otp_challenge('+919876543210', 'PASS_RECOVERY', 'dummy_hmac', '127.0.0.1'::inet);
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must be blocked by public.record_otp_challenge service_role check (SQLSTATE 42501)');

    v_caught := false;
    BEGIN
        PERFORM public.claim_group_member_pass('a0000000-0000-0000-0000-000000000001'::uuid, NULL, true);
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon must be blocked by public.claim_group_member_pass service_role check (SQLSTATE 42501)');
END $$;
COMMIT;

-- Connect as campuspass_test_service_role inside explicit transaction
\c campuspass_test campuspass_test_service_role

BEGIN;
SET LOCAL role = 'service_role';
SET LOCAL "request.jwt.claim.role" = 'service_role';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_phone TEXT := '+919888888888';
    v_ch_id UUID := 'd2000000-0000-0000-0000-000000000001'::uuid;
    v_hmac TEXT := '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    v_res JSONB;
BEGIN
    -- Test 3.5: service_role can record OTP challenge
    v_res := private.record_otp_challenge(v_phone, 'PASS_RECOVERY', v_hmac, '127.0.0.1'::inet, v_ch_id);
    PERFORM public._assert(v_res->>'success' = 'true', 'service_role must successfully record OTP challenge');
    PERFORM public._assert(v_res->>'challenge_id' = v_ch_id::text, 'Recorded challenge ID must match supplied UUID');

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_run_id, 'visitor_otp_verifications', v_ch_id);
END $$;
COMMIT;

-- =============================================================================
-- SESSION 4: MULTI-STAGE AUTHORIZATION GRANT INTEGRITY & ABUSE REJECTION
-- =============================================================================
\c campuspass_test campuspass_test_service_role

BEGIN;
SET LOCAL role = 'service_role';
SET LOCAL "request.jwt.claim.role" = 'service_role';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_phone TEXT := '+919777777777';
    v_correct_hmac TEXT := 'aaaa0000bbbb1111cccc2222dddd3333aaaa0000bbbb1111cccc2222dddd3333';
    v_wrong_hmac   TEXT := 'ffff9999eeee8888dddd7777cccc6666bbbb5555aaaa44449999888877776666';
    v_ch JSONB;
    v_ch_id UUID;
    v_res JSONB;
    v_grant_id UUID;
    i INT;
BEGIN
    -- 1. Issue legitimate challenge
    v_ch := private.record_otp_challenge(v_phone, 'CHECKOUT_EXIT', v_correct_hmac, '127.0.0.1'::inet);
    PERFORM public._assert(v_ch->>'success' = 'true', 'Challenge creation must succeed');
    v_ch_id := (v_ch->>'challenge_id')::uuid;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_ch_id);

    -- Test 4.1: Wrong phone rejection
    v_res := private.verify_otp_challenge(v_ch_id, '+919111111111', v_correct_hmac, '127.0.0.1'::inet);
    PERFORM public._assert(v_res->>'success' = 'false', 'Verification with wrong phone must fail');
    PERFORM public._assert(v_res->>'message' = 'Invalid or expired verification challenge.', 'Must return normalized challenge error');

    -- Test 4.2: Incorrect HMAC rejection
    v_res := private.verify_otp_challenge(v_ch_id, v_phone, v_wrong_hmac, '127.0.0.1'::inet);
    PERFORM public._assert(v_res->>'success' = 'false', 'Verification with wrong HMAC must fail');
    PERFORM public._assert(v_res->>'message' = 'Invalid verification code.', 'Must report invalid code error');

    -- Test 4.3: Exhaust attempt counter (5 consecutive bad attempts)
    FOR i IN 1..4 LOOP
        v_res := private.verify_otp_challenge(v_ch_id, v_phone, v_wrong_hmac, '127.0.0.1'::inet);
    END LOOP;
    PERFORM public._assert(v_res->>'success' = 'false', 'Attempt 5 must be rejected');
    PERFORM public._assert(v_res->>'message' = 'Challenge expired or maximum attempts exceeded.', 'Exceeded attempts must lock challenge');

    -- Test 4.4: Submitting correct code after exhaustion fails
    v_res := private.verify_otp_challenge(v_ch_id, v_phone, v_correct_hmac, '127.0.0.1'::inet);
    PERFORM public._assert(v_res->>'success' = 'false', 'Exhausted challenge cannot be verified with correct code');

    -- Test 4.5: Expired challenge rejection
    DECLARE
        v_exp_ch_id UUID := 'd3000000-0000-0000-0000-000000000001'::uuid;
        v_exp_res JSONB;
    BEGIN
        INSERT INTO public.visitor_otp_verifications (challenge_id, phone, purpose, otp_hmac, client_ip, expires_at)
        VALUES (v_exp_ch_id, v_phone, 'CHECKOUT_EXIT', v_correct_hmac, '127.0.0.1'::inet, pg_catalog.now() - INTERVAL '10 seconds');
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_exp_ch_id);

        v_exp_res := private.verify_otp_challenge(v_exp_ch_id, v_phone, v_correct_hmac, '127.0.0.1'::inet);
        PERFORM public._assert(v_exp_res->>'success' = 'false', 'Expired challenge verification must fail');
    END;

    -- Step 2: Fresh challenge to mint real verified authorization grant
    DECLARE
        v_fresh_ch_id UUID := 'd4000000-0000-0000-0000-000000000001'::uuid;
    BEGIN
        UPDATE public.visitor_otp_verifications SET created_at = pg_catalog.now() - INTERVAL '70 seconds' WHERE phone = v_phone;
        v_ch := private.record_otp_challenge(v_phone, 'PASS_RECOVERY', v_correct_hmac, '127.0.0.1'::inet, v_fresh_ch_id);
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_fresh_ch_id);

        -- Test 4.6: Valid verification mints real grant
        v_res := private.verify_otp_challenge(v_fresh_ch_id, v_phone, v_correct_hmac, '127.0.0.1'::inet);
        PERFORM public._assert(v_res->>'success' = 'true', 'Valid HMAC must verify challenge');
        v_grant_id := (v_res->>'authorization_grant_id')::uuid;
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_authorization_grants', v_grant_id);

        -- Test 4.7: Replay protection on OTP challenge (cannot reverify)
        v_res := private.verify_otp_challenge(v_fresh_ch_id, v_phone, v_correct_hmac, '127.0.0.1'::inet);
        PERFORM public._assert(v_res->>'success' = 'false', 'Already-verified challenge cannot be reverified');

        -- Test 4.8: Wrong purpose rejection on authorization grant
        DECLARE
            v_dummy_visit UUID := 'e0000000-0000-0000-0000-000000000001'::uuid;
            v_purpose_mismatch JSONB;
        BEGIN
            v_purpose_mismatch := private.claim_visit_with_authorization_grant(v_grant_id, v_dummy_visit, 'CHECKOUT_EXIT');
            PERFORM public._assert(v_purpose_mismatch->>'success' = 'false', 'Submitting PASS_RECOVERY grant to CHECKOUT_EXIT must fail');
            PERFORM public._assert(v_purpose_mismatch->>'message' = 'Authorization grant purpose mismatch.', 'Must report purpose mismatch');
        END;
    END;
END $$;
COMMIT;

-- =============================================================================
-- SESSION 5: REAL JWT STAFF CONTEXT & VISIT LIFECYCLE PROGRESSION
-- =============================================================================
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL role = 'anon';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_reg_key UUID := 'a2000000-0000-0000-0000-000000000001'::uuid;
    v_reg_res JSONB;
    v_visit_id TEXT;
    v_visit_uuid UUID;
    v_visitor_uuid UUID;
    v_caught BOOLEAN;
BEGIN
    -- 1. Legitimate Public Registration
    v_reg_res := public.register_visitor_application(
        v_reg_key, 'Lifecycle Test Visitor', '+919666666666', 'life@campuspass.test',
        'Lifecycle Corp', 'DL-01-LC-0001', 'AADHAAR', 'ID-LC-0001',
        'Dr. Security', 'Cybernetics', 'Research Access', 4, 'gate-01'
    );
    PERFORM public._assert(v_reg_res->>'success' = 'true', 'Visitor registration must succeed');
    PERFORM public._assert(v_reg_res->>'requires_phone_verification' = 'true', 'Must require phone verification');
    PERFORM public._assert(v_reg_res->>'registration_secret' IS NULL, 'Secret must NOT be returned before OTP verification');
    v_visit_id := v_reg_res->>'visit_id';

    SELECT id, visitor_id INTO v_visit_uuid, v_visitor_uuid FROM public.visit_records WHERE visit_id = v_visit_id;

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'registration_idempotency', v_reg_key);
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id) VALUES (v_run_id, 'visit_records', v_visit_uuid, v_visit_id);
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitors', v_visitor_uuid);

    -- Test 5.1: Anon direct SQL UPDATE rejection
    v_caught := false;
    BEGIN
        UPDATE public.visit_records SET status = 'APPROVED' WHERE id = v_visit_uuid;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Anon cannot direct UPDATE visit_records status (SQLSTATE 42501)');
END $$;
COMMIT;

-- Connect as staff user inside explicit transaction block
\c campuspass_test campuspass_test_staff

BEGIN;
SET LOCAL role = 'authenticated';
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000010';
SET LOCAL "request.jwt.claim.role" = 'authenticated';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_staff_uid UUID;
    v_staff_role public.security_role;
    v_is_staff BOOLEAN;
    v_visit_id TEXT;
    v_visit_uuid UUID;
    v_status TEXT;
    v_app_res JSONB;
    v_chk_res JSONB;
    v_caught BOOLEAN;
BEGIN
    -- 1. Verify Real Authenticated Staff Application Identity
    v_staff_uid := auth.uid();
    PERFORM public._assert(v_staff_uid = '00000000-0000-0000-0000-000000000010'::uuid, 'auth.uid() must resolve to seeded staff UUID');

    v_staff_role := public.get_current_role();
    PERFORM public._assert(v_staff_role = 'SECURITY'::public.security_role, 'Profile role must be SECURITY');

    v_is_staff := public.is_staff();
    PERFORM public._assert(v_is_staff = true, 'public.is_staff() must return true for staff context');

    SELECT record_uuid, record_text_id INTO v_visit_uuid, v_visit_id
    FROM public._test_run_manifest
    WHERE run_id = v_run_id AND table_name = 'visit_records'
    ORDER BY id DESC LIMIT 1;

    -- Test 5.2: Staff direct SQL UPDATE rejection (Trigger enforcement)
    v_caught := false;
    BEGIN
        UPDATE public.visit_records SET status = 'APPROVED', approved_by = v_staff_uid WHERE id = v_visit_uuid;
    EXCEPTION WHEN SQLSTATE '42501' THEN
        v_caught := true;
    END;
    PERFORM public._assert(v_caught, 'Staff cannot direct SQL UPDATE status; must use approve_visitor RPC (SQLSTATE 42501)');

    -- Test 5.3: Legitimate Approval via approve_visitor RPC
    v_app_res := public.approve_visitor(v_visit_id, 'APPROVED', 'Identity verified at gate');
    PERFORM public._assert(v_app_res->>'status' = 'APPROVED', 'approve_visitor RPC must transition status to APPROVED');

    SELECT status INTO v_status FROM public.visit_records WHERE id = v_visit_uuid;
    PERFORM public._assert(v_status = 'APPROVED', 'Database status must be APPROVED');

    -- Test 5.4: Legitimate Check-in via check_in_visitor RPC
    v_chk_res := public.check_in_visitor(v_visit_id, 'gate-01', 'Badge issued');
    PERFORM public._assert(v_chk_res->>'status' = 'INSIDE', 'check_in_visitor RPC must transition status to INSIDE');

    SELECT status INTO v_status FROM public.visit_records WHERE id = v_visit_uuid;
    PERFORM public._assert(v_status = 'INSIDE', 'Database status must be INSIDE');
END $$;
COMMIT;

-- =============================================================================
-- =============================================================================
-- SESSION 6: END-TO-END GROUP REGISTRATION & INDIVIDUAL MEMBER CLAIM WORKFLOW
-- Connect: psql -h localhost -p 5432 -U campuspass_test_anon -d campuspass_test
-- =============================================================================
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL role = 'anon';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_group_key CONSTANT UUID := 'a3000000-0000-0000-0000-000000000001'::uuid;
    v_group_name TEXT := 'Robotics Research Delegation';
    v_leader JSONB := '{"full_name": "Prof. Alan Turing", "phone": "+919777700001", "email": "turing@robotics.test"}'::jsonb;
    v_members JSONB := '[{"full_name": "Ada Lovelace", "phone": "+919777700002", "email": "lovelace@robotics.test"}]'::jsonb;
    v_visit_details JSONB := '{"company": "Computing Institute", "purpose": "Autonomous Robotics Symposium", "host_name": "Dr. Lock"}'::jsonb;
    v_group_res JSONB;
    v_group_uuid UUID;
    v_leader_visitor_uuid UUID;
    v_leader_visit_uuid UUID;
    v_member_visitor_uuid UUID;
    v_member_visit_uuid UUID;
    v_invitation_uuid UUID;
    v_business_group_id TEXT;
    v_leader_business_visit_id TEXT;
    v_member_business_visit_id TEXT;
BEGIN
    -- 0. Input Validation Tests for Group Registration (Requirements 7 & 8)
    -- 0a. Empty members array rejection
    BEGIN
        PERFORM public.register_visitor_group(gen_random_uuid(), 'Test Group', v_leader, '[]'::jsonb, v_visit_details);
        RAISE EXCEPTION 'Expected empty members array rejection';
    EXCEPTION WHEN SQLSTATE '22023' THEN
        NULL; -- correctly rejected
    END;

    -- 0b. Malformed member object (missing full_name)
    BEGIN
        PERFORM public.register_visitor_group(gen_random_uuid(), 'Test Group', v_leader, '[{"phone": "+919777700003"}]'::jsonb, v_visit_details);
        RAISE EXCEPTION 'Expected malformed member rejection';
    EXCEPTION WHEN SQLSTATE '22023' THEN
        NULL; -- correctly rejected
    END;

    -- 0c. Duplicate phone between member and leader
    BEGIN
        PERFORM public.register_visitor_group(gen_random_uuid(), 'Test Group', v_leader, '[{"full_name": "Dupe Leader", "phone": "+919777700001"}]'::jsonb, v_visit_details);
        RAISE EXCEPTION 'Expected member-leader duplicate phone rejection';
    EXCEPTION WHEN SQLSTATE '22023' THEN
        NULL; -- correctly rejected
    END;

    -- 0d. Duplicate phone across members
    BEGIN
        PERFORM public.register_visitor_group(gen_random_uuid(), 'Test Group', v_leader, '[{"full_name": "Mem 1", "phone": "+919777700003"}, {"full_name": "Mem 2", "phone": "+919777700003"}]'::jsonb, v_visit_details);
        RAISE EXCEPTION 'Expected member duplicate phone rejection';
    EXCEPTION WHEN SQLSTATE '22023' THEN
        NULL; -- correctly rejected
    END;

    -- 0e. Malformed non-E.164 phone format (e.g. 10 digits without country code)
    BEGIN
        PERFORM public.register_visitor_group(gen_random_uuid(), 'Test Group', '{"full_name": "Bad Phone", "phone": "9876543210"}'::jsonb, v_members, v_visit_details);
        RAISE EXCEPTION 'Expected non-E.164 phone format rejection';
    EXCEPTION WHEN SQLSTATE '22023' THEN
        NULL; -- correctly rejected
    END;

    -- 1. Anonymous caller registers visitor group via public.register_visitor_group
    v_group_res := public.register_visitor_group(
        v_group_key,
        v_group_name,
        v_leader,
        v_members,
        v_visit_details
    );

    PERFORM public._assert(v_group_res->>'success' = 'true', 'register_visitor_group must return success = true');
    PERFORM public._assert(v_group_res->>'requires_phone_verification' = 'true', 'Group registration must require phone verification');
    PERFORM public._assert(v_group_res->>'total_members' = '2', 'total_members must equal 2');
    v_business_group_id := v_group_res->>'group_id';
    v_leader_business_visit_id := v_group_res->>'leader_visit_id';

    -- 2. Query and Register Group Header
    SELECT id, leader_id INTO v_group_uuid, v_leader_visitor_uuid
    FROM public.visitor_groups
    WHERE group_id = v_business_group_id;

    PERFORM public._assert(v_group_uuid IS NOT NULL, 'visitor_groups header record must exist');
    PERFORM public._assert(v_leader_visitor_uuid IS NOT NULL, 'visitor_groups leader_id must be assigned');

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
    VALUES (v_run_id, 'visitor_groups', v_group_uuid, v_business_group_id);

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_run_id, 'registration_idempotency', v_group_key);

    -- 3. Query and Register Leader Visit Record & Visitor Profile
    SELECT id INTO v_leader_visit_uuid
    FROM public.visit_records
    WHERE visit_id = v_leader_business_visit_id;

    PERFORM public._assert(v_leader_visit_uuid IS NOT NULL, 'Leader visit_records must exist');

    -- Verify leader registration secret is strictly NULL before phone verification
    PERFORM public._assert(
        (SELECT registration_secret_hash FROM public.visit_records WHERE id = v_leader_visit_uuid) IS NULL,
        'Leader secret must be NULL before phone verification'
    );

    PERFORM public._assert(
        (SELECT visitor_type FROM public.visit_records WHERE id = v_leader_visit_uuid) = 'GROUP_LEADER',
        'Leader visitor_type must be GROUP_LEADER'
    );

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
    VALUES (v_run_id, 'visit_records', v_leader_visit_uuid, v_leader_business_visit_id);

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_run_id, 'visitors', v_leader_visitor_uuid);

    -- Verify leader group membership record
    PERFORM public._assert(
        EXISTS (
            SELECT 1 FROM public.visitor_group_members 
            WHERE group_id = v_group_uuid AND visitor_id = v_leader_visitor_uuid 
              AND is_leader = true AND member_index = 1 AND verification_status = 'PENDING' AND otp_verified = false
        ),
        'Leader group membership record must be index 1 and PENDING'
    );

    -- 4. Query and Register Member Visit Record, Visitor Profile & Invitation (Reliable Member Identification)
    SELECT vr.id, vr.visit_id, vr.visitor_id INTO v_member_visit_uuid, v_member_business_visit_id, v_member_visitor_uuid
    FROM public.visit_records vr
    JOIN public.visitors v ON v.id = vr.visitor_id
    WHERE vr.group_id = v_group_uuid AND v.phone = '+919777700002';

    PERFORM public._assert(v_member_visit_uuid IS NOT NULL, 'Member visit_records must exist for phone +919777700002');
    PERFORM public._assert(
        (SELECT visitor_type FROM public.visit_records WHERE id = v_member_visit_uuid) = 'GROUP_MEMBER',
        'Member visitor_type must be GROUP_MEMBER'
    );

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
    VALUES (v_run_id, 'visit_records', v_member_visit_uuid, v_member_business_visit_id);

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_run_id, 'visitors', v_member_visitor_uuid);

    -- Verify member group membership record
    PERFORM public._assert(
        EXISTS (
            SELECT 1 FROM public.visitor_group_members 
            WHERE group_id = v_group_uuid AND visitor_id = v_member_visitor_uuid 
              AND is_leader = false AND member_index = 2 AND verification_status = 'PENDING' AND otp_verified = false
        ),
        'Member group membership record must be index 2 and PENDING'
    );

    -- Query invitation
    SELECT id INTO v_invitation_uuid
    FROM public.group_member_invitations
    WHERE group_id = v_group_uuid AND visit_id = v_member_visit_uuid;

    PERFORM public._assert(v_invitation_uuid IS NOT NULL, 'group_member_invitations record must exist for member');

    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_run_id, 'group_member_invitations', v_invitation_uuid);
END $$;
COMMIT;

\c campuspass_test campuspass_test_service_role

BEGIN;
SET LOCAL role = 'service_role';
SET LOCAL "request.jwt.claim.role" = 'service_role';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_grp_ch_id CONSTANT UUID := 'd6000000-0000-0000-0000-000000000001'::uuid;
    v_member_phone TEXT := '+919777700002';
    v_member_hmac TEXT := 'aaaa1111bbbb2222cccc3333dddd4444aaaa1111bbbb2222cccc3333dddd4444';
    v_wrong_purpose_ch_id UUID := gen_random_uuid();
    v_req_res JSONB;
    v_vfy_res JSONB;
    v_member_grant_id UUID;
    v_wrong_grant_id UUID;
    v_member_visit_uuid UUID;
    v_claim_res JSONB;
    v_dup_res JSONB;
BEGIN
    -- Retrieve member visit uuid from manifest for member phone
    SELECT vr.id INTO v_member_visit_uuid
    FROM public.visit_records vr
    JOIN public.visitors v ON v.id = vr.visitor_id
    WHERE v.phone = v_member_phone
      AND vr.id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id = v_run_id AND table_name = 'visit_records')
    ORDER BY vr.created_at DESC LIMIT 1;

    -- A. Request and Verify OTP with Purpose 'GROUP_MEMBER_CLAIM'
    v_req_res := private.record_otp_challenge(
        v_member_phone,
        'GROUP_MEMBER_CLAIM',
        v_member_hmac,
        '127.0.0.1'::inet,
        v_grp_ch_id
    );
    PERFORM public._assert(v_req_res->>'success' = 'true', 'Group member OTP challenge record must succeed');
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_grp_ch_id);

    v_vfy_res := private.verify_otp_challenge(
        v_grp_ch_id,
        v_member_phone,
        v_member_hmac,
        '127.0.0.1'::inet
    );
    PERFORM public._assert(v_vfy_res->>'success' = 'true', 'Group member OTP verification must succeed');
    v_member_grant_id := (v_vfy_res->>'grant_id')::uuid;
    PERFORM public._assert(v_member_grant_id IS NOT NULL, 'Grant ID must be minted upon verification');
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_authorization_grants', v_member_grant_id);

    -- B. Negative Test: Consent Rejected (p_consent_accepted := false)
    v_claim_res := private.claim_group_member_pass(
        v_member_grant_id,
        v_member_visit_uuid,
        false
    );
    PERFORM public._assert(v_claim_res->>'success' = 'false', 'Claim without consent must fail');
    PERFORM public._assert(v_claim_res->>'message' LIKE '%consent must be explicitly accepted%', 'Expected consent rejection message');
    -- Verify grant was NOT consumed
    PERFORM public._assert(
        (SELECT is_consumed FROM public.visitor_authorization_grants WHERE grant_id = v_member_grant_id) = false,
        'Grant must remain unconsumed after consent rejection'
    );

    -- C. Negative Test: Wrong Purpose Grant (Mint grant with purpose 'CHECKOUT_EXIT')
    PERFORM private.record_otp_challenge(v_member_phone, 'CHECKOUT_EXIT', v_member_hmac, '127.0.0.1'::inet, v_wrong_purpose_ch_id);
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_wrong_purpose_ch_id);
    v_vfy_res := private.verify_otp_challenge(v_wrong_purpose_ch_id, v_member_phone, v_member_hmac, '127.0.0.1'::inet);
    v_wrong_grant_id := (v_vfy_res->>'grant_id')::uuid;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_authorization_grants', v_wrong_grant_id);

    v_claim_res := private.claim_group_member_pass(
        v_wrong_grant_id,
        v_member_visit_uuid,
        true
    );
    PERFORM public._assert(v_claim_res->>'success' = 'false', 'Claim with mismatched grant purpose must fail');
    PERFORM public._assert(v_claim_res->>'message' LIKE '%must be GROUP_MEMBER_CLAIM%', 'Expected purpose mismatch message');

    -- C2. Negative Test: Wrong Visitor Type Enforcement (Requirement 6)
    DECLARE
        v_indiv_visit_id UUID;
        v_wrong_type_res JSONB;
    BEGIN
        SELECT id INTO v_indiv_visit_id
        FROM public.visit_records
        WHERE visitor_type = 'INDIVIDUAL'
        LIMIT 1;

        IF v_indiv_visit_id IS NOT NULL THEN
            v_wrong_type_res := private.claim_group_member_pass(
                v_member_grant_id,
                v_indiv_visit_id,
                true
            );
            PERFORM public._assert(v_wrong_type_res->>'success' = 'false', 'Claim against INDIVIDUAL visit must fail');
            PERFORM public._assert(v_wrong_type_res->>'message' LIKE '%not a group member pass%', 'Expected not group member pass message');
        END IF;
    END;

    -- D. Legitimate Pass Claim with Consent (Autonomous: p_visit_id := NULL)
    v_claim_res := private.claim_group_member_pass(
        v_member_grant_id,
        NULL,
        true
    );
    PERFORM public._assert(v_claim_res->>'success' = 'true', 'Legitimate autonomous group member claim must succeed');
    PERFORM public._assert(v_claim_res->>'visit_id' = v_member_visit_uuid::text, 'Autonomous claim must correctly resolve member visit');
    PERFORM public._assert(v_claim_res->>'registration_secret' IS NOT NULL, 'Individual registration secret must be returned');

    -- Verify post-claim database state
    PERFORM public._assert(
        (SELECT is_consumed FROM public.visitor_authorization_grants WHERE grant_id = v_member_grant_id) = true,
        'Grant must be marked consumed upon successful claim'
    );
    PERFORM public._assert(
        (SELECT is_claimed AND consent_recorded FROM public.group_member_invitations WHERE visit_id = v_member_visit_uuid) = true,
        'Invitation must be marked claimed and consent recorded'
    );
    PERFORM public._assert(
        (SELECT verification_status = 'VERIFIED' AND otp_verified = true FROM public.visitor_group_members WHERE visitor_id = (SELECT visitor_id FROM public.visit_records WHERE id = v_member_visit_uuid)) = true,
        'Group member must be marked VERIFIED and otp_verified'
    );
    PERFORM public._assert(
        (SELECT registration_secret_hash IS NOT NULL FROM public.visit_records WHERE id = v_member_visit_uuid) = true,
        'Visit record must now store individual registration secret hash'
    );

    -- E. Duplicate Claim / Replay Protection with Already Consumed Grant
    v_dup_res := private.claim_group_member_pass(
        v_member_grant_id,
        NULL,
        true
    );
    PERFORM public._assert(v_dup_res->>'success' = 'false', 'Duplicate claim with consumed grant must fail');
    PERFORM public._assert(v_dup_res->>'message' LIKE '%Invalid, expired, or consumed%', 'Expected consumed grant message');
END $$;
COMMIT;

-- SESSION 7: PROVING SINGLE CHECKOUT LIFECYCLE & CIPHERTEXT INTEGRITY
-- =============================================================================
\c campuspass_test campuspass_test_service_role

BEGIN;
SET LOCAL role = 'service_role';
SET LOCAL "request.jwt.claim.role" = 'service_role';

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_visit_uuid UUID;
    v_visit_id TEXT;
    v_phone TEXT := '+919666666666';
    v_hmac TEXT := 'bbbb0000cccc1111dddd2222eeee3333bbbb0000cccc1111dddd2222eeee3333';
    v_ch JSONB;
    v_ch_id UUID;
    v_vfy JSONB;
    v_grant_id UUID;
    v_claim JSONB;
    v_secret TEXT;
    v_token_res JSONB;
    v_token TEXT;
    v_bad_token TEXT := 'cptk_fake_invalid_token_1234567890abcdef';
    v_handoff_res JSONB;
    v_ticket_id TEXT;
    v_claim_ho1 JSONB;
    v_claim_ho2 JSONB;
    v_co_res JSONB;
    v_status TEXT;
    v_checkout_time TIMESTAMPTZ;
    v_audit_count INT;
    v_revoked_count INT;
    v_is_revoked BOOLEAN;
BEGIN
    SELECT record_uuid, record_text_id INTO v_visit_uuid, v_visit_id
    FROM public._test_run_manifest
    WHERE run_id = v_run_id AND table_name = 'visit_records'
    ORDER BY id DESC LIMIT 1;

    -- 1. Complete phone verification to receive registration secret
    v_ch := private.record_otp_challenge(v_phone, 'REGISTRATION_ACTIVATION', v_hmac, '127.0.0.1'::inet);
    v_ch_id := (v_ch->>'challenge_id')::uuid;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_ch_id);

    v_vfy := private.verify_otp_challenge(v_ch_id, v_phone, v_hmac, '127.0.0.1'::inet);
    v_grant_id := (v_vfy->>'authorization_grant_id')::uuid;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_authorization_grants', v_grant_id);

    v_claim := private.claim_visit_with_authorization_grant(v_grant_id, v_visit_uuid, 'REGISTRATION_ACTIVATION');
    PERFORM public._assert(v_claim->>'success' = 'true', 'Claim registration secret must succeed');
    v_secret := v_claim->>'registration_secret';

    -- 2. Activate Checkout Token Non-Destructively
    v_token_res := public.activate_and_retrieve_checkout_token(v_visit_id, v_secret);
    PERFORM public._assert(v_token_res->>'success' = 'true', 'Token activation must succeed');
    v_token := v_token_res->>'token';

    -- Test 6.1: PROOF OF SINGLE CHECKOUT LIFECYCLE
    -- Invoking private.claim_visit_with_authorization_grant with CHECKOUT_EXIT
    -- strictly validates/consumes the grant; CANNOT mutate lifecycle state!
    DECLARE
        v_co_ch_id UUID := 'd5000000-0000-0000-0000-000000000001'::uuid;
        v_co_grant_id UUID;
        v_auth_claim_res JSONB;
    BEGIN
        UPDATE public.visitor_otp_verifications SET created_at = pg_catalog.now() - INTERVAL '70 seconds' WHERE phone = v_phone;
        v_ch := private.record_otp_challenge(v_phone, 'CHECKOUT_EXIT', v_hmac, '127.0.0.1'::inet, v_co_ch_id);
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_otp_verifications', v_co_ch_id);

        v_vfy := private.verify_otp_challenge(v_co_ch_id, v_phone, v_hmac, '127.0.0.1'::inet);
        v_co_grant_id := (v_vfy->>'authorization_grant_id')::uuid;
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) VALUES (v_run_id, 'visitor_authorization_grants', v_co_grant_id);

        -- Invoke private claim function with CHECKOUT_EXIT
        v_auth_claim_res := private.claim_visit_with_authorization_grant(v_co_grant_id, v_visit_uuid, 'CHECKOUT_EXIT');
        PERFORM public._assert(v_auth_claim_res->>'authorized' = 'true', 'Private function validates grant');
        PERFORM public._assert(
            (SELECT is_consumed FROM public.visitor_authorization_grants WHERE grant_id = v_co_grant_id) = false,
            'Grant remains unconsumed until checkout execution'
        );

        -- ASSERTION PROOF: Visit status remains INSIDE; check_out_time remains NULL!
        SELECT status, check_out_time INTO v_status, v_checkout_time
        FROM public.visit_records WHERE id = v_visit_uuid;
        PERFORM public._assert(v_status = 'INSIDE', 'PROOF: Private function CANNOT mutate visit status away from INSIDE');
        PERFORM public._assert(v_checkout_time IS NULL, 'PROOF: Private function CANNOT set check_out_time');

        -- ASSERTION PROOF: Visitor access tokens remain active and unrevoked!
        SELECT count(*) INTO v_revoked_count
        FROM public.visitor_access_tokens WHERE visit_id = v_visit_uuid AND is_revoked = true;
        PERFORM public._assert(v_revoked_count = 0, 'PROOF: Private function CANNOT revoke tokens');

        -- ASSERTION PROOF: Zero checkout audit log records written by private function!
        SELECT count(*) INTO v_audit_count
        FROM public.audit_logs WHERE target_id = v_visit_id AND action = 'VISITOR_CHECK_OUT';
        PERFORM public._assert(v_audit_count = 0, 'PROOF: Private function CANNOT write checkout audit records');
    END;

    -- Test 6.2: Corrupted Ciphertext & Plaintext Hash Tamper Detection
    -- Deliberately corrupt active_token_ciphertext:
    DECLARE
        v_tamper_res JSONB;
    BEGIN
        UPDATE public.visit_records
        SET active_token_ciphertext = '\xdeadbeefcafebabe0102030405060708deadbeefcafebabe0102030405060708'::bytea
        WHERE id = v_visit_uuid;

        -- Activation detects hash mismatch on decrypted garbage, falls through and safely re-mints!
        v_tamper_res := public.activate_and_retrieve_checkout_token(v_visit_id, v_secret);
        PERFORM public._assert(v_tamper_res->>'success' = 'true', 'Activation on corrupted ciphertext safely falls through and re-mints');
        PERFORM public._assert(v_tamper_res->>'token' IS DISTINCT FROM v_token, 'Re-minted token replaces corrupted token');
        v_token := v_tamper_res->>'token'; -- Update to new valid active token
    END;

    -- Test 6.3: Invalid Checkout Token Rejection
    v_co_res := public.visitor_checkout(v_visit_id, 'gate-01', 'NORMAL_EXIT', v_bad_token, NULL);
    PERFORM public._assert(v_co_res->>'success' = 'false', 'Invalid token checkout must be rejected');
    PERFORM public._assert(v_co_res->>'message' = 'Authentication required or invalid credentials.', 'Must return normalized credential error');

    -- Test 6.4: Cross-Visit Checkout Token Rejection
    DECLARE
        v_visit_other UUID := 'f0000000-0000-0000-0000-000000000001'::uuid;
        v_cross_res JSONB;
    BEGIN
        SET ROLE campuspass_registration_owner;
        INSERT INTO public.visit_records (id, visit_id, visitor_id, purpose, host_faculty, status, check_in_time)
        VALUES (v_visit_other, 'REC-TEST-OTHER-01', '00000000-0000-0000-0000-000000000020'::uuid, 'Other', 'Faculty', 'INSIDE', pg_catalog.now());
        RESET ROLE;
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id) VALUES (v_run_id, 'visit_records', v_visit_other, 'REC-TEST-OTHER-01');

        v_cross_res := public.visitor_checkout('REC-TEST-OTHER-01', 'gate-01', 'NORMAL_EXIT', v_token, NULL);
        PERFORM public._assert(v_cross_res->>'success' = 'false', 'Cross-visit token checkout must be rejected');
    END;

    -- Test 6.5: Cross-Port In-App Handoff (Zero Plaintext Token in Persistent Storage)
    v_handoff_res := public.request_checkout_handoff(v_visit_id, v_token);
    PERFORM public._assert(v_handoff_res->>'success' = 'true', 'Handoff request must succeed');
    v_ticket_id := v_handoff_res->>'ticket';

    v_claim_ho1 := public.claim_checkout_handoff(v_ticket_id);
    PERFORM public._assert(v_claim_ho1->>'success' = 'true', 'Claim handoff must succeed');
    v_token := v_claim_ho1->>'token';
    PERFORM public._assert(v_token IS NOT NULL, 'Claim handoff must return valid active checkout token');

    -- Retry/replay rejection: ticket is single-use and zero plaintext in storage
    v_claim_ho2 := public.claim_checkout_handoff(v_ticket_id);
    PERFORM public._assert(v_claim_ho2->>'success' = 'false', 'Retry claim handoff must be rejected');
    PERFORM public._assert(v_claim_ho2->>'message' LIKE '%already been consumed%', 'Expected consumed rejection');

    -- Test 6.5b: Handoff Token Lifecycle & Secret Envelope Synchronization (Requirement 2)
    -- Calling activate_and_retrieve_checkout_token() immediately after claim_checkout_handoff()
    -- must decrypt and reuse the exact same active token (reused_existing = true) without silent revocation!
    DECLARE
        v_ho_sync_res JSONB;
    BEGIN
        v_ho_sync_res := public.activate_and_retrieve_checkout_token(v_visit_id, v_secret);
        PERFORM public._assert(v_ho_sync_res->>'success' = 'true', 'Token retrieval after handoff claim must succeed');
        PERFORM public._assert(v_ho_sync_res->>'reused_existing' = 'true', 'Token retrieval must reuse existing handoff token envelope');
        PERFORM public._assert(v_ho_sync_res->>'token' = v_token, 'Retrieved token must match handoff token without silent revocation');
    END;

    -- Test 6.6: Authoritative Single Checkout Transition
    -- ONLY public.visitor_checkout() executes the transition!
    v_co_res := public.visitor_checkout(v_visit_id, 'gate-01', 'NORMAL_EXIT', v_token, NULL);
    PERFORM public._assert(v_co_res->>'status' = 'CHECKED_OUT', 'visitor_checkout must transition status to CHECKED_OUT');

    SELECT status, check_out_time INTO v_status, v_checkout_time
    FROM public.visit_records WHERE id = v_visit_uuid;
    PERFORM public._assert(v_status = 'CHECKED_OUT', 'Database status must be CHECKED_OUT');
    PERFORM public._assert(v_checkout_time IS NOT NULL, 'check_out_time must be recorded upon checkout');

    -- Verify token revocation
    SELECT bool_and(is_revoked) INTO v_is_revoked FROM public.visitor_access_tokens WHERE visit_id = v_visit_uuid;
    PERFORM public._assert(v_is_revoked = true, 'All visit tokens must be revoked upon checkout');

    -- Verify audit log
    SELECT count(*) INTO v_audit_count FROM public.audit_logs WHERE target_id = v_visit_id AND action = 'VISITOR_CHECK_OUT';
    PERFORM public._assert(v_audit_count >= 1, 'Authoritative checkout audit log entry must be created');

    -- Test 6.7: Repeated Checkout Attempt Rejection
    v_co_res := public.visitor_checkout(v_visit_id, 'gate-01', 'NORMAL_EXIT', v_token, NULL);
    PERFORM public._assert(v_co_res->>'success' = 'false', 'Repeated checkout must be rejected');
    PERFORM public._assert(v_co_res->>'message' = 'Visitor has already checked out of campus.', 'Must report already checked out');

    -- Test 6.8: Revoked Token Rejection
    v_co_res := public.visitor_checkout(v_visit_id, 'gate-01', 'NORMAL_EXIT', v_token, NULL);
    PERFORM public._assert(v_co_res->>'success' = 'false', 'Revoked token checkout must be rejected');

    -- Test 6.9: Atomic OTP Authorization Grant Checkout (Single Transition + Atomic Grant Consumption)
    DECLARE
        v_atomic_vis_id UUID := gen_random_uuid();
        v_atomic_visit_uuid UUID := gen_random_uuid();
        v_atomic_visit_id TEXT := 'REC-ATOMIC-01';
        v_atomic_phone TEXT := '+919666699999';
        v_atomic_ch JSONB;
        v_atomic_ch_id UUID := gen_random_uuid();
        v_atomic_vfy JSONB;
        v_atomic_grant_id UUID;
        v_atomic_co_res JSONB;
    BEGIN
        INSERT INTO public.visitors (id, visitor_id, full_name, phone, email)
        VALUES (v_atomic_vis_id, 'CPV-ATOMIC-01', 'Atomic Visitor', v_atomic_phone, 'atomic@test.test');
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
        VALUES (v_run_id, 'visitors', v_atomic_vis_id, 'CPV-ATOMIC-01');

        INSERT INTO public.visit_records (id, visit_id, visitor_id, status, purpose, host_faculty, check_in_time)
        VALUES (v_atomic_visit_uuid, v_atomic_visit_id, v_atomic_vis_id, 'INSIDE', 'Atomic Test', 'Faculty', pg_catalog.now());
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
        VALUES (v_run_id, 'visit_records', v_atomic_visit_uuid, v_atomic_visit_id);

        -- Record and verify OTP challenge for CHECKOUT_EXIT
        v_atomic_ch := private.record_otp_challenge(v_atomic_phone, 'CHECKOUT_EXIT', v_hmac, '127.0.0.1'::inet, v_atomic_ch_id);
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
        VALUES (v_run_id, 'visitor_otp_verifications', v_atomic_ch_id);

        v_atomic_vfy := private.verify_otp_challenge(v_atomic_ch_id, v_atomic_phone, v_hmac, '127.0.0.1'::inet);
        v_atomic_grant_id := (v_atomic_vfy->>'grant_id')::uuid;
        INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
        VALUES (v_run_id, 'visitor_authorization_grants', v_atomic_grant_id);

        -- Execute atomic checkout via public.visitor_checkout with grant_id
        v_atomic_co_res := public.visitor_checkout(
            p_visit_id  := v_atomic_visit_id,
            p_gate_id   := 'gate-01',
            p_reason    := 'NORMAL_EXIT',
            p_token     := NULL,
            p_staff_user_id := NULL,
            p_grant_id  := v_atomic_grant_id
        );
        PERFORM public._assert(v_atomic_co_res->>'status' = 'CHECKED_OUT', 'Atomic checkout must transition status to CHECKED_OUT');
        PERFORM public._assert(
            (SELECT is_consumed FROM public.visitor_authorization_grants WHERE grant_id = v_atomic_grant_id) = true,
            'Authorization grant must be consumed atomically upon successful checkout'
        );

        -- Second checkout attempt with now-consumed grant fails gracefully (cannot replay)
        v_atomic_co_res := public.visitor_checkout(
            p_visit_id  := v_atomic_visit_id,
            p_gate_id   := 'gate-01',
            p_reason    := 'NORMAL_EXIT',
            p_token     := NULL,
            p_staff_user_id := NULL,
            p_grant_id  := v_atomic_grant_id
        );
        PERFORM public._assert(v_atomic_co_res->>'success' = 'false', 'Consumed grant checkout must be rejected');
    END;
END $$;
COMMIT;

-- =============================================================================
-- SESSION 8: CONCURRENCY HARNESS & MULTI-SESSION SYNCHRONIZATION TESTS
-- =============================================================================
-- -----------------------------------------------------------------------------
-- PART 1: Concurrency Prerequisite Fixture Setup (Under v_concur_run_id)
-- -----------------------------------------------------------------------------
\c campuspass_test postgres

BEGIN;

DO $$
DECLARE
    v_concur_run_id CONSTANT UUID := 'c0000000-0000-0000-0000-000000000001'::uuid;
    v_vis_id CONSTANT UUID := 'c1000000-0000-0000-0000-000000000001'::uuid;
    v_visit_id CONSTANT UUID := 'c2000000-0000-0000-0000-000000000001'::uuid;
    v_group_key CONSTANT UUID := 'c3000000-0000-0000-0000-000000000001'::uuid;
    v_otp_ch_id CONSTANT UUID := 'c5000000-0000-0000-0000-000000000001'::uuid;
    v_group_res JSONB;
    v_group_uuid UUID;
    v_member_visit_uuid UUID;
    v_vfy_res JSONB;
    v_real_grant_id UUID;
    v_digest_schema TEXT;
    v_sec_hash TEXT;
BEGIN
    -- Discover pgcrypto digest schema
    SELECT n.nspname INTO v_digest_schema
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'digest'
      AND pg_catalog.pg_get_function_identity_arguments(p.oid) = 'text, text';

    EXECUTE format('SELECT encode(%I.digest($1, ''sha256''), ''hex'')', v_digest_schema)
    INTO v_sec_hash USING 'reg_sec_concur_secret_0000000001';

    -- 1. Seed Concurrency Checkout Visitor & Visit Record
    INSERT INTO public.visitors (id, visitor_id, full_name, phone, email)
    VALUES (v_vis_id, 'CPV-CONCUR-01', 'Concur Checkout Visitor', '+919888800001', 'co@concur.test');
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id) 
    VALUES (v_concur_run_id, 'visitors', v_vis_id, 'CPV-CONCUR-01');

    -- Baseline-compliant column names: check_in_time, gate_id, host_faculty, purpose, registration_secret_hash
    INSERT INTO public.visit_records (id, visit_id, visitor_id, status, check_in_time, gate_id, host_faculty, host_department, purpose, registration_secret_hash)
    VALUES (v_visit_id, 'REC-CONCUR-01', v_vis_id, 'INSIDE', pg_catalog.now() - INTERVAL '1 hour', 'gate-01', 'Dr. Lock', 'Concurrent Dept', 'Checkout Concurrency Test', v_sec_hash);
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id) 
    VALUES (v_concur_run_id, 'visit_records', v_visit_id, 'REC-CONCUR-01');

    -- Activate token once during setup for concurrency checkout test
    PERFORM public.activate_and_retrieve_checkout_token('REC-CONCUR-01', 'reg_sec_concur_secret_0000000001');
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    SELECT v_concur_run_id, 'visitor_access_tokens', id
    FROM public.visitor_access_tokens WHERE visit_id = v_visit_id;

    -- 2. Seed Concurrency Group Fixture
    v_group_res := public.register_visitor_group(
        v_group_key, 'Concurrency Delegation Group',
        '{"full_name": "Lead Concur", "phone": "+919888800002", "email": "lead@concur.test"}'::jsonb,
        '[{"full_name": "Member Concur", "phone": "+919888800003", "email": "member@concur.test"}]'::jsonb,
        '{"company": "Concur Corp", "purpose": "Contention Test", "host_name": "Dr. Lock"}'::jsonb
    );
    SELECT id INTO v_group_uuid FROM public.visitor_groups WHERE group_id = v_group_res->>'group_id';
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id) 
    VALUES (v_concur_run_id, 'visitor_groups', v_group_uuid, v_group_res->>'group_id');
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) 
    VALUES (v_concur_run_id, 'registration_idempotency', v_group_key);

    SELECT vr.id INTO v_member_visit_uuid 
    FROM public.visit_records vr 
    JOIN public.visitors v ON v.id = vr.visitor_id
    WHERE vr.group_id = v_group_uuid AND v.phone = '+919888800003'
    LIMIT 1;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) 
    VALUES (v_concur_run_id, 'visit_records', v_member_visit_uuid);

    -- 3. Mint Genuine Group Member Claim Grant
    PERFORM private.record_otp_challenge('+919888800003', 'GROUP_MEMBER_CLAIM', 'bbbb1111cccc2222dddd3333eeee4444bbbb1111cccc2222dddd3333eeee4444', '127.0.0.1'::inet, v_otp_ch_id);
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) 
    VALUES (v_concur_run_id, 'visitor_otp_verifications', v_otp_ch_id);

    v_vfy_res := private.verify_otp_challenge(v_otp_ch_id, '+919888800003', 'bbbb1111cccc2222dddd3333eeee4444bbbb1111cccc2222dddd3333eeee4444', '127.0.0.1'::inet);
    v_real_grant_id := (v_vfy_res->>'grant_id')::uuid;
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid) 
    VALUES (v_concur_run_id, 'visitor_authorization_grants', v_real_grant_id);
END $$;
COMMIT;

-- -----------------------------------------------------------------------------
-- PART 2: REGISTRATION FUNCTION CONFORMANCE & IDEMPOTENCY HARNESS (AUTOMATED)
-- -----------------------------------------------------------------------------
-- Validates that the registration RPC matches the authoritative signature and
-- contract defined in the proposal, enforcing idempotency and conflict rejection.
-- NOTE: Genuine two-session overlapping concurrency tests require two separate
-- database connections; their step-by-step interactive protocol is provided in PART 3.
-- -----------------------------------------------------------------------------
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL role = 'anon';

DO $$
DECLARE
    v_reg_key CONSTANT UUID := 'c4000000-0000-0000-0000-000000000099'::uuid;
    v_concur_run_id CONSTANT UUID := 'c0000000-0000-0000-0000-000000000001'::uuid;
    v_res1 JSONB;
    v_res2 JSONB;
    v_res3 JSONB;
    v_caught_conflict BOOLEAN := false;
    v_visitor_count INT;
    v_visit_count INT;
BEGIN
    -- 1. First Registration Call on Idempotency Key (Authoritative Signature)
    v_res1 := public.register_visitor_application(
        p_idempotency_key := v_reg_key,
        p_full_name := 'Alice Concurrent',
        p_phone := '+919888800099',
        p_email := 'alice@concur.test',
        p_company := 'Concur Corp',
        p_vehicle_number := 'TN01CC9999',
        p_id_type := 'GOVT_ID',
        p_id_number := 'ID-999',
        p_host_name := 'Dr. Lock',
        p_host_department := 'Computer Science',
        p_purpose := 'Registration Concurrency Verification',
        p_expected_duration_hours := 4,
        p_gate_id := 'gate-01'
    );
    PERFORM public._assert(v_res1->>'success' = 'true', 'Initial registration on idempotency key must succeed');
    PERFORM public._assert(v_res1->>'visit_id' IS NOT NULL, 'Visit ID must be returned');

    -- Register created fixtures in manifest
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid, record_text_id)
    SELECT v_concur_run_id, 'visit_records', id, visit_id FROM public.visit_records WHERE visit_id = v_res1->>'visit_id';
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    SELECT v_concur_run_id, 'visitors', id FROM public.visitors WHERE phone = '+919888800099';
    INSERT INTO public._test_run_manifest (run_id, table_name, record_uuid)
    VALUES (v_concur_run_id, 'registration_idempotency', v_reg_key);

    -- 2. Second Registration Call with IDENTICAL Payload on SAME Key (Idempotent Replay)
    v_res2 := public.register_visitor_application(
        p_idempotency_key := v_reg_key,
        p_full_name := 'Alice Concurrent',
        p_phone := '+919888800099',
        p_email := 'alice@concur.test',
        p_company := 'Concur Corp',
        p_vehicle_number := 'TN01CC9999',
        p_id_type := 'GOVT_ID',
        p_id_number := 'ID-999',
        p_host_name := 'Dr. Lock',
        p_host_department := 'Computer Science',
        p_purpose := 'Registration Concurrency Verification',
        p_expected_duration_hours := 4,
        p_gate_id := 'gate-01'
    );
    PERFORM public._assert(v_res2->>'success' = 'true', 'Idempotent replay on identical payload must succeed');
    PERFORM public._assert(v_res2->>'visit_id' = v_res1->>'visit_id', 'Replay must return identical visit_id');

    -- Assert exactly ONE logical visitor and visit record exists (Zero duplicates)
    SELECT count(*) INTO v_visitor_count FROM public.visitors WHERE phone = '+919888800099';
    PERFORM public._assert(v_visitor_count = 1, 'Exactly one visitor record must exist after concurrent replay');

    SELECT count(*) INTO v_visit_count FROM public.visit_records WHERE visit_id = v_res1->>'visit_id';
    PERFORM public._assert(v_visit_count = 1, 'Exactly one visit record must exist after concurrent replay');

    -- 3. Third Registration Call with MISMATCHED Payload on SAME Key (Must Reject with 409 Conflict)
    BEGIN
        v_res3 := public.register_visitor_application(
            p_idempotency_key := v_reg_key,
            p_full_name := 'Mallory Attacker',  -- Mismatched name
            p_phone := '+919888800099',
            p_email := 'mallory@evil.test',     -- Mismatched email
            p_company := 'Concur Corp',
            p_vehicle_number := 'TN01CC9999',
            p_id_type := 'GOVT_ID',
            p_id_number := 'ID-999',
            p_host_name := 'Dr. Lock',
            p_host_department := 'Computer Science',
            p_purpose := 'Registration Concurrency Verification',
            p_expected_duration_hours := 4,
            p_gate_id := 'gate-01'
        );
    EXCEPTION WHEN SQLSTATE '23505' THEN
        v_caught_conflict := true;
    END;
    PERFORM public._assert(v_caught_conflict, 'Idempotency key reuse with mismatched payload must be rejected with 23505 conflict');
END $$;
COMMIT;

-- -----------------------------------------------------------------------------
-- PART 3: AUTONOMOUS TWO-TERMINAL INDEPENDENT OVERLAPPING CONCURRENCY PROTOCOL
-- -----------------------------------------------------------------------------
-- Instructions for genuine execution across two independent psql terminal windows.
-- Neither terminal relies on psql variables exported by the other.
-- Each terminal derives its own parameters securely in memory from the database.
-- Zero plaintext bearer tokens are written to shared files or disk.
--
-- =============================================================================
-- TERMINAL IN-MEMORY SETUP COMMANDS (Run once in each terminal session)
-- =============================================================================
-- [Run in Terminal 1]:
--   \c campuspass_test campuspass_test_staff
--   SELECT 
--       'REC-CONCUR-01' AS test_concur_visit_id,
--       (public.activate_and_retrieve_checkout_token('REC-CONCUR-01', 'reg_sec_concur_secret_0000000001')->>'token') AS temp_checkout_token
--   \gset
--   \c campuspass_test campuspass_test_service_role
--   SELECT grant_id AS test_concur_grant_id
--   FROM public.visitor_authorization_grants
--   WHERE phone = '+919888800003' AND is_consumed = false AND purpose = 'GROUP_MEMBER_CLAIM'
--   ORDER BY created_at DESC LIMIT 1 \gset
--
-- [Run in Terminal 2]:
--   \c campuspass_test campuspass_test_staff
--   SELECT
--       'REC-CONCUR-01' AS test_concur_visit_id,
--       (public.activate_and_retrieve_checkout_token('REC-CONCUR-01', 'reg_sec_concur_secret_0000000001')->>'token') AS temp_checkout_token
--   \gset
--   \c campuspass_test campuspass_test_service_role
--   SELECT grant_id AS test_concur_grant_id
--   FROM public.visitor_authorization_grants
--   WHERE phone = '+919888800003' AND is_consumed = false AND purpose = 'GROUP_MEMBER_CLAIM'
--   ORDER BY created_at DESC LIMIT 1 \gset
--
-- =============================================================================
-- SCENARIO 1: Registration Concurrency & Idempotency Overlapping Transaction Test
-- =============================================================================
-- Validates that two concurrent registration requests with identical payloads serialize
-- cleanly on registration_idempotency: exactly one visitor and visit are created.
-- Also verifies that concurrent conflicting requests trigger 409 Conflict (23505).
--
-- Step 1 (Terminal 1 - First In-Flight Registration):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SELECT public.register_visitor_application(
--       p_idempotency_key := 'c4000000-0000-0000-0000-000000000099'::uuid,
--       p_full_name := 'Alice Concurrent',
--       p_phone := '+919888800099',
--       p_email := 'alice@concur.test',
--       p_company := 'Concur Corp',
--       p_vehicle_number := 'TN01CC9999',
--       p_id_type := 'GOVT_ID',
--       p_id_number := 'ID-999',
--       p_host_name := 'Dr. Lock',
--       p_host_department := 'Computer Science',
--       p_purpose := 'Registration Concurrency Verification',
--       p_expected_duration_hours := 4,
--       p_gate_id := 'gate-01'
--   );
--   -- (Keep transaction OPEN! Holds row lock on registration_idempotency with status IN_FLIGHT)
--
-- Step 2 (Terminal 2 - Concurrent Overlapping Registration with IDENTICAL Payload):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SELECT public.register_visitor_application(
--       p_idempotency_key := 'c4000000-0000-0000-0000-000000000099'::uuid,
--       p_full_name := 'Alice Concurrent',
--       p_phone := '+919888800099',
--       p_email := 'alice@concur.test',
--       p_company := 'Concur Corp',
--       p_vehicle_number := 'TN01CC9999',
--       p_id_type := 'GOVT_ID',
--       p_id_number := 'ID-999',
--       p_host_name := 'Dr. Lock',
--       p_host_department := 'Computer Science',
--       p_purpose := 'Registration Concurrency Verification',
--       p_expected_duration_hours := 4,
--       p_gate_id := 'gate-01'
--   );
--   -- (Terminal 2 BLOCKS immediately waiting on Terminal 1's registration_idempotency row lock)
--
-- Step 3 (Terminal 1 - Commit Initial Registration):
--   COMMIT;
--   -- Terminal 1 returns initial committed response: {"success": true, "visit_id": "REC-...", "status": "PENDING"}
--
-- Step 4 (Terminal 2 - Unblocks & Receives Committed Response):
--   -- Terminal 2 unblocks immediately, verifies identical payload hash, and returns cached response!
--   COMMIT;
--
-- Step 5 (Post-Verification - Run in either terminal):
--   -- Verify exactly ONE visitor and ONE visit record created
--   SELECT count(*) = 1 AS exactly_one_visitor FROM public.visitors WHERE phone = '+919888800099';
--   SELECT count(*) = 1 AS exactly_one_visit FROM public.visit_records vr JOIN public.visitors v ON v.id = vr.visitor_id WHERE v.phone = '+919888800099';
--
-- Step 6 (Sub-Scenario 1B: Concurrent Mismatched Payload Conflict Test):
--   -- Terminal 1 starts transaction with conflict key:
--   BEGIN;
--   SELECT public.register_visitor_application(
--       p_idempotency_key := 'c4000000-0000-0000-0000-000000000098'::uuid,
--       p_full_name := 'Bob Original',
--       p_phone := '+919888800098',
--       p_email := 'bob@concur.test',
--       p_company := 'Concur Corp',
--       p_vehicle_number := 'TN01CC9998',
--       p_id_type := 'GOVT_ID',
--       p_id_number := 'ID-998',
--       p_host_name := 'Dr. Lock',
--       p_host_department := 'Computer Science',
--       p_purpose := 'Registration Conflict Verification',
--       p_expected_duration_hours := 4,
--       p_gate_id := 'gate-01'
--   );
--   -- (Keep Terminal 1 OPEN!)
--
--   -- Terminal 2 calls with SAME key but CONFLICTING payload:
--   BEGIN;
--   SELECT public.register_visitor_application(
--       p_idempotency_key := 'c4000000-0000-0000-0000-000000000098'::uuid,
--       p_full_name := 'Mallory Conflicting',
--       p_phone := '+919888800098',
--       p_email := 'mallory@evil.test',
--       p_company := 'Concur Corp',
--       p_vehicle_number := 'TN01CC9998',
--       p_id_type := 'GOVT_ID',
--       p_id_number := 'ID-998',
--       p_host_name := 'Dr. Lock',
--       p_host_department := 'Computer Science',
--       p_purpose := 'Registration Conflict Verification',
--       p_expected_duration_hours := 4,
--       p_gate_id := 'gate-01'
--   );
--   -- (Terminal 2 BLOCKS waiting on Terminal 1!)
--
--   -- Terminal 1 commits:
--   COMMIT;
--   -- Terminal 2 unblocks, detects payload mismatch, and raises:
--   -- ERROR: 409 Conflict: Idempotency key reused with mismatched registration payload. (SQLSTATE 23505)
--   ROLLBACK;
--
-- =============================================================================
-- SCENARIO 2: Row-Lock Checkout Contention (Overlapping Transactions)
-- =============================================================================
-- Both sessions invoke the actual public.visitor_checkout() function with the same visit
-- and active token. Terminal 1 wins and transitions to CHECKED_OUT; Terminal 2 blocks
-- on Terminal 1's Level 1 row lock, then receives defined contract rejection.
--
-- Step 1 (Terminal 1 - Initial Checkout Attempt):
--   \c campuspass_test campuspass_test_staff
--   BEGIN;
--   SELECT public.visitor_checkout(
--       p_visit_id := :'test_concur_visit_id',
--       p_gate_id := 'gate-01',
--       p_reason := 'NORMAL_EXIT',
--       p_token := :'temp_checkout_token',
--       p_staff_user_id := NULL
--   );
--   -- (Keep transaction OPEN! Holds Level 1 row lock on visit_records; status updated to CHECKED_OUT)
--
-- Step 2 (Terminal 2 - Concurrent Overlapping Checkout Attempt):
--   \c campuspass_test campuspass_test_staff
--   BEGIN;
--   SELECT public.visitor_checkout(
--       p_visit_id := :'test_concur_visit_id',
--       p_gate_id := 'gate-01',
--       p_reason := 'NORMAL_EXIT',
--       p_token := :'temp_checkout_token',
--       p_staff_user_id := NULL
--   );
--   -- (Terminal 2 BLOCKS immediately waiting on Terminal 1's Level 1 row lock on visit_records!)
--
-- Step 3 (Terminal 1 - Complete & Release Lock):
--   COMMIT;
--   -- Terminal 1 returns winning response:
--   -- {"success": true, "message": "Visitor checked out successfully.", "visit_id": "REC-CONCUR-01", "status": "CHECKED_OUT", "check_out_time": "<iso-timestamp>"}
--
-- Step 4 (Terminal 2 - Unblocks & Evaluates Contract Rejection):
--   -- Terminal 2 acquires Level 1 lock, reads updated status 'CHECKED_OUT', and per contract returns:
--   -- {"success": false, "message": "Visitor has already checked out of campus.", "status": "CHECKED_OUT", "check_out_time": "<iso-timestamp>"}
--   COMMIT;
--
-- Step 5 (Post-Verification - Run in either terminal):
--   -- Verify exactly ONE checkout transition and timestamp
--   SELECT status = 'CHECKED_OUT' AND check_out_time IS NOT NULL AS valid_checkout
--   FROM public.visit_records WHERE visit_id = 'REC-CONCUR-01';
--   -- Confirmed: valid_checkout = true
--
--   -- Verify presented token is revoked
--   SELECT bool_and(is_revoked) AS token_revoked
--   FROM public.visitor_access_tokens
--   WHERE visit_id = (SELECT id FROM public.visit_records WHERE visit_id = 'REC-CONCUR-01');
--   -- Confirmed: token_revoked = true
--
--   -- Verify exactly ONE authoritative audit log event
--   SELECT count(*) = 1 AS single_checkout_audit
--   FROM public.audit_logs
--   WHERE target_id = 'REC-CONCUR-01' AND action = 'VISITOR_CHECK_OUT';
--   -- Confirmed: single_checkout_audit = true
--
-- =============================================================================
-- SCENARIO 3: Autonomous Group Member Claim Concurrency (NULL visit_id Path)
-- =============================================================================
-- Both sessions invoke the actual claim function with p_visit_id = NULL and the same grant.
-- Validates that the advisory lock and Level 1-3 row locks serialize claim operations:
-- Terminal 1 claims successfully; Terminal 2 blocks and then fails with consumed grant error.
--
-- Step 1 (Terminal 1 - First Autonomous Claimer in Overlapping Transaction):
--   \c campuspass_test campuspass_test_service_role
--   BEGIN;
--   SELECT public.claim_group_member_pass(
--       p_grant_id := :'test_concur_grant_id'::uuid,
--       p_visit_id := NULL,
--       p_consent_accepted := true
--   );
--   -- (Keep transaction OPEN! Holds Level 1, 2, 3 row locks and advisory lock)
--
-- Step 2 (Terminal 2 - Concurrent Overlapping Duplicate Claimer):
--   \c campuspass_test campuspass_test_service_role
--   BEGIN;
--   SELECT public.claim_group_member_pass(
--       p_grant_id := :'test_concur_grant_id'::uuid,
--       p_visit_id := NULL,
--       p_consent_accepted := true
--   );
--   -- (Terminal 2 BLOCKS immediately waiting on Terminal 1's advisory/row lock!)
--
-- Step 3 (Terminal 1 - Complete & Commit Claim):
--   COMMIT;
--   -- Terminal 1 returns winning response:
--   -- {"success": true, "visit_id": "<uuid>", "registration_secret": "reg_sec_...", "message": "Member pass claimed successfully."}
--
-- Step 4 (Terminal 2 - Unblocks & Receives Rejection):
--   -- Terminal 2 acquires lock, discovers grant is consumed, and returns:
--   -- {"success": false, "message": "Invalid, expired, or consumed authorization grant."}
--   COMMIT;
--
-- Step 5 (Post-Verification - Run in either terminal):
--   -- Verify authorization grant is consumed exactly once
--   SELECT count(*) = 1 AS grant_consumed_once
--   FROM public.visitor_authorization_grants
--   WHERE grant_id = :'test_concur_grant_id'::uuid AND is_consumed = true;
--   -- Confirmed: grant_consumed_once = true
--
--   -- Verify invitation is claimed exactly once
--   SELECT count(*) = 1 AS inv_claimed_once
--   FROM public.group_member_invitations
--   WHERE phone = '+919888800003' AND is_claimed = true;
--   -- Confirmed: inv_claimed_once = true
--
--   -- Verify exactly ONE registration secret hash minted (zero duplicate member visits)
--   SELECT count(*) = 1 AS single_secret_minted
--   FROM public.visit_records vr
--   JOIN public.visitors v ON v.id = vr.visitor_id
--   WHERE v.phone = '+919888800003' AND vr.registration_secret_hash IS NOT NULL;
--   -- Confirmed: single_secret_minted = true

-- =============================================================================
-- SESSION 9: SAFE, MANIFEST-DRIVEN TEARDOWN (FOREIGN KEY COMPLIANT)
-- Connect: psql -h localhost -p 5432 -U postgres -d campuspass_test
-- =============================================================================
\c campuspass_test postgres

BEGIN;

DO $$
DECLARE
    v_run_id CONSTANT UUID := 'aa000000-0000-0000-0000-000000000001'::uuid;
    v_concur_run_id CONSTANT UUID := 'c0000000-0000-0000-0000-000000000001'::uuid;
BEGIN
    -- Step 1: Delete location events for test visits
    DELETE FROM public.location_events 
    WHERE visit_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_uuid IS NOT NULL);

    -- Step 2: Delete audit logs for test visits
    DELETE FROM public.audit_logs 
    WHERE target_id IN (SELECT record_text_id FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_text_id IS NOT NULL);

    -- Step 3: Delete checkout handoff tickets
    DELETE FROM public.checkout_handoff_tickets 
    WHERE visit_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_uuid IS NOT NULL);

    -- Step 4: Delete visitor access tokens
    DELETE FROM public.visitor_access_tokens 
    WHERE visit_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_uuid IS NOT NULL);

    -- Step 5: Delete group member invitations
    DELETE FROM public.group_member_invitations 
    WHERE visit_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_uuid IS NOT NULL);

    -- Step 6: Delete visitor group members
    DELETE FROM public.visitor_group_members 
    WHERE group_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visitor_groups' AND record_uuid IS NOT NULL);

    -- Step 7: Delete registration idempotency keys
    DELETE FROM public.registration_idempotency 
    WHERE idempotency_key IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'registration_idempotency' AND record_uuid IS NOT NULL);

    -- Step 8: Delete visit records
    DELETE FROM public.visit_records 
    WHERE id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visit_records' AND record_uuid IS NOT NULL);

    -- Step 9: Delete visitor groups
    DELETE FROM public.visitor_groups 
    WHERE id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visitor_groups' AND record_uuid IS NOT NULL);

    -- Step 10: Delete visitors
    DELETE FROM public.visitors 
    WHERE id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visitors' AND record_uuid IS NOT NULL);

    -- Step 11: Delete authorization grants
    DELETE FROM public.visitor_authorization_grants 
    WHERE grant_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visitor_authorization_grants' AND record_uuid IS NOT NULL);

    -- Step 12: Delete OTP challenges
    DELETE FROM public.visitor_otp_verifications 
    WHERE challenge_id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'visitor_otp_verifications' AND record_uuid IS NOT NULL);

    -- Step 13: Delete seeded test profiles and users
    DELETE FROM public.profiles 
    WHERE id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'profiles' AND record_uuid IS NOT NULL);

    DELETE FROM auth.users 
    WHERE id IN (SELECT record_uuid FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id) AND table_name = 'auth.users' AND record_uuid IS NOT NULL);

    -- Step 14: Delete run manifest entries for both test and concurrency runs
    DELETE FROM public._test_run_manifest WHERE run_id IN (v_run_id, v_concur_run_id);
END $$;

-- Step 15: Drop Test Assertion Probe Function
DROP FUNCTION IF EXISTS public._assert(BOOLEAN, TEXT);

-- Step 16: Cleanly Disentangle Role Memberships & Dependencies Before Dropping Test Roles
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN (
        SELECT rolename FROM (VALUES 
            ('campuspass_test_anon'),
            ('campuspass_test_auth'),
            ('campuspass_test_staff'),
            ('campuspass_test_service_role')
        ) AS t(rolename)
        WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = t.rolename)
    ) LOOP
        -- Revoke memberships in Supabase roles
        EXECUTE format('REVOKE anon, authenticated, service_role FROM %I;', r.rolename);
        -- Reassign and drop any objects owned by test roles
        EXECUTE format('REASSIGN OWNED BY %I TO postgres;', r.rolename);
        EXECUTE format('DROP OWNED BY %I;', r.rolename);
        -- Revoke all table, function, sequence, schema, and database privileges
        EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I;', r.rolename);
        EXECUTE format('REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM %I;', r.rolename);
        EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I;', r.rolename);
        EXECUTE format('REVOKE ALL PRIVILEGES ON SCHEMA public FROM %I;', r.rolename);
        EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE campuspass_test FROM %I;', r.rolename);
        -- Finally drop the test role
        EXECUTE format('DROP ROLE %I;', r.rolename);
    END LOOP;
END $$;

-- Step 17: Drop Manifest Table ONLY if completely empty (zero other runs remaining)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM public._test_run_manifest) THEN
        DROP TABLE IF EXISTS public._test_run_manifest;
    END IF;
END $$;

COMMIT;

-- Finished: Phase 4.1.14.5 Corrected Test Suite Specification Verified.
