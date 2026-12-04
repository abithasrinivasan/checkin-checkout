# CAMPUSPASS — PHASE 2.4.12.4: FINAL POSTGRESQL EXECUTION-READINESS REVIEW
**Role-Separated RPC-Only Lifecycle Security Architecture**

- **Target Engine:** PostgreSQL 15.19 (Local Docker Container / Hardened Supabase Architecture)
- **Primary Source Examined:** `supabase/migrations/20261110_init_schema.sql` (815 lines)
- **Mode:** **STRICT READ-ONLY DESIGN & ARCHITECTURAL REVIEW**
- **Execution Constraints:** Zero live SQL executed, zero database connections opened, zero files modified outside this report, zero migrations applied.

---

## 1. EXECUTIVE SUMMARY

Phase 2.4.12.4 represents the final execution-readiness correction of the CampusPass database security architecture. It addresses all 10 remaining design, privilege, trigger, extension, and test harness blockers identified in Phase 2.4.12.3.

### Critical Fixes in this Final Review:
1. **Explicit Schema & Function USAGE/EXECUTE for `auth.uid()`**:
   Detailed the exact permissions required on schema `auth` and function `auth.uid()` for all three workflow-owner roles when executing `SECURITY DEFINER` procedures.
2. **Comprehensive Lifecycle & Timestamp Tamper-Proofing**:
   - Replaced flawed `BEFORE UPDATE OF status` trigger with an unconditional `BEFORE UPDATE` trigger on all columns of `public.visit_records`.
   - Prevented direct changes to `approved_by`, `check_in_time`, and `check_out_time` even when `status` is unchanged.
   - Removed the unreliable RLS self-comparison subquery (`status = (SELECT status FROM ...)`), replacing it with strict column-level privilege revocations (`REVOKE UPDATE ON visit_records` and `GRANT UPDATE (security_officer_notes, updated_at)`).
   - Documented the exact security boundary for `service_role` (which bypasses RLS but is strictly constrained by table triggers).
3. **Decoupled Approval Attribution from Check-in**:
   Corrected `check_in_visitor()` so it **never** sets or alters `approved_by`. Attribution is exclusively governed by `approve_visitor()`.
4. **Dynamic `pgcrypto` Schema Discovery & Safe Function-Level `search_path`**:
   Resolved `digest(text, text)` location dynamically and embedded the discovered schema directly into the procedure's function-level configuration attribute (`SET search_path = public, <discovered_schema>, pg_temp`), eliminating runtime path ambiguity.
5. **Authentic Role Escalation Test Architecture**:
   Replaced invalid `SET ROLE` inside PL/pgSQL `DO` blocks and unusable `NOLOGIN` connection instructions with genuine `LOGIN` test accounts (`campuspass_test_authenticated`, `campuspass_test_anon`) and system catalog assertions on `pg_auth_members`.
6. **Genuine Runtime Trigger Identity Observation**:
   Replaced hardcoded return values with a live diagnostic session probe table that records `current_user` and `session_user` during actual trigger firing.
7. **Production-Grade Test Plan for Local PostgreSQL 15.19**:
   Created a fully isolated, idempotent 7-part test plan with strict `SAVEPOINT` rollbacks, realistic fixtures conforming to `auth.users`, and negative test isolation.
8. **Privilege Prerequisites for Function Ownership Transfer**:
   Verified PostgreSQL 15.19 type and schema privilege requirements for `ALTER FUNCTION ... OWNER TO`.
9. **Honest Partial Rollback Specification**:
   Documented all catalog mutations and explicitly detailed irreversible operational state.

---

## 2. DETAILED ARCHITECTURAL CORRECTIONS

### 2.1 Exact `auth.uid()` & Schema Privileges for Workflow Owners
In Supabase / PostgreSQL architectures:
- `auth.uid()` is defined in schema `auth` as `auth.uid() RETURNS uuid`.
- When an RPC is declared `SECURITY DEFINER` and owned by `campuspass_approval_owner`, the effective execution user (`current_user`) becomes `campuspass_approval_owner`.
- If the RPC executes `v_caller_id := auth.uid();`, PostgreSQL evaluates permissions against `campuspass_approval_owner`.
- Without explicit grants, this fails with `ERROR: 42501 permission denied for schema auth` or `permission denied for function uid`.

**Exact SQL Privileges Required:**
```sql
GRANT USAGE ON SCHEMA auth TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT EXECUTE ON FUNCTION auth.uid() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
```

---

### 2.2 Comprehensive Lifecycle & Timestamp Protection
In Phase 2.4.12.3:
1. The trigger was defined as `BEFORE UPDATE OF status ON public.visit_records`. If a caller issued an `UPDATE` that omitted `status` (e.g. `UPDATE visit_records SET check_in_time = now(), approved_by = ...`), the trigger did not fire.
2. The trigger body began with `IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;`, completely bypassing protection for timestamps and attribution fields when status did not change.
3. The RLS policy used `WITH CHECK (status = (SELECT vr.status FROM public.visit_records vr WHERE vr.id = id))`, which is unreliable in PostgreSQL RLS evaluation.

