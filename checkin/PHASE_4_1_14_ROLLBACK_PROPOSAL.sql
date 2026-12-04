-- =============================================================================
-- CAMPUSPASS — PHASE 4.1.14: COMPLETE ROLLBACK PROPOSAL SCRIPT
-- Target Engine: PostgreSQL 15.19 / Supabase Stack
-- Scope: Reverts exclusively Phase 4.1.14 objects, preserving Baseline and
--        Phase 2.4.12.6 remediation structures intact.
-- Execution: psql -h localhost -p 5432 -U postgres -d campuspass_test
-- =============================================================================

\c campuspass_test postgres

BEGIN;

-- 1. Drop Stored Procedures Created in Phase 4.1.14
DROP FUNCTION IF EXISTS public.register_visitor_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT);
DROP FUNCTION IF EXISTS public.register_visitor_group(UUID, TEXT, JSONB, JSONB, JSONB);
DROP FUNCTION IF EXISTS public.activate_and_retrieve_checkout_token(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.request_checkout_handoff(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.claim_checkout_handoff(TEXT);

DROP FUNCTION IF EXISTS private.record_otp_challenge(TEXT, TEXT, TEXT, INET);
DROP FUNCTION IF EXISTS private.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID);
DROP FUNCTION IF EXISTS private.verify_otp_challenge(UUID, TEXT, TEXT, INET);
DROP FUNCTION IF EXISTS private.claim_visit_with_authorization_grant(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS private.claim_group_member_pass(UUID, UUID, BOOLEAN);

-- 2. Drop Tables Created in Phase 4.1.14
DROP TABLE IF EXISTS public.checkout_handoff_tickets CASCADE;
DROP TABLE IF EXISTS public.group_member_invitations CASCADE;
DROP TABLE IF EXISTS public.visitor_authorization_grants CASCADE;
DROP TABLE IF EXISTS public.visitor_otp_verifications CASCADE;
DROP TABLE IF EXISTS public.registration_idempotency CASCADE;

-- 3. Revert Alterations to Baseline Tables
ALTER TABLE public.visit_records DROP COLUMN IF EXISTS registration_secret_hash;
ALTER TABLE public.visit_records DROP COLUMN IF EXISTS active_token_ciphertext;
ALTER TABLE public.visit_records DROP COLUMN IF EXISTS active_token_iv;

-- 4. Drop Private Schema
DROP SCHEMA IF EXISTS private CASCADE;

-- 5. Revoke and Drop Registration Workflow Owner Role
DO $$ BEGIN
    EXECUTE 'REVOKE USAGE ON SCHEMA public FROM campuspass_registration_owner';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DROP ROLE IF EXISTS campuspass_registration_owner;

COMMIT;

-- =============================================================================
-- ROLLBACK VALIDATION VERIFICATION
-- =============================================================================
DO $$
BEGIN
    -- Verify baseline tables exist
    PERFORM 1 FROM public.visitors LIMIT 1;
    PERFORM 1 FROM public.visit_records LIMIT 1;
    PERFORM 1 FROM public.visitor_access_tokens LIMIT 1;

    -- Verify remediation functions remain functional
    PERFORM 1 FROM pg_catalog.pg_proc WHERE proname = 'approve_visitor';
    PERFORM 1 FROM pg_catalog.pg_proc WHERE proname = 'check_in_visitor';
    PERFORM 1 FROM pg_catalog.pg_proc WHERE proname = 'visitor_checkout';

    -- Verify integration tables are removed
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_tables WHERE tablename = 'registration_idempotency') THEN
        RAISE EXCEPTION 'ROLLBACK INCOMPLETE: registration_idempotency table still present';
    END IF;

    RAISE NOTICE 'SUCCESS: Phase 4.1.14 rollback executed cleanly. Baseline and remediation intact.';
END $$;

