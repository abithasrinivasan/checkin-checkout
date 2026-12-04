# CAMPUSPASS — STAGE S1.1: SUPABASE DATABASE SECURITY AUDIT

**Audit Date:** 2026-11-10  
**Target:** Stage S1 Implementation (`supabase/migrations/20261110_init_schema.sql`, `src/services/supabase.ts`, environment configs)  
**Auditor:** Antigravity Autonomous Security Engineer  
**Audit Status:** AUDIT COMPLETE — CRITICAL VULNERABILITIES IDENTIFIED — REMEDIATION REQUIRED BEFORE STAGE S2

---

## 1. Executive Summary

This independent security audit examined the initial Supabase PostgreSQL database migration (`20261110_init_schema.sql`), client SDK configuration (`supabase.ts`), and environment security files created in Stage S1.

### Primary Audit Verdict:
1. **Migration Application Status:** The database migration was **ONLY GENERATED LOCALLY** as a SQL file. It has **NOT** been applied to a live Supabase Cloud project. The application is running in Transparent Demo Mode with placeholder credentials in `.env.local`.
2. **Database Security Status:** **FAIL — NOT PRODUCTION READY.** While the relational schema and index design are well-structured, deep inspection identified **three high-severity logic vulnerabilities** in the stored procedures and Row-Level Security (RLS) policies:
   * **Arbitrary Visitor Checkout:** Any anonymous user can force-checkout any visitor without presenting a token.
   * **Tokenless GPS Coordinate Injection:** Any anonymous caller can inject spoofed GPS coordinates into any visitor's active session.
   * **Self-Approval upon Registration:** Public insertion into `visit_records` lacks constraints, allowing anonymous callers to insert records with `status = 'APPROVED'` or `status = 'INSIDE'`.
3. **Stage S2 Readiness:** **STAGE S2 MUST NOT BEGIN** until the SQL migration is remediated, applied to a real Supabase database, and verified against live RLS.

---

## 2. Detailed Findings by Audit Domain

### 2.1 Database Migration Verification

| Aspect | Finding | Verdict |
| :--- | :--- | :--- |
| **Cloud Application** | `.env.local` contains placeholder `https://your-project-id.supabase.co`. The DDL has **never been executed** against a real PostgreSQL instance. | ⚠️ **NOT APPLIED** |
| **8 Normalized Tables** | `profiles`, `visitors`, `visitor_groups`, `visitor_group_members`, `visit_records`, `visitor_access_tokens`, `location_events`, `audit_logs` are all defined with UUID primary keys and `now()` defaults. | ✅ **PASS** |
| **Foreign Keys & Integrity** | Foreign keys properly link visitors, groups, members, visit records, and tokens. `ON DELETE CASCADE` and `RESTRICT` are configured appropriately. | ✅ **PASS** |
| **Timestamp Consistency** | Check constraint `chk_visit_timestamps` enforces `check_out_time >= check_in_time`. | ✅ **PASS** |
| **Indexes** | B-Tree indexes defined on foreign keys, status columns, phone numbers, and timestamps. | ✅ **PASS** |

---

### 2.2 Row-Level Security (RLS) Policy Audit

| Security Policy Check | Audit Assessment | Severity / Status |
| :--- | :--- | :--- |
| **Anonymous access to private records** | Anonymous users cannot directly `SELECT` private visitor phone numbers or photos due to `visitors_staff_select`. | ✅ **PASS** |
| **Visitors modifying their visit status** | Direct `UPDATE` on `visit_records` is restricted to `public.is_staff()`. Anonymous users cannot update existing records. | ✅ **PASS** |
| **Self-Approval during Registration** | **VULNERABILITY FOUND:** In `visit_records_public_insert`: `FOR INSERT TO anon, authenticated WITH CHECK (true)`. An anonymous caller can insert a new record with `status: 'APPROVED'` or `status: 'INSIDE'` and bypass security approvals entirely. | 🚨 **HIGH VULNERABILITY** |
| **GPS History Privacy** | `location_events_staff_select` restricts reading coordinate breadcrumbs to `is_staff()`. Coordinates are hidden from visitors and public. | ✅ **PASS** |
| **Audit Log Tamper-Proofing** | `audit_logs` permits `INSERT` and `SELECT` to staff, with explicit denial policies for `UPDATE` and `DELETE`. | ✅ **PASS** |
| **Staff Profile Creation** | `profiles_admin_manage` requires `is_admin()`. When new security officers register via Supabase Auth, they cannot insert their own profile, and no automatic `handle_new_user` trigger exists. | ⚠️ **MEDIUM DEFECT** |

---

### 2.3 Stored Procedure & Business Logic Audit

#### 1. `check_in_visitor(p_visit_id, p_gate_id, p_guard_notes)`
* **Authentication & Authorization:** Enforces `IF NOT public.is_staff() THEN RAISE EXCEPTION 'PERMISSION DENIED'`. Anonymous visitors and non-staff are denied.
* **Concurrency & Integrity:** Uses `FOR UPDATE` row lock. Rejects duplicate check-ins (`status = 'INSIDE'`), completed visits (`status = 'CHECKED_OUT'`), and rejected applications.
* **Audit Trail:** Automatically records `VISITOR_CHECK_IN` in `audit_logs`.
* **Verdict:** ✅ **SECURE**

