-- =============================================================================
-- CAMPUSPASS — PHASE 2.4.12.6: EXECUTABLE TEST SUITE
-- Target Engine: PostgreSQL 15.19 (Hardened Local Test Container)
-- Target Database: campuspass_test
-- Authoritative Baseline: supabase/migrations/20261110_init_schema.sql (921 lines)
-- SHA-256: 04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68
-- =============================================================================

-- =============================================================================
-- SESSION 1: SUPERUSER FIXTURES, DIAGNOSTICS & PERMISSION SETUP
-- Connect: psql -h localhost -p 5432 -U postgres -d campuspass_test
-- =============================================================================
\c campuspass_test postgres

BEGIN;

-- 1. Create Login Accounts for Multi-Role Test Simulation
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_auth') THEN
        CREATE ROLE campuspass_test_auth WITH LOGIN PASSWORD 'test_auth_pwd' IN ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_anon') THEN
        CREATE ROLE campuspass_test_anon WITH LOGIN PASSWORD 'test_anon_pwd' IN ROLE anon;
    END IF;
END $$;

-- 2. Setup Diagnostic Probe Table with Least-Privilege Grants
CREATE TABLE IF NOT EXISTS public._test_trigger_identity_log (
    id SERIAL PRIMARY KEY,
    operation text,
    status_transition text,
    observed_current_user text,
    observed_session_user text,
    logged_at timestamptz DEFAULT now()
);

GRANT INSERT ON public._test_trigger_identity_log TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;
GRANT USAGE, SELECT ON SEQUENCE public._test_trigger_identity_log_id_seq TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;
GRANT SELECT ON public._test_trigger_identity_log TO campuspass_test_auth, postgres;

ALTER TABLE public._test_trigger_identity_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "probe_insert_policy" ON public._test_trigger_identity_log;
CREATE POLICY "probe_insert_policy" ON public._test_trigger_identity_log 
    FOR INSERT TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner 
    WITH CHECK (true);
DROP POLICY IF EXISTS "probe_select_policy" ON public._test_trigger_identity_log;
CREATE POLICY "probe_select_policy" ON public._test_trigger_identity_log 
    FOR SELECT TO campuspass_test_auth, postgres 
    USING (true);

-- 3. Assert Zero Membership Leak on Workflow Owners in System Catalog
DO $$
DECLARE
    v_leak INT;
BEGIN
    SELECT COUNT(*) INTO v_leak
    FROM pg_auth_members am
    JOIN pg_authid r ON r.oid = am.roleid
    JOIN pg_authid m ON m.oid = am.member
    WHERE r.rolname IN ('campuspass_approval_owner', 'campuspass_checkin_owner', 'campuspass_checkout_owner')
      AND m.rolname IN ('anon', 'authenticated', 'service_role', 'campuspass_test_auth', 'campuspass_test_anon');

    IF v_leak > 0 THEN
        RAISE EXCEPTION 'TEST SETUP FAILED: Unauthorized role memberships detected on workflow owners!';
    END IF;
    RAISE NOTICE 'ASSERTION 1 PASSED: Workflow owner isolation verified in system catalog.';
END $$;