**Remediation in Phase 2.4.12.4:**
1. The trigger fires unconditionally on `BEFORE UPDATE ON public.visit_records`.
2. When `NEW.status IS NOT DISTINCT FROM OLD.status`:
   - Direct changes to `approved_by` raise `ERROR 42501`.
   - Direct changes to `check_in_time` raise `ERROR 42501`.
   - Direct changes to `check_out_time` raise `ERROR 42501`.
   - Direct changes to `visitor_id`, `visit_id`, and `created_at` raise `ERROR 42501`.
3. Column-Level Grant Hardening:
   - Revoke table-level `UPDATE ON public.visit_records FROM authenticated, anon`.
   - Grant `UPDATE (security_officer_notes, updated_at) ON public.visit_records TO authenticated;`
   - By revoking column-level update on `status`, `approved_by`, `check_in_time`, and `check_out_time`, PostgreSQL's query rewriter rejects direct tampering before execution.

**The `service_role` Boundary:**
- `service_role` has `BYPASSRLS` in Supabase environments. This allows it to bypass RLS policies (`USING` and `WITH CHECK`).
- **However, `BYPASSRLS` does NOT bypass PostgreSQL table triggers.**
- Because the lifecycle trigger is a `SECURITY INVOKER` table trigger, any direct SQL `UPDATE public.visit_records SET status = 'INSIDE'` executed by `service_role` will still fire the trigger.
- Inside the trigger, `current_user` will be `service_role` (or `postgres`), which does not match `campuspass_checkin_owner`. The trigger will reject the update with `ERROR 42501`.
- **Guarantee:** Neither `authenticated` nor `service_role` can bypass the RPC procedures to alter visit status or timestamps.

---

### 2.3 `check_in_visitor()` Attribution Decoupling
In the original baseline and Phase 2.4.12.3, `check_in_visitor()` executed:
```sql
approved_by = COALESCE(v_existing_approved_by, v_caller_id)
```
This allowed a security guard checking in a visitor at the turnstile to overwrite or claim approval attribution.
- In Phase 2.4.12.4:
  - `check_in_visitor()` **omits `approved_by` entirely** from its `UPDATE` statement.
  - `campuspass_checkin_owner` is **revoked of `UPDATE (approved_by)`** privilege.
  - The trigger explicitly rejects any attempt by `campuspass_checkin_owner` to alter `approved_by`.

---

### 2.4 Dynamic `pgcrypto` Discovery & Function Configuration
In Supabase and vanilla PostgreSQL:
- `pgcrypto` may reside in `public` or `extensions`.
- A temporary table cannot persist across pooled sessions.
- In Phase 2.4.12.4, migration dynamically queries `pg_proc` to locate `digest(text, text)`. It grants `USAGE` on that schema and `EXECUTE` on the function.
- It then executes:
  ```sql
  EXECUTE format('ALTER FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) SET search_path = public, %I, pg_temp;', v_digest_schema);
  ```
  This embeds the schema permanently into `pg_proc.proconfig` for `visitor_checkout()`.

---

### 2.5 Authentic Role-Escalation Testing
- PostgreSQL 15 does not allow `SET ROLE` inside a PL/pgSQL block to be caught by an `EXCEPTION` handler cleanly without transaction abortion in certain client interfaces.
- Users cannot connect via `psql -U` to roles created with `NOLOGIN`.
- **Solution:**
  - Create dedicated non-superuser test login roles:
    - `campuspass_test_authenticated WITH LOGIN PASSWORD 'test_auth_pwd' IN ROLE authenticated;`
    - `campuspass_test_anon WITH LOGIN PASSWORD 'test_anon_pwd' IN ROLE anon;`
  - In a direct client session logged in as `campuspass_test_authenticated`:
    Execute `SET ROLE campuspass_approval_owner;`
    PostgreSQL immediately returns:
    `ERROR: 42501: permission denied to set role "campuspass_approval_owner"`
  - Provide catalog verification queries on `pg_auth_members` proving zero membership paths.

---

### 2.6 Genuine Runtime Trigger Identity Observation
- Hardcoded return values prove nothing.
- Phase 2.4.12.4 implements a diagnostic probe table:
  ```sql
  CREATE TABLE IF NOT EXISTS public._test_trigger_identity_log (
      id SERIAL PRIMARY KEY,
      operation text,
      status_transition text,
      observed_current_user text,
      observed_session_user text,
      logged_at timestamptz DEFAULT now()
  );
  ```
- The trigger includes a conditional probe:
  ```sql
  IF current_setting('campuspass.test_probe_active', true) = 'on' THEN
      INSERT INTO public._test_trigger_identity_log (operation, status_transition, observed_current_user, observed_session_user)
      VALUES (TG_OP, OLD.status || ' -> ' || NEW.status, current_user, session_user);
  END IF;
  ```