#### 2. `visitor_checkout(p_visit_id, p_gate_id, p_reason, p_token)`
* **Vulnerability Identified (Lines 548-550):**
  ```sql
  ELSE
      -- Fallback: For reception QR self-checkout by Visit ID barcode
      -- Allowed only if visit record is currently verified and INSIDE
      v_is_authorized := true;
  ```
* **Attack Vector:** If caller is not staff and does not provide `p_token`, the procedure unconditionally assigns `v_is_authorized := true;`.
* **Impact:** Any anonymous user who scans or guesses a `p_visit_id` (e.g. `REC-2026-0001`) can call `supabase.rpc('visitor_checkout', { p_visit_id })` and prematurely force-checkout another visitor!
* **Verdict:** 🚨 **HIGH VULNERABILITY — MUST REQUIRE VALID TOKEN FOR SELF-CHECKOUT**

#### 3. `record_visitor_location(p_visit_id, p_latitude, p_longitude, ...)`
* **Vulnerability Identified (Lines 635-645):**
  * The procedure accepts `p_visit_id TEXT` but **does not accept or validate a visitor access token**.
* **Attack Vector:** Any anonymous user can call `record_visitor_location('REC-2026-0001', 12.97, 80.22, 5.0)` and inject arbitrary fake GPS breadcrumbs into any visitor's active session.
* **Verdict:** 🚨 **HIGH VULNERABILITY — MUST REQUIRE MATCHING ACCESS TOKEN**

---

### 2.4 Environment & Secret Security

| Check | Evidence | Status |
| :--- | :--- | :--- |
| **Git Exclusion of `.env.local`** | Listed in `.gitignore` under `# Environment files`. | ✅ **PASS** |
| **Service-Role Key Prevention** | `src/services/supabase.ts` throws a fatal error if `VITE_SUPABASE_SERVICE_ROLE_KEY` is detected in the client window. | ✅ **PASS** |
| **Frontend Anon Key Only** | Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are read. | ✅ **PASS** |
| **Secret Sanitization** | No passwords, private keys, or credentials are hardcoded in source files or reports. | ✅ **PASS** |

---

## 3. Required Corrections (Remediation Plan)

Before proceeding to Stage S2, the following SQL patches must be applied to `supabase/migrations/20261110_init_schema.sql`:

### Correction 1: Harden Public Registration Insert
```sql
-- Replace existing permissive check:
DROP POLICY IF EXISTS "visit_records_public_insert" ON public.visit_records;
CREATE POLICY "visit_records_public_insert" ON public.visit_records
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        status = 'PENDING' AND
        check_in_time IS NULL AND
        check_out_time IS NULL AND
        approved_by IS NULL
    );
```

### Correction 2: Mandate Token Validation in `visitor_checkout`
```sql
-- Disallow unauthenticated checkout by visit_id alone:
IF public.is_staff() THEN
    v_is_authorized := true;
    v_caller_id := auth.uid();
    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
ELSIF p_token IS NOT NULL AND p_token <> '' THEN
    IF EXISTS (
        SELECT 1 FROM public.visitor_access_tokens vat
        JOIN public.visit_records vr ON vr.id = vat.visit_id
        WHERE vr.visit_id = p_visit_id
          AND vat.token_hash = p_token
          AND vat.is_revoked = false
          AND vat.expires_at > now()
    ) THEN
        v_is_authorized := true;
    END IF;
ELSE
    -- REJECT: Cannot check out without staff authentication or valid token
    v_is_authorized := false;
END IF;

IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'PERMISSION DENIED: Valid visitor access token or staff authentication required for checkout.'
        USING ERRCODE = '42501';
END IF;
```

### Correction 3: Mandate Token Validation in `record_visitor_location`
```sql
-- Update signature and check:
CREATE OR REPLACE FUNCTION public.record_visitor_location(
    p_visit_id TEXT,
    p_token TEXT,
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_accuracy DOUBLE PRECISION,
    p_geofence_status public.geofence_status DEFAULT 'OUTSIDE_CAMPUS',
    p_distance_meters DOUBLE PRECISION DEFAULT NULL,
    p_client_timestamp TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB AS $$
...
-- Validate caller is staff OR has valid unrevoked token for this visit_id
IF NOT public.is_staff() THEN
    IF NOT EXISTS (
        SELECT 1 FROM public.visitor_access_tokens vat
        JOIN public.visit_records vr ON vr.id = vat.visit_id
        WHERE vr.visit_id = p_visit_id
          AND vat.token_hash = p_token
          AND vat.is_revoked = false
          AND vat.expires_at > now()
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid or expired visitor token.');
    END IF;
END IF;
```

### Correction 4: Automatic Profile Creation Trigger
Add a `SECURITY DEFINER` trigger on `auth.users` to automatically populate `public.profiles` when new staff accounts are created in Supabase Auth.

---

## 4. Audit Conclusion & Next Steps

* **Is the migration applied?** No. It is currently a local SQL migration script awaiting deployment to the user's Supabase project.
* **Is Stage S2 safe to begin?** No. The identified SQL security vulnerabilities must be corrected first to prevent security regressions during backend migration.

**Recommended Immediate Action:**
1. Authorize applying the security patches to `supabase/migrations/20261110_init_schema.sql`.
2. Connect the real Supabase Cloud project credentials into `.env.local`.
3. Apply the schema via Supabase SQL Editor or CLI.
4. Execute live end-to-end RLS verification tests before starting Stage S2.