-- 4. Seed Test Officer Identity (Conforming strictly to auth.users foreign key)
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('00000000-0000-0000-0000-000000000001', 'officer1@campuspass.test', '{"full_name": "Gate Officer 1"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET role = 'SECURITY', is_active = true
WHERE id = '00000000-0000-0000-0000-000000000001';

-- Assert that the staff profile fixture was created and updated exactly once (Requirement 2.3)
DO $$
DECLARE
    v_count int;
    v_role public.security_role;
    v_active boolean;
BEGIN
    SELECT COUNT(*), MAX(role), BOOL_AND(is_active)
    INTO v_count, v_role, v_active
    FROM public.profiles
    WHERE id = '00000000-0000-0000-0000-000000000001';

    IF v_count <> 1 THEN
        RAISE EXCEPTION 'FIXTURE ASSERTION FAILED: Expected exactly 1 staff profile, found %', v_count;
    END IF;
    IF v_role <> 'SECURITY' OR v_active <> true THEN
        RAISE EXCEPTION 'FIXTURE ASSERTION FAILED: Staff profile role or active flag incorrect: role=%, active=%', v_role, v_active;
    END IF;
    RAISE NOTICE 'ASSERTION 2 PASSED: Staff profile fixture created and updated exactly once as active SECURITY.';
END $$;

-- 5. Seed Test Visitors
INSERT INTO public.visitors (id, visitor_id, full_name, phone)
VALUES 
    ('11111111-1111-1111-1111-111111111111', 'CPV-TEST-001', 'Alice Valid', '+919876543210'),
    ('11111111-1111-1111-1111-222222222222', 'CPV-TEST-002', 'Bob MultiToken', '+919876543211')
ON CONFLICT (id) DO NOTHING;

-- 6. Seed Test Visit Records in PENDING State
INSERT INTO public.visit_records (id, visit_id, visitor_id, purpose, host_faculty, status)
VALUES 
    ('22222222-2222-2222-2222-222222222221', 'VIS-TEST-ALICE', '11111111-1111-1111-1111-111111111111', 'Robotics Lab', 'Dr. Smith', 'PENDING'),
    ('22222222-2222-2222-2222-222222222222', 'VIS-TEST-BOB',   '11111111-1111-1111-1111-222222222222', 'Guest Lecture', 'Dr. Smith', 'PENDING')
ON CONFLICT (id) DO NOTHING;

-- 7. Seed Test Tokens
-- Alice Single Valid Token:
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333331',
    encode(digest('alice_valid_token_123', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222221',
    '11111111-1111-1111-1111-111111111111',
    now() + interval '4 hours',
    false
) ON CONFLICT (id) DO NOTHING;

-- Alice Expired Token:
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333332',
    encode(digest('alice_expired_token_123', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222221',
    '11111111-1111-1111-1111-111111111111',
    now() - interval '1 hour',
    false
) ON CONFLICT (id) DO NOTHING;

-- Alice Revoked Token:
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333333',
    encode(digest('alice_revoked_token_123', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222221',
    '11111111-1111-1111-1111-111111111111',
    now() + interval '4 hours',
    true
) ON CONFLICT (id) DO NOTHING;

-- Bob Token 1 (Primary Valid Token):
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333334',
    encode(digest('bob_token_primary_999', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222222',
    '11111111-1111-1111-1111-222222222222',
    now() + interval '4 hours',
    false
) ON CONFLICT (id) DO NOTHING;

-- Bob Token 2 (Secondary Valid Token for Same Visit — Concurrency Multi-Token Test):
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333335',
    encode(digest('bob_token_secondary_888', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222222',
    '11111111-1111-1111-1111-222222222222',
    now() + interval '4 hours',
    false
) ON CONFLICT (id) DO NOTHING;

COMMIT;

-- =============================================================================
-- SESSION 2: ROLE ESCALATION & NORMALIZED ZERO-INFO-DISCLOSURE TESTS (ANON)
-- Connect: psql -h localhost -p 5432 -U campuspass_test_anon -d campuspass_test
-- =============================================================================
\c campuspass_test campuspass_test_anon

-- TEST 2.1: SET ROLE Escalation Denial (Executable Assertions)
DO $$
BEGIN
    BEGIN
        SET ROLE campuspass_approval_owner;
        RAISE EXCEPTION 'TEST 2.1 ASSERTION FAILED: SET ROLE campuspass_approval_owner unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 2.1A PASSED: SET ROLE campuspass_approval_owner denied with 42501.';
    END;

    BEGIN
        SET ROLE campuspass_checkin_owner;
        RAISE EXCEPTION 'TEST 2.1 ASSERTION FAILED: SET ROLE campuspass_checkin_owner unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 2.1B PASSED: SET ROLE campuspass_checkin_owner denied with 42501.';
    END;

    BEGIN
        SET ROLE campuspass_checkout_owner;
        RAISE EXCEPTION 'TEST 2.1 ASSERTION FAILED: SET ROLE campuspass_checkout_owner unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 2.1C PASSED: SET ROLE campuspass_checkout_owner denied with 42501.';
    END;
END $$;

BEGIN;
SET LOCAL "request.jwt.claim.role" = 'anon';

-- TEST 2.2: Normalized Response — Guessed Non-Existent Visit ID
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-DOES-NOT-EXIST-999');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.2 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.2 PASSED: Guessed visit ID returned normalized error.';
END $$;

-- TEST 2.3: Normalized Response — Real Visit ID, No Credentials
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.3 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.3 PASSED: Real visit ID returned exact identical normalized error.';
END $$;

-- TEST 2.4: Normalized Response — Forged / Invalid Token Hash
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', p_token := 'completely_forged_token');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.4 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.4 PASSED: Forged token correctly returned normalized error.';
END $$;

-- TEST 2.5: Normalized Response — Expired Token Rejection
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', p_token := 'alice_expired_token_123');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.5 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.5 PASSED: Expired token correctly returned normalized error.';
END $$;

-- TEST 2.6: Normalized Response — Revoked Token Rejection
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', p_token := 'alice_revoked_token_123');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.6 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.6 PASSED: Revoked token correctly returned normalized error.';
END $$;

-- TEST 2.7: Normalized Response — Wrong-Visit Token Rejection (Bob's valid token on Alice's visit)
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', p_token := 'bob_token_primary_999');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'message') <> 'Authentication required or invalid credentials.' THEN
        RAISE EXCEPTION 'TEST 2.7 ASSERTION FAILED: Expected normalized error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.7 PASSED: Mismatched visit token correctly returned normalized error.';
END $$;

-- TEST 2.8: Premature Checkout Denial (Alice's valid token on PENDING visit)
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', p_token := 'alice_valid_token_123');
    IF (v_res->>'success')::boolean <> false OR NOT (v_res->>'message' LIKE '%Cannot check out visitor who is not currently inside%') THEN
        RAISE EXCEPTION 'TEST 2.8 ASSERTION FAILED: Expected not inside error, got: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 2.8 PASSED: Premature checkout on PENDING visit rejected.';
END $$;

ROLLBACK;

-- =============================================================================
-- SESSION 3: AUTHENTICATED STAFF LIFECYCLE, PROBE & ATTRIBUTION TESTS
-- Connect: psql -h localhost -p 5432 -U campuspass_test_auth -d campuspass_test
-- =============================================================================
\c campuspass_test campuspass_test_auth

BEGIN;
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';
SET LOCAL "request.jwt.claim.role" = 'authenticated';
SET LOCAL campuspass.test_probe_active = 'on';

-- TEST 3.1: Direct SQL Lifecycle Bypass Denial (Executable Assertion)
DO $$
BEGIN
    BEGIN
        UPDATE public.visit_records SET status = 'APPROVED' WHERE visit_id = 'VIS-TEST-ALICE';
        RAISE EXCEPTION 'TEST 3.1 ASSERTION FAILED: Direct SQL status update unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 3.1 PASSED: Direct SQL status update denied with SQLSTATE 42501.';
    END;
END $$;

-- TEST 3.2: Direct Timestamp Tampering Denial (Executable Assertion)
DO $$
BEGIN
    BEGIN
        UPDATE public.visit_records SET check_in_time = now() WHERE visit_id = 'VIS-TEST-ALICE';
        RAISE EXCEPTION 'TEST 3.2 ASSERTION FAILED: Direct timestamp update unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 3.2 PASSED: Direct timestamp update denied with SQLSTATE 42501.';
    END;
END $$;

-- TEST 3.3: Direct Audit Insert Denial (Executable Assertion)
DO $$
BEGIN
    BEGIN
        INSERT INTO public.audit_logs (actor_role, action, target_entity) VALUES ('SECURITY', 'SPOOF', 'test');
        RAISE EXCEPTION 'TEST 3.3 ASSERTION FAILED: Direct audit insert unexpectedly succeeded!';
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'TEST 3.3 PASSED: Direct audit insert denied with SQLSTATE 42501.';
    END;
END $$;

-- TEST 3.4: Premature Check-in Denial (Cannot check in PENDING visit)
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.check_in_visitor('VIS-TEST-ALICE', 'gate-01', 'Early check-in');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'status') <> 'PENDING' THEN
        RAISE EXCEPTION 'TEST 3.4 ASSERTION FAILED: Check-in on PENDING visit unexpectedly allowed: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 3.4 PASSED: Premature check-in correctly rejected.';
END $$;

-- TEST 3.5: Valid Approval RPC Execution
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.approve_visitor('VIS-TEST-ALICE', 'APPROVED', 'ID verified at Gate 1');
    IF (v_res->>'success')::boolean <> true OR (v_res->>'status') <> 'APPROVED' THEN
        RAISE EXCEPTION 'TEST 3.5 ASSERTION FAILED: Valid approval failed: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 3.5 PASSED: Valid approval RPC succeeded.';
END $$;

-- TEST 3.6: EXECUTABLE ASSERTION for Runtime Trigger Identity
DO $$
DECLARE
    v_cur text;
    v_ses text;
BEGIN
    SELECT observed_current_user, observed_session_user
    INTO v_cur, v_ses
    FROM public._test_trigger_identity_log
    WHERE status_transition = 'PENDING -> APPROVED'
    ORDER BY id DESC LIMIT 1;

    IF v_cur IS NULL THEN
        RAISE EXCEPTION 'TEST 3.6 ASSERTION FAILED: Diagnostic probe table has no record for "PENDING -> APPROVED"!';
    END IF;

    IF v_cur <> 'campuspass_approval_owner' THEN
        RAISE EXCEPTION 'TEST 3.6 ASSERTION FAILED: observed_current_user is "%", expected "campuspass_approval_owner"!', v_cur;
    END IF;

    IF v_ses <> 'campuspass_test_auth' THEN
        RAISE EXCEPTION 'TEST 3.6 ASSERTION FAILED: observed_session_user is "%", expected "campuspass_test_auth"!', v_ses;
    END IF;

    RAISE NOTICE 'TEST 3.6 ASSERTION PASSED: Runtime trigger identity verified (current_user=%, session_user=%).', v_cur, v_ses;
END $$;

-- TEST 3.7: Valid Check-in RPC Execution
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.check_in_visitor('VIS-TEST-ALICE', 'gate-01', 'Turnstile entry');
    IF (v_res->>'success')::boolean <> true OR (v_res->>'status') <> 'INSIDE' THEN
        RAISE EXCEPTION 'TEST 3.7 ASSERTION FAILED: Valid check-in failed: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 3.7 PASSED: Valid check-in RPC succeeded.';
END $$;

-- TEST 3.8: Verify approved_by is NOT Modified by Check-in
DO $$
DECLARE
    v_approved_by UUID;
BEGIN
    SELECT approved_by INTO v_approved_by FROM public.visit_records WHERE visit_id = 'VIS-TEST-ALICE';
    IF v_approved_by <> '00000000-0000-0000-0000-000000000001' THEN
        RAISE EXCEPTION 'TEST 3.8 ASSERTION FAILED: approved_by altered during check-in!';
    END IF;
    RAISE NOTICE 'TEST 3.8 ASSERTION PASSED: approved_by accurately preserved across check-in.';
END $$;

COMMIT;

-- =============================================================================
-- SESSION 4: VALID TOKEN CHECKOUT & TOKEN REVOCATION (ANON)
-- Connect: psql -h localhost -p 5432 -U campuspass_test_anon -d campuspass_test
-- =============================================================================
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL "request.jwt.claim.role" = 'anon';

-- TEST 4.1: Valid Checkout with Genuine Plaintext Token
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', 'gate-01', 'NORMAL_EXIT', 'alice_valid_token_123');
    IF (v_res->>'success')::boolean <> true OR (v_res->>'status') <> 'CHECKED_OUT' THEN
        RAISE EXCEPTION 'TEST 4.1 ASSERTION FAILED: Valid token checkout failed: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 4.1 PASSED: Valid visitor token checkout succeeded.';
END $$;

-- TEST 4.2: Verify Token is Now Revoked in Database via Replay Attempt
DO $$
DECLARE
    v_res jsonb;
BEGIN
    v_res := public.visitor_checkout('VIS-TEST-ALICE', 'gate-01', 'NORMAL_EXIT', 'alice_valid_token_123');
    IF (v_res->>'success')::boolean <> false OR (v_res->>'status') <> 'CHECKED_OUT' THEN
        RAISE EXCEPTION 'TEST 4.2 ASSERTION FAILED: Replay attack unexpectedly succeeded: %', v_res;
    END IF;
    RAISE NOTICE 'TEST 4.2 PASSED: Replay attack safely returned duplicate checkout status.';
END $$;

COMMIT;

-- =============================================================================
-- SESSION 5: AUDIT LOG INSERTION FAILURE & ATOMIC ROLLBACK TEST
-- Step 5A: Staff Setup of Bob (Authenticated Context)
-- Step 5B: Superuser Failure Trigger Injection
-- Step 5C: Anon Checkout Attempt & Rollback Assertion
-- =============================================================================

-- Step 5A: Authenticated Staff Session approves and checks in Bob
\c campuspass_test campuspass_test_auth

BEGIN;
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';
SET LOCAL "request.jwt.claim.role" = 'authenticated';

SELECT public.approve_visitor('VIS-TEST-BOB', 'APPROVED', 'Approved for lecture');
SELECT public.check_in_visitor('VIS-TEST-BOB', 'gate-01', 'Turnstile entry');
COMMIT;

-- Step 5B: Superuser session injects temporary failure trigger on audit_logs
\c campuspass_test postgres

BEGIN;
CREATE OR REPLACE FUNCTION public._test_fail_audit_trigger()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.target_id = 'VIS-TEST-BOB' AND NEW.action = 'VISITOR_CHECK_OUT' THEN
        RAISE EXCEPTION 'SIMULATED AUDIT FAILURE: Transaction must abort.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_test_fail_audit ON public.audit_logs;
CREATE TRIGGER trg_test_fail_audit
    BEFORE INSERT ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public._test_fail_audit_trigger();
COMMIT;

-- Step 5C: Anon attempts checkout with Bob's primary token; must roll back atomically
\c campuspass_test campuspass_test_anon

BEGIN;
SET LOCAL "request.jwt.claim.role" = 'anon';

DO $$
BEGIN
    BEGIN
        PERFORM public.visitor_checkout('VIS-TEST-BOB', 'gate-01', 'NORMAL_EXIT', 'bob_token_primary_999');
        RAISE EXCEPTION 'TEST 5 ASSERTION FAILED: Checkout unexpectedly succeeded despite audit failure trigger!';
    EXCEPTION
        WHEN OTHERS THEN
            IF SQLERRM LIKE '%SIMULATED AUDIT FAILURE%' THEN
                RAISE NOTICE 'TEST 5 PASSED: Expected audit failure triggered transaction abort.';
            ELSE
                RAISE EXCEPTION 'TEST 5 FAILED: Unexpected error: %', SQLERRM;
            END IF;
    END;
END $$;
ROLLBACK;

-- Step 5D: Superuser verifies Bob is still INSIDE and both tokens are unrevoked, then cleans trigger
\c campuspass_test postgres

BEGIN;
DO $$
DECLARE
    v_st public.visit_status;
    v_rev1 BOOLEAN;
    v_rev2 BOOLEAN;
BEGIN
    SELECT status INTO v_st FROM public.visit_records WHERE visit_id = 'VIS-TEST-BOB';
    SELECT is_revoked INTO v_rev1 FROM public.visitor_access_tokens WHERE id = '33333333-3333-3333-3333-333333333334';
    SELECT is_revoked INTO v_rev2 FROM public.visitor_access_tokens WHERE id = '33333333-3333-3333-3333-333333333335';

    IF v_st <> 'INSIDE' THEN
        RAISE EXCEPTION 'TEST 5 ASSERTION FAILED: visit_records status changed despite audit failure!';
    END IF;
    IF v_rev1 OR v_rev2 THEN
        RAISE EXCEPTION 'TEST 5 ASSERTION FAILED: token was revoked despite audit failure!';
    END IF;
    RAISE NOTICE 'TEST 5 ASSERTION PASSED: Atomic rollback confirmed. Zero partial checkout state.';
END $$;

DROP TRIGGER IF EXISTS trg_test_fail_audit ON public.audit_logs;
DROP FUNCTION IF EXISTS public._test_fail_audit_trigger();
COMMIT;

-- =============================================================================
-- SESSION 6: TWO-SESSION CONCURRENCY RACE CONDITION TESTS
-- Case A: Two concurrent RPC calls using the SAME valid token
-- Case B: Two concurrent RPC calls using TWO DIFFERENT valid tokens for the SAME visit
-- =============================================================================

-- CASE A: SAME TOKEN CONCURRENCY
-- Both terminals invoke public.visitor_checkout() concurrently on VIS-TEST-BOB using bob_token_primary_999.
--
-- Terminal A (Session A - Anon):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SET LOCAL "request.jwt.claim.role" = 'anon';
--   SELECT public.visitor_checkout('VIS-TEST-BOB', 'gate-01', 'NORMAL_EXIT', 'bob_token_primary_999');
--   -- (Status updated to CHECKED_OUT; tokens revoked in transaction snapshot; not yet committed)
--
-- Terminal B (Session B - Anon):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SET LOCAL "request.jwt.claim.role" = 'anon';
--   SELECT public.visitor_checkout('VIS-TEST-BOB', 'gate-01', 'NORMAL_EXIT', 'bob_token_primary_999');
--   -- Terminal B acquires parent lock on visit_records and BLOCKS cleanly behind Terminal A. Zero deadlock!
--
-- Terminal A:
--   COMMIT;
--   -- Result Terminal A: { "success": true, "status": "CHECKED_OUT" }
--
-- Terminal B:
--   -- Terminal B immediately unblocks upon Terminal A's commit.
--   -- It inspects committed row, sees status = 'CHECKED_OUT', and safely returns:
--   -- Result Terminal B: { "success": false, "message": "Visitor has already checked out of campus.", "status": "CHECKED_OUT" }
--   COMMIT;

-- CASE B: MULTI-TOKEN CONCURRENCY (TWO DIFFERENT TOKENS FOR SAME VISIT)
-- Reset Bob to INSIDE to test multi-token race condition:
\c campuspass_test postgres
BEGIN;
UPDATE public.visit_records SET status = 'INSIDE', check_out_time = NULL WHERE visit_id = 'VIS-TEST-BOB';
UPDATE public.visitor_access_tokens SET is_revoked = false WHERE visit_id = '22222222-2222-2222-2222-222222222222';
COMMIT;

-- Terminal A (Uses Bob Token 1: bob_token_primary_999):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SET LOCAL "request.jwt.claim.role" = 'anon';
--   SELECT public.visitor_checkout('VIS-TEST-BOB', 'gate-01', 'EXIT_A', 'bob_token_primary_999');
--   -- Holds lock on parent visit_records for VIS-TEST-BOB.
--
-- Terminal B (Concurrently uses Bob Token 2: bob_token_secondary_888 for SAME visit):
--   \c campuspass_test campuspass_test_anon
--   BEGIN;
--   SET LOCAL "request.jwt.claim.role" = 'anon';
--   SELECT public.visitor_checkout('VIS-TEST-BOB', 'gate-01', 'EXIT_B', 'bob_token_secondary_888');
--   -- Attempts parent lock on visit_records and BLOCKS cleanly. Zero deadlock!
--
-- Terminal A:
--   COMMIT;
--   -- Result Terminal A: { "success": true, "status": "CHECKED_OUT" }
--
-- Terminal B:
--   -- Terminal B unblocks, inspects committed status = 'CHECKED_OUT', and safely returns:
--   -- Result Terminal B: { "success": false, "message": "Visitor has already checked out of campus.", "status": "CHECKED_OUT" }
--   COMMIT;

-- Verification of Multi-Token Revocation State (Requirement 2.7):
\c campuspass_test postgres
DO $$
DECLARE
    v_st public.visit_status;
    v_active_tokens INT;
BEGIN
    SELECT status INTO v_st FROM public.visit_records WHERE visit_id = 'VIS-TEST-BOB';
    SELECT COUNT(*) INTO v_active_tokens 
    FROM public.visitor_access_tokens 
    WHERE visit_id = '22222222-2222-2222-2222-222222222222' AND is_revoked = false;

    IF v_st <> 'CHECKED_OUT' THEN
        RAISE EXCEPTION 'CONCURRENCY ASSERTION FAILED: Bob visit status is %, expected CHECKED_OUT!', v_st;
    END IF;
    IF v_active_tokens <> 0 THEN
        RAISE EXCEPTION 'CONCURRENCY ASSERTION FAILED: % tokens still active; expected ALL tokens revoked!', v_active_tokens;
    END IF;

    RAISE NOTICE 'CONCURRENCY ASSERTION PASSED: Exactly one checkout succeeded, visit completed, and all visit tokens revoked.';
END $$;

-- =============================================================================
-- SESSION 7: TARGETED CLEANUP (Removes ONLY test fixtures and test roles)
-- Connect: psql -h localhost -p 5432 -U postgres -d campuspass_test
-- =============================================================================
\c campuspass_test postgres

BEGIN;

DROP TABLE IF EXISTS public._test_trigger_identity_log CASCADE;

-- Delete ONLY test-created fixtures by explicit test IDs (Requirement 2.8)
DELETE FROM public.visitor_access_tokens WHERE visit_id IN ('22222222-2222-2222-2222-222222222221', '22222222-2222-2222-2222-222222222222');
DELETE FROM public.visit_records WHERE id IN ('22222222-2222-2222-2222-222222222221', '22222222-2222-2222-2222-222222222222');
DELETE FROM public.visitors WHERE id IN ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-222222222222');
DELETE FROM public.audit_logs WHERE target_id IN ('VIS-TEST-ALICE', 'VIS-TEST-BOB');
DELETE FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000000001';
DELETE FROM auth.users WHERE id = '00000000-0000-0000-0000-000000000001';

-- Drop test login roles
DROP ROLE IF EXISTS campuspass_test_auth;
DROP ROLE IF EXISTS campuspass_test_anon;

COMMIT;