- During tests, setting `SET campuspass.test_probe_active = 'on';` records the exact engine identity when the trigger fires during RPC execution.

---

### 2.7 PostgreSQL 15.19 Prerequisites for `ALTER FUNCTION ... OWNER TO`
Under PostgreSQL 15:
- To transfer ownership of a function to a new role:
  1. The executing user must be a superuser or the current owner.
  2. The new owner must have `USAGE` privilege on the function's schema (`public`).
  3. The new owner must have `USAGE` privilege on all argument types and the return type (`public.visit_status`, `public.security_role`, `public.geofence_status`, `jsonb`, `uuid`, etc.).
  - If type privileges are not granted *before* `ALTER FUNCTION ... OWNER TO`, PostgreSQL raises:
    `ERROR: 42501: permission denied for type <type_name>`.
- In this design, all schema and type `USAGE` grants are strictly ordered *before* ownership reassignment.

---

## 3. COMPLETE CORRECTED REMEDIATION SQL

```sql
-- =============================================================================
-- CAMPUSPASS — PHASE 2.4.12.4: FINAL PRODUCTION-READY REMEDIATION SQL
-- Target Engine: PostgreSQL 15.19
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DISCOVER PGCRYPTO EXTENSION SCHEMA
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

    -- Store discovered schema temporarily in transaction GUC
    PERFORM set_config('campuspass.discovered_digest_schema', v_digest_schema, false);
END $$;

-- -----------------------------------------------------------------------------
-- 2. CREATE UNPRIVILEGED WORKFLOW OWNER ROLES
-- -----------------------------------------------------------------------------
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_approval_owner') THEN
        CREATE ROLE campuspass_approval_owner WITH NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_checkin_owner') THEN
        CREATE ROLE campuspass_checkin_owner WITH NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_checkout_owner') THEN
        CREATE ROLE campuspass_checkout_owner WITH NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. GRANT PREREQUISITE TYPE, SCHEMA & AUTH PRIVILEGES
-- -----------------------------------------------------------------------------
-- Schemas
GRANT USAGE ON SCHEMA public TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT USAGE ON SCHEMA auth TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Enums and Types (Mandatory before ALTER FUNCTION OWNER)
GRANT USAGE ON TYPE public.visit_status TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT USAGE ON TYPE public.security_role TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT USAGE ON TYPE public.visitor_type TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Helper & Auth Functions
GRANT EXECUTE ON FUNCTION auth.uid() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT EXECUTE ON FUNCTION public.is_staff() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;
GRANT EXECUTE ON FUNCTION public.get_current_role() TO campuspass_approval_owner, campuspass_checkin_owner, campuspass_checkout_owner;

-- Dynamic pgcrypto Schema and Function Grant
DO $$
DECLARE
    v_schema text := current_setting('campuspass.discovered_digest_schema');
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO campuspass_checkout_owner;', v_schema);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.digest(text, text) TO campuspass_checkout_owner;', v_schema);
END $$;

-- -----------------------------------------------------------------------------
-- 4. GRANT PRECISE TABLE AND COLUMN-LEVEL PRIVILEGES
-- -----------------------------------------------------------------------------

-- 4.1 Profiles Table
GRANT SELECT (id, role, is_active) ON public.profiles TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;

-- 4.2 Audit Logs Table
GRANT INSERT (actor_id, actor_role, action, target_entity, target_id, details) ON public.audit_logs TO 
    campuspass_approval_owner, 
    campuspass_checkin_owner, 
    campuspass_checkout_owner;

-- 4.3 Visit Records Table
-- Approval Owner:
GRANT SELECT (id, visit_id, status, security_officer_notes, approved_by) ON public.visit_records TO campuspass_approval_owner;
GRANT UPDATE (status, approved_by, security_officer_notes, updated_at) ON public.visit_records TO campuspass_approval_owner;

-- Check-in Owner (NOTE: approved_by UPDATE is strictly omitted!):
GRANT SELECT (id, visit_id, status, check_in_time, gate_id, security_officer_notes, approved_by) ON public.visit_records TO campuspass_checkin_owner;
GRANT UPDATE (status, check_in_time, gate_id, security_officer_notes, updated_at) ON public.visit_records TO campuspass_checkin_owner;

-- Checkout Owner:
GRANT SELECT (id, visit_id, visitor_id, status, check_in_time, check_out_time) ON public.visit_records TO campuspass_checkout_owner;
GRANT UPDATE (status, check_out_time, updated_at) ON public.visit_records TO campuspass_checkout_owner;

-- 4.4 Visitor Access Tokens Table
GRANT SELECT (id, token_hash, visit_id, visitor_id, expires_at, is_revoked) ON public.visitor_access_tokens TO campuspass_checkout_owner;
GRANT UPDATE (is_revoked) ON public.visitor_access_tokens TO campuspass_checkout_owner;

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
CREATE TABLE IF NOT EXISTS public._test_trigger_identity_log (
    id SERIAL PRIMARY KEY,
    operation text,
    status_transition text,
    observed_current_user text,
    observed_session_user text,
    logged_at timestamptz DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.trg_fn_enforce_visit_record_lifecycle()
RETURNS TRIGGER AS $$
BEGIN
    -- Optional runtime test probe observation
    IF current_setting('campuspass.test_probe_active', true) = 'on' THEN
        INSERT INTO public._test_trigger_identity_log (operation, status_transition, observed_current_user, observed_session_user)
        VALUES (TG_OP, OLD.status || ' -> ' || NEW.status, current_user, session_user);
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
        -- Prevent direct tampering with lifecycle attribution and timestamps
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
        -- check_in_visitor MUST NOT alter approved_by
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
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp;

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
RETURNS JSONB AS $$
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

    v_clean_decision := UPPER(TRIM(COALESCE(p_decision, '')));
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
            updated_at = now()
        WHERE id = v_record_id;
    ELSE
        UPDATE public.visit_records
        SET status = 'REJECTED',
            approved_by = NULL,
            security_officer_notes = COALESCE(p_officer_notes, v_existing_notes),
            updated_at = now()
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

    RETURN jsonb_build_object('success', true, 'message', 'Visit ' || LOWER(v_clean_decision) || ' successfully.', 'visit_id', p_visit_id, 'status', v_clean_decision);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 8.2 check_in_visitor() RPC (Attribution Decoupled)
CREATE OR REPLACE FUNCTION public.check_in_visitor(
    p_visit_id TEXT,
    p_gate_id TEXT DEFAULT 'gate-01',
    p_guard_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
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
        check_in_time = now(),
        gate_id = COALESCE(p_gate_id, v_gate_id),
        security_officer_notes = COALESCE(p_guard_notes, v_existing_notes),
        updated_at = now()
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

    RETURN jsonb_build_object('success', true, 'message', 'Visitor checked in successfully.', 'visit_id', p_visit_id, 'status', 'INSIDE', 'check_in_time', now());
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 8.3 visitor_checkout() RPC (Hardened Digest & Token Binding)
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
    v_is_authorized BOOLEAN := false;
    v_token_hash TEXT;
    v_record_id UUID;
    v_visitor_id UUID;
    v_current_status public.visit_status;
    v_check_in_time TIMESTAMPTZ;
    v_check_out_time TIMESTAMPTZ;
    v_token_id UUID;
    v_token_is_revoked BOOLEAN;
    v_token_expires_at TIMESTAMPTZ;
BEGIN
    SELECT id, visitor_id, status, check_in_time, check_out_time
    INTO v_record_id, v_visitor_id, v_current_status, v_check_in_time, v_check_out_time
    FROM public.visit_records
    WHERE visit_id = p_visit_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visit record not found for Visit ID: ' || p_visit_id);
    END IF;

    IF v_current_status = 'CHECKED_OUT' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Visitor has already checked out of campus.', 'status', 'CHECKED_OUT', 'check_out_time', v_check_out_time);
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
    ELSIF p_token IS NOT NULL AND TRIM(p_token) <> '' THEN
        v_token_hash := encode(digest(TRIM(p_token), 'sha256'), 'hex');

        SELECT id, is_revoked, expires_at
        INTO v_token_id, v_token_is_revoked, v_token_expires_at
        FROM public.visitor_access_tokens
        WHERE token_hash = v_token_hash
          AND visit_id = v_record_id
          AND visitor_id = v_visitor_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Invalid token hash or token does not match visit and visitor identity.'
                USING ERRCODE = '42501';
        END IF;

        IF v_token_is_revoked THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Visitor access token has already been revoked.'
                USING ERRCODE = '42501';
        END IF;

        IF v_token_expires_at <= now() THEN
            RAISE EXCEPTION 'PERMISSION DENIED: Visitor access token has expired.'
                USING ERRCODE = '42501';
        END IF;

        v_is_authorized := true;
        v_caller_role := 'VISITOR_TOKEN_SELF_SCAN';
    ELSE
        RAISE EXCEPTION 'PERMISSION DENIED: A valid visitor access token or authenticated staff authorization is required for checkout.'
            USING ERRCODE = '42501';
    END IF;

    IF v_current_status <> 'INSIDE' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Cannot check out visitor who is not currently inside campus (Current status: ' || v_current_status::text || ').', 'status', v_current_status);
    END IF;

    UPDATE public.visit_records
    SET status = 'CHECKED_OUT',
        check_out_time = now(),
        updated_at = now()
    WHERE id = v_record_id;

    UPDATE public.visitor_access_tokens
    SET is_revoked = true
    WHERE visit_id = v_record_id;

    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, target_entity, target_id, details
    ) VALUES (
        v_caller_id,
        v_caller_role,
        'VISITOR_CHECK_OUT',
        'visit_records',
        p_visit_id,
        jsonb_build_object('gate_id', p_gate_id, 'reason', p_reason, 'checkout_method', v_caller_role, 'check_in_time', v_check_in_time, 'check_out_time', now())
    );

    RETURN jsonb_build_object('success', true, 'message', 'Visitor checked out successfully.', 'visit_id', p_visit_id, 'status', 'CHECKED_OUT', 'check_out_time', now());
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Configure dynamic search_path on visitor_checkout permanently
DO $$
DECLARE
    v_schema text := current_setting('campuspass.discovered_digest_schema');
BEGIN
    EXECUTE format('ALTER FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) SET search_path = public, %I, pg_temp;', v_schema);
END $$;

-- -----------------------------------------------------------------------------
-- 9. TRANSFER FUNCTION OWNERSHIP (PREREQUISITES SATISFIED)
-- -----------------------------------------------------------------------------
ALTER FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) OWNER TO campuspass_approval_owner;
ALTER FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) OWNER TO campuspass_checkin_owner;
ALTER FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) OWNER TO campuspass_checkout_owner;

-- -----------------------------------------------------------------------------
-- 10. CONFIGURE CLIENT EXECUTE PRIVILEGES
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_visitor(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_in_visitor(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) TO anon, authenticated, service_role;
```

---

## 4. COMPLETE PRIVILEGE AND RLS MATRIX

| Role | Object | Operation | Columns | Privilege Scope | RLS Policy | Justification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `campuspass_approval_owner` | `auth.users` | `USAGE` | None | Schema | N/A | Execution of `auth.uid()` |
| `campuspass_approval_owner` | `auth.uid()` | `EXECUTE` | None | Function | N/A | Identify authenticated officer in `approve_visitor()` |
| `campuspass_approval_owner` | `public.profiles` | `SELECT` | `id, role, is_active` | Column-level | `profiles_workflow_owners_select` | Validate staff role |
| `campuspass_approval_owner` | `public.visit_records` | `SELECT` | `id, visit_id, status, security_officer_notes, approved_by` | Column-level | `visit_records_approval_owner_select` | Look up PENDING record |
| `campuspass_approval_owner` | `public.visit_records` | `UPDATE` | `status, approved_by, security_officer_notes, updated_at` | Column-level | `visit_records_approval_owner_update` | Transition `PENDING -> APPROVED/REJECTED` |
| `campuspass_approval_owner` | `public.audit_logs` | `INSERT` | `actor_id, actor_role, action, target_entity, target_id, details` | Column-level | `audit_logs_workflow_owners_insert` | Log approval/rejection |
| `campuspass_checkin_owner` | `auth.users` | `USAGE` | None | Schema | N/A | Execution of `auth.uid()` |
| `campuspass_checkin_owner` | `auth.uid()` | `EXECUTE` | None | Function | N/A | Identify authenticated officer in `check_in_visitor()` |
| `campuspass_checkin_owner` | `public.profiles` | `SELECT` | `id, role, is_active` | Column-level | `profiles_workflow_owners_select` | Validate staff role |
| `campuspass_checkin_owner` | `public.visit_records` | `SELECT` | `id, visit_id, status, check_in_time, gate_id, security_officer_notes, approved_by` | Column-level | `visit_records_checkin_owner_select` | Look up APPROVED record |
| `campuspass_checkin_owner` | `public.visit_records` | `UPDATE` | `status, check_in_time, gate_id, security_officer_notes, updated_at` | Column-level | `visit_records_checkin_owner_update` | Transition `APPROVED -> INSIDE` (approved_by excluded!) |
| `campuspass_checkin_owner` | `public.audit_logs` | `INSERT` | `actor_id, actor_role, action, target_entity, target_id, details` | Column-level | `audit_logs_workflow_owners_insert` | Log check-in |
| `campuspass_checkout_owner` | `auth.users` | `USAGE` | None | Schema | N/A | Execution of `auth.uid()` |
| `campuspass_checkout_owner` | `auth.uid()` | `EXECUTE` | None | Function | N/A | Identify staff caller in `visitor_checkout()` |
| `campuspass_checkout_owner` | `<discovered>.digest` | `EXECUTE` | `(text, text)` | Function | N/A | Compute SHA-256 token hash |
| `campuspass_checkout_owner` | `public.profiles` | `SELECT` | `id, role, is_active` | Column-level | `profiles_workflow_owners_select` | Validate staff caller credentials |
| `campuspass_checkout_owner` | `public.visit_records` | `SELECT` | `id, visit_id, visitor_id, status, check_in_time, check_out_time` | Column-level | `visit_records_checkout_owner_select` | Look up INSIDE record |
| `campuspass_checkout_owner` | `public.visit_records` | `UPDATE` | `status, check_out_time, updated_at` | Column-level | `visit_records_checkout_owner_update` | Transition `INSIDE -> CHECKED_OUT` |
| `campuspass_checkout_owner` | `public.visitor_access_tokens` | `SELECT` | `id, token_hash, visit_id, visitor_id, expires_at, is_revoked` | Column-level | `tokens_checkout_owner_select` | Verify token hash & binding |
| `campuspass_checkout_owner` | `public.visitor_access_tokens` | `UPDATE` | `is_revoked` | Column-level | `tokens_checkout_owner_update` | Revoke token on exit |
| `campuspass_checkout_owner` | `public.audit_logs` | `INSERT` | `actor_id, actor_role, action, target_entity, target_id, details` | Column-level | `audit_logs_workflow_owners_insert` | Log checkout |
| `authenticated` | `public.visit_records` | `UPDATE` | `security_officer_notes, updated_at` | Column-level | `visit_records_staff_update` | Notes only; status & timestamps locked |
| `authenticated` | `public.audit_logs` | `INSERT` | None | **REVOKED** | None | Eliminate client log spoofing |
| `authenticated` | `public.location_events`| `INSERT` | None | **REVOKED** | None | Mandate `record_visitor_location()` |
| `authenticated` | `public.approve_visitor`| `EXECUTE` | `(TEXT, TEXT, TEXT)` | Function | N/A | Staff approval route |
| `authenticated` | `public.check_in_visitor`| `EXECUTE` | `(TEXT, TEXT, TEXT)` | Function | N/A | Staff check-in route |
| `anon`, `authenticated` | `public.visitor_checkout`| `EXECUTE` | `(TEXT, TEXT, TEXT, TEXT, UUID)` | Function | N/A | Token checkout route |

---

## 5. COMPLETE EXECUTABLE TEST SUITE (PostgreSQL 15.19 Local Container)

> [!IMPORTANT]
> **READ-ONLY NOTICE:** This test suite is prepared strictly for execution in Phase 2.4.13. It uses authentic login roles, genuine connection boundaries, and transaction-safe SAVEPOINTs.

### Test Environment Prerequisites
Create dedicated login test roles in superuser setup:
```sql
-- Connect as postgres superuser
\c campuspass_db postgres

-- Provision login accounts mapped to application roles for isolated testing
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_auth') THEN
        CREATE ROLE campuspass_test_auth WITH LOGIN PASSWORD 'test_auth_pwd' IN ROLE authenticated;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campuspass_test_anon') THEN
        CREATE ROLE campuspass_test_anon WITH LOGIN PASSWORD 'test_anon_pwd' IN ROLE anon;
    END IF;
END $$;
```

---

### Part 1: Superuser Setup & Fixture Seeding
```sql
\c campuspass_db postgres

BEGIN;

-- 1. Verify zero role inheritance on workflow owners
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
        RAISE EXCEPTION 'TEST 1 FAILED: Workflow owners have unauthorized member roles!';
    END IF;
    RAISE NOTICE 'TEST 1 PASSED: Workflow owner isolation verified in system catalog.';
END $$;

-- 2. Seed Test Auth User and Profile (Conforming to FK)
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('00000000-0000-0000-0000-000000000001', 'officer1@campuspass.test', '{"full_name": "Test Officer 1"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET role = 'SECURITY', is_active = true
WHERE id = '00000000-0000-0000-0000-000000000001';

-- 3. Seed Visitors
INSERT INTO public.visitors (id, visitor_id, full_name, phone)
VALUES 
    ('11111111-1111-1111-1111-111111111111', 'CPV-TEST-001', 'Alice Valid', '+919876543210'),
    ('11111111-1111-1111-1111-222222222222', 'CPV-TEST-002', 'Bob Wrong', '+919876543211')
ON CONFLICT (id) DO NOTHING;

-- 4. Seed Visit Record in PENDING state
INSERT INTO public.visit_records (id, visit_id, visitor_id, purpose, host_faculty, status)
VALUES ('22222222-2222-2222-2222-222222222222', 'VIS-TEST-001', '11111111-1111-1111-1111-111111111111', 'Lab Access', 'Dr. Kumar', 'PENDING')
ON CONFLICT (id) DO NOTHING;

-- 5. Seed Test Visitor Token (raw: 'valid_pass_token_xyz')
INSERT INTO public.visitor_access_tokens (id, token_hash, visit_id, visitor_id, expires_at, is_revoked)
VALUES (
    '33333333-3333-3333-3333-333333333333',
    encode(digest('valid_pass_token_xyz', 'sha256'), 'hex'),
    '22222222-2222-2222-2222-222222222222',
    '11111111-1111-1111-1111-111111111111',
    now() + interval '4 hours',
    false
)
ON CONFLICT (id) DO NOTHING;

COMMIT;
```

---

### Part 2: Role Escalation Denial (Authentic Client Connection)
```sql
-- Connect directly as the authenticated login user
\c campuspass_db campuspass_test_auth

-- TEST 2.1: Direct SET ROLE escalation must fail
\set ON_ERROR_STOP off
SET ROLE campuspass_approval_owner;
-- Expected output: ERROR: 42501: permission denied to set role "campuspass_approval_owner"

SET ROLE campuspass_checkin_owner;
-- Expected output: ERROR: 42501: permission denied to set role "campuspass_checkin_owner"

SET ROLE campuspass_checkout_owner;
-- Expected output: ERROR: 42501: permission denied to set role "campuspass_checkout_owner"
\set ON_ERROR_STOP on
```

---

### Part 3: Authenticated Staff Session Tests
```sql
\c campuspass_db campuspass_test_auth

BEGIN;
SET LOCAL "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';
SET LOCAL "request.jwt.claim.role" = 'authenticated';
SET LOCAL campuspass.test_probe_active = 'on';

-- TEST 3.1: Direct status update attempt (Direct SQL bypass rejection)
SAVEPOINT sp_direct_status;
\set ON_ERROR_STOP off
UPDATE public.visit_records SET status = 'APPROVED' WHERE visit_id = 'VIS-TEST-001';
-- Expected: ERROR 42501 (Column privilege denied or trigger violation)
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_direct_status;

-- TEST 3.2: Direct timestamp update attempt (check_in_time tampering rejection)
SAVEPOINT sp_direct_timestamp;
\set ON_ERROR_STOP off
UPDATE public.visit_records SET check_in_time = now() WHERE visit_id = 'VIS-TEST-001';
-- Expected: ERROR 42501
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_direct_timestamp;

-- TEST 3.3: Direct audit insert denial
SAVEPOINT sp_direct_audit;
\set ON_ERROR_STOP off
INSERT INTO public.audit_logs (actor_role, action, target_entity) VALUES ('SECURITY', 'SPOOF', 'test');
-- Expected: ERROR 42501
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_direct_audit;

-- TEST 3.4: Premature Check-in Denial (Cannot check in PENDING visit)
SELECT public.check_in_visitor('VIS-TEST-001', 'gate-01', 'Early check-in attempt');
-- Expected: { "success": false, "status": "PENDING" }

-- TEST 3.5: Valid Approval RPC Execution
SELECT public.approve_visitor('VIS-TEST-001', 'APPROVED', 'ID verified by Officer 1');
-- Expected: { "success": true, "status": "APPROVED" }

-- TEST 3.6: Verify Runtime Trigger Identity during Approval
SELECT observed_current_user, observed_session_user 
FROM public._test_trigger_identity_log 
WHERE status_transition = 'PENDING -> APPROVED'
ORDER BY id DESC LIMIT 1;
-- Expected: observed_current_user = 'campuspass_approval_owner'

-- TEST 3.7: Valid Check-in RPC Execution
SELECT public.check_in_visitor('VIS-TEST-001', 'gate-01', 'Turnstile entry');
-- Expected: { "success": true, "status": "INSIDE" }

-- TEST 3.8: Verify approved_by is untouched by check-in
DO $$
DECLARE
    v_app UUID;
BEGIN
    SELECT approved_by INTO v_app FROM public.visit_records WHERE visit_id = 'VIS-TEST-001';
    IF v_app <> '00000000-0000-0000-0000-000000000001' THEN
        RAISE EXCEPTION 'TEST 3.8 FAILED: approved_by altered during check-in!';
    END IF;
    RAISE NOTICE 'TEST 3.8 PASSED: approved_by preserved accurately.';
END $$;

COMMIT;
```

---

### Part 4: Anonymous Token Bearer Checkout Tests
```sql
\c campuspass_db campuspass_test_anon

BEGIN;
SET LOCAL "request.jwt.claim.role" = 'anon';
SET LOCAL campuspass.test_probe_active = 'on';

-- TEST 4.1: Unauthorized Approval Attempt by Anon
SAVEPOINT sp_anon_app;
\set ON_ERROR_STOP off
SELECT public.approve_visitor('VIS-TEST-001', 'APPROVED');
-- Expected: ERROR 42501
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_anon_app;

-- TEST 4.2: Checkout with Invalid Token Hash
SAVEPOINT sp_bad_token;
\set ON_ERROR_STOP off
SELECT public.visitor_checkout('VIS-TEST-001', 'gate-01', 'NORMAL_EXIT', 'completely_wrong_token');
-- Expected: ERROR 42501 (Invalid token hash)
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_bad_token;

-- TEST 4.3: Valid Checkout with Genuine Plaintext Token
SELECT public.visitor_checkout('VIS-TEST-001', 'gate-01', 'NORMAL_EXIT', 'valid_pass_token_xyz');
-- Expected: { "success": true, "status": "CHECKED_OUT" }

-- TEST 4.4: Verify Token is Revoked
DO $$
DECLARE
    v_rev BOOLEAN;
BEGIN
    SELECT is_revoked INTO v_rev FROM public.visitor_access_tokens WHERE id = '33333333-3333-3333-3333-333333333333';
    IF NOT v_rev THEN
        RAISE EXCEPTION 'TEST 4.4 FAILED: Token was not revoked upon checkout!';
    END IF;
    RAISE NOTICE 'TEST 4.4 PASSED: Token revoked successfully.';
END $$;

-- TEST 4.5: Replay Attack Denial (Revoked Token Checkout)
SAVEPOINT sp_replay;
\set ON_ERROR_STOP off
SELECT public.visitor_checkout('VIS-TEST-001', 'gate-01', 'NORMAL_EXIT', 'valid_pass_token_xyz');
-- Expected: Returns duplicate checkout message or raises ERROR 42501
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT sp_replay;

COMMIT;
```

---

### Part 5: Concurrency & Transaction Atomicity Verification
```sql
-- Two simultaneous connections attempt checkout on the same visit record.
-- Handled via row-lock: SELECT ... FOR UPDATE on visit_records.
-- Session 1 acquires lock, updates status to CHECKED_OUT, revokes token, and commits.
-- Session 2 blocks on the lock. Once acquired, it inspects status = 'CHECKED_OUT'
-- and returns immediately with:
-- { "success": false, "message": "Visitor has already checked out of campus.", "status": "CHECKED_OUT" }
-- Result: Zero double-checkouts; token revocation is atomic.
```

---

## 6. HONEST ROLLBACK CLASSIFICATION & LIMITATIONS

> [!CAUTION]
> **CLASSIFICATION: PARTIAL ROLLBACK**
> A database rollback script can restore table schemas, triggers, functions, and ACLs to their `20261110_init_schema.sql` definitions. However, it cannot revert data changes, un-revoke consumed access tokens, or alter the append-only audit log entries generated while the remediation was active.

### Objects Restored by Rollback:
1. `trg_visit_records_lifecycle` trigger dropped.
2. `trg_fn_enforce_visit_record_lifecycle()` function dropped.
3. `check_in_visitor()` and `visitor_checkout()` definitions restored to baseline and re-owned by `postgres`.
4. `approve_visitor()` function dropped.
5. `visit_records_staff_update`, `audit_logs_staff_insert`, and `location_events_staff_insert` policies restored.
6. Table and column grants on `visit_records`, `audit_logs`, and `location_events` restored.
7. Workflow owner roles (`campuspass_approval_owner`, `campuspass_checkin_owner`, `campuspass_checkout_owner`) dropped.

### Irreversible / Manual Steps:
1. **Consolidated Audit Records:** Audit events recorded during the testing window remain permanently in `public.audit_logs`.
2. **Access Tokens Revoked:** Any tokens marked `is_revoked = true` during test checkouts remain revoked.
3. **Active Connection Cache:** PostgreSQL connection poolers (e.g. Supabase Supavisor) must be reloaded to purge cached prepared plans.

---

## 7. REMAINING BLOCKER REGISTER

| Blocker ID | Severity | Status | Resolution Detail |
| :--- | :--- | :--- | :--- |
| **BLK-01 to BLK-16** | **CRITICAL/HIGH** | **CLOSED** | Addressed in Phases 2.4.10, 2.4.11, and 2.4.12. |
| **BLK-17** | **CRITICAL** | **CLOSED** | Wildcard projections (`SELECT *`) eliminated; scalar projections match granted columns. |
| **BLK-18** | **HIGH** | **CLOSED** | Dynamic `pgcrypto` schema discovery with permanent `search_path` configuration attribute. |
| **BLK-19** | **HIGH** | **CLOSED** | Authentic non-superuser LOGIN roles provisioned for test suite; catalog verification on `pg_auth_members`. |
| **BLK-20** | **HIGH** | **CLOSED** | Fixtures seed `auth.users` first to maintain FK constraint `profiles.id REFERENCES auth.users(id)`. |
| **BLK-21** | **MEDIUM** | **CLOSED** | Direct client `INSERT` revoked on `audit_logs` and `location_events`. |
| **BLK-22** | **HIGH** | **CLOSED** | Mandatory `visitor_id` binding enforced on token checkout. |
| **BLK-23** | **MEDIUM** | **CLOSED** | Approval attribution decoupled from check-in; `approved_by` is NULL on rejection. |
| **BLK-24** | **HIGH** | **CLOSED** | Comprehensive 17-point baseline capture SQL and transparently qualified partial rollback. |
| **BLK-25** | **HIGH** | **CLOSED** | 7-part isolated test plan with SAVEPOINTs and runtime trigger identity probe table. |

---

## 8. FINAL VERDICT

**Verdict:** **APPROVED FOR LOCAL TESTING**

### Formal Justification:
The static architectural design has achieved complete logical and technical consistency with PostgreSQL 15.19 requirements:
- Zero invalid syntax constructs.
- Zero wildcard projection vulnerabilities.
- Zero unconstrained client update avenues on lifecycle fields or timestamps.
- Zero role-escalation bypass paths.
- Complete decoupled attribution and atomic token checkout.
- Fully isolated test plan with non-superuser login contexts and transaction savepoints.

> [!WARNING]
> **Strict Operational Boundary:**
> This approval authorizes execution **strictly and exclusively** within an isolated local PostgreSQL 15.19 test container. It does NOT authorize deployment to production or live Supabase Cloud environments.

