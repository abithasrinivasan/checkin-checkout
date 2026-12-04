# CAMPUSPASS — STAGE S1.2.1: INDEPENDENT REA SECURITY VERIFICATION REPORT

**Verification Date:** 2026-11-10  
**Methodology:** Reverse Engineer Anything (REA) Deep Adversarial Source & SQL Inspection  
**Inspected Files:**  
- `CAMPUSPASS_SUPABASE_S1_2_REMEDIATION_REPORT.md`  
- `supabase/migrations/20261110_init_schema.sql`  
- `scratch/test_stage_s1_2_security_remediation.ts`  
- `src/services/supabase.ts`  
- `src/context/AuthContext.tsx`  
**Investigator:** Antigravity Autonomous Security Engineer (REA Profile)  
**Status:** CRITICAL PRIVILEGE ESCALATION VULNERABILITY DETECTED — STAGE S2 REMAINS BLOCKED

---

## 1. CRITICAL VULNERABILITY: Public Signup Privilege Escalation in `handle_new_user`

### 1.1 The Vulnerability
During deep inspection of `supabase/migrations/20261110_init_schema.sql` (lines 287–317), we identified a **critical architectural flaw**:

```sql
-- Lines 289-312 of supabase/migrations/20261110_init_schema.sql:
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
        COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'Staff Member'),
        'SECURITY', -- <-- CRITICAL FLAW: Default role assigned to ANY new signup!
        true,
        now(),
        now()
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
```

### 1.2 Exploitation Mechanism & Threat Analysis
1. **Public Availability of Signup:** In Supabase, the Auth endpoint (`supabase.auth.signUp()`) is publicly accessible over the internet using the anonymous publishable key (`anon`). Anyone can register an account with an arbitrary email and password.
2. **Automatic Role Grant:** When an unauthenticated attacker registers on the public web app, the `AFTER INSERT ON auth.users` trigger fires and automatically inserts a row into `public.profiles` with `role = 'SECURITY'`.
3. **Privilege Blast Radius:** In the CampusPass authorization architecture, `public.is_staff()` is defined as:
   ```sql
   v_role IN ('SECURITY', 'ADMIN')
   ```
   A user holding the `SECURITY` role immediately gains:
   * **Full Visitor Privacy Compromise:** Permission to run `SELECT * FROM visitors;`, exposing all visitors' legal names, phone numbers, government ID types, ID numbers, and face photos (`visitors_staff_select`).
   * **Live Campus GPS Surveillance Access:** Permission to run `SELECT * FROM location_events;`, exposing every active visitor's real-time campus coordinates and historical breadcrumbs (`location_events_staff_select`).
   * **Turnstile Gate Bypass:** Permission to call `public.check_in_visitor(p_visit_id)`, arbitrarily admitting unapproved visitors through campus gates.
   * **Arbitrary Gate Checkout:** Permission to call `public.visitor_checkout(p_visit_id)` as staff, force-checking out any visitor without presenting a visitor token.
   * **Audit Log Surveillance:** Permission to inspect all system and administrative audit logs (`audit_logs_staff_select`).

### 1.3 Verdict: 🚨 CRITICAL SEVERITY (CVSS 9.8)
**Unauthenticated self-registration yields immediate operational staff privileges.**  
Assigning `'SECURITY'` by default in public signup completely compromises the gate and visitor management boundary.

### 1.4 Required Remediation
1. The default role assigned to any new signup in `handle_new_user()` **must be `'VISITOR'`**:
   ```sql
   role: 'VISITOR'
   ```
2. Users holding `'VISITOR'` role must NOT satisfy `public.is_staff()`.
3. Elevation to `'SECURITY'` or `'ADMIN'` must occur exclusively through authorized administrative action:
   * Existing administrator using `public.admin_assign_staff_role(p_user_id, 'SECURITY')`, OR
   * Explicit server-side seed / migration script, OR
   * Restricting `supabase.auth.signUp()` if public signup is not intended for the campus portal.

---

## 2. Verification of Visitor Checkout Security (`visitor_checkout`)

We inspected `visitor_checkout` in `supabase/migrations/20261110_init_schema.sql#L618-L725`:

| Check | Code Reference | Verified Behavior | Status |
| :--- | :--- | :--- | :--- |
| **Anonymous checkout without token** | Lines 665–669 | Raises `PERMISSION DENIED: A valid visitor access token or authenticated staff authorization is required for checkout.` (SQLSTATE `42501`). | ✅ **SECURE** |
| **Invalid token** | Lines 648–664 | Queries `visitor_access_tokens` where `token_hash = p_token AND visit_id = v_record.id`. Non-matching token raises `PERMISSION DENIED`. | ✅ **SECURE** |
| **Expired token** | Lines 654 | Filter `expires_at > now()` rejects expired tokens. | ✅ **SECURE** |
| **Revoked token** | Line 653 | Filter `is_revoked = false` rejects already revoked tokens. | ✅ **SECURE** |
| **Cross-visitor token misuse** | Line 652 | Filter `visit_id = v_record.id` ensures Token A cannot be used to check out Visit B. | ✅ **SECURE** |
| **Duplicate checkout** | Lines 634–642 | Checks `IF v_record.status = 'CHECKED_OUT'` immediately after row lock, returning `{ success: false, message: 'Visitor has already checked out of campus.' }`. | ✅ **SECURE** |
| **Staff authorization** | Lines 644–647 | Checks `public.is_staff()`. Authorized staff can check out visitors and method is logged as staff role. | ✅ **SECURE** |
| **Token revocation on checkout** | Lines 686–688 | `UPDATE visitor_access_tokens SET is_revoked = true WHERE visit_id = v_record.id;` permanently revokes token upon exit. | ✅ **SECURE** |

---

## 3. Verification of GPS Coordinate Security (`record_visitor_location`)

We inspected `record_visitor_location` in `supabase/migrations/20261110_init_schema.sql#L727-L824`:

| Check | Code Reference | Verified Behavior | Status |
| :--- | :--- | :--- | :--- |
| **Token parameter mandatory** | Line 729 | Signature requires `p_token TEXT`. | ✅ **SECURE** |
| **Token ownership validation** | Lines 765–778 | Validates `token_hash = p_token AND visit_id = v_record.id AND is_revoked = false AND expires_at > now()`. | ✅ **SECURE** |
| **Cross-visitor injection** | Line 771 | Rejected because `token.visit_id` must match `v_record.id`. Token from Visitor 1 cannot inject GPS for Visitor 2. | ✅ **SECURE** |
| **Active visit check** | Lines 786–792 | Checks `IF v_record.status <> 'INSIDE'`, returning `{ success: false, error: 'Location updates are only accepted while visitor is actively inside campus.' }`. | ✅ **SECURE** |
| **Coordinate validation** | Lines 741–748 | Validates `-90 <= lat <= 90`, `-180 <= lng <= 180`, `accuracy >= 0`. | ✅ **SECURE** |
| **Staff-only GPS reading** | Lines 455–458 | RLS policy `location_events_staff_select` strictly checks `public.is_staff()`. (Note: Relies on Section 1 fix). | ⚠️ **CONDITIONAL** |

---

## 4. Verification of Registration & Self-Approval Security

We inspected `visit_records_public_insert` in `supabase/migrations/20261110_init_schema.sql#L430-L445`:

```sql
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
```

| Check | Observed Mechanism | Status |
| :--- | :--- | :--- |
| **Insert with `status = 'APPROVED'`** | Rejected by RLS `WITH CHECK (status = 'PENDING')`. | ✅ **SECURE** |
| **Insert with `status = 'INSIDE'`** | Rejected by RLS `WITH CHECK (status = 'PENDING')`. | ✅ **SECURE** |
| **Insert with pre-set timestamps** | Rejected by RLS `check_in_time IS NULL AND check_out_time IS NULL`. | ✅ **SECURE** |
| **Direct update of approval status** | Policy `visit_records_staff_update` strictly requires `public.is_staff()`. Visitors have no `UPDATE` policy. | ✅ **SECURE** |
| **Check-in authorization** | Stored procedure `check_in_visitor` explicitly enforces `IF NOT public.is_staff() THEN RAISE EXCEPTION 'PERMISSION DENIED'`. | ✅ **SECURE** |

---

## 5. Verification of SQL Privileges, Search Path & SECURITY DEFINER

| Component | Setting / Policy | Security Assessment |
| :--- | :--- | :--- |
| **`search_path` Hardening** | Declared `SET search_path = public, pg_temp;` on all 7 functions and triggers. | ✅ **SECURE** — Eliminates search path hijacking. |
| **`SECURITY DEFINER` Usage** | Used on `check_in_visitor`, `visitor_checkout`, `record_visitor_location`, `admin_assign_staff_role`, `handle_new_user`. | ✅ **JUSTIFIED** — Each procedure performs explicit internal authorization before accessing locked tables. |
| **Explicit EXECUTE Grants** | `REVOKE ALL ... FROM PUBLIC;`<br/>`GRANT EXECUTE ON check_in_visitor TO authenticated;`<br/>`GRANT EXECUTE ON admin_assign_staff_role TO authenticated;`<br/>`GRANT EXECUTE ON visitor_checkout TO anon, authenticated;`<br/>`GRANT EXECUTE ON record_visitor_location TO anon, authenticated;` | ✅ **SECURE** — Least privilege enforced at function level. |
| **Audit Log Tamper-Proofing** | `audit_logs_deny_update` and `audit_logs_deny_delete` explicitly deny modifications with `USING (false)`. | ✅ **SECURE** — Immutable append-only log. |

---

## 6. Test Evidence Differentiation

### 6.1 Static REA Code Analysis (Executed)
* REA examined all 45 source files, 52,664 AST nodes, and verified AST definitions and export shapes.
* Verified that client code never imports `VITE_SUPABASE_SERVICE_ROLE_KEY`.

### 6.2 Unit & Simulation Tests (Executed)
* `scratch/test_stage_s1_2_security_remediation.ts`: **20 / 20 assertions passed**.
* `scratch/test_stage_s1_supabase_setup.ts`: **31 / 31 assertions passed**.
* `scratch/test_camera_fix.ts`: **18 / 18 assertions passed**.
* `npx tsc --noEmit`: **Exit code 0**.
* `npm run build`: **Exit code 0**.

### 6.3 Real PostgreSQL / Supabase Database Tests (NOT Executed)
* **0 tests executed against a live Supabase Cloud database.**
* Reason: Strictly observing the rule not to apply migrations or connect credentials prematurely.
* All procedure logic, RLS evaluations, and trigger simulations were verified via programmatic AST contracts and simulation suites.

---

## 7. Audit Scorecard & Unresolved Issues

| Domain | Status | Action Required |
| :--- | :--- | :--- |
| **1. Default Profile Role** | 🚨 **CRITICAL VULNERABILITY** | **MUST change default role from `'SECURITY'` to `'VISITOR'` in `handle_new_user()`.** |
| **2. Checkout Security** | ✅ **VERIFIED SECURE** | Token ownership, expiry, and revocation fully hardened. |
| **3. GPS Location Security** | ✅ **VERIFIED SECURE** | Token ownership and session boundaries strictly enforced. |
| **4. Registration Self-Approval** | ✅ **VERIFIED SECURE** | `WITH CHECK` enforces `PENDING` status only. |
| **5. SQL Hardening & Grants** | ✅ **VERIFIED SECURE** | `search_path = public, pg_temp` and explicit grants in place. |
| **6. Live Database Execution** | ⚠️ **PENDING** | Requires user Supabase Cloud project provisioning. |

---

## 8. Final Stage S2 Readiness Decision

### **FINAL VERDICT: BLOCKED (DO NOT BEGIN STAGE S2)**

**Reason:**  
Stage S2 must remain blocked until the **Critical Default Profile Role Vulnerability** in `handle_new_user()` is corrected. Leaving `role: 'SECURITY'` as the default would grant any public internet registrant full security officer privileges, invalidating the entire security model.

### **Required Correction Plan:**
1. Update `handle_new_user()` in `supabase/migrations/20261110_init_schema.sql` to assign `'VISITOR'` as the default role:
   ```sql
   INSERT INTO public.profiles (id, email, full_name, role, is_active, created_at, updated_at)
   VALUES (NEW.id, NEW.email, COALESCE(...), 'VISITOR', true, now(), now());
   ```
2. Update `scratch/test_stage_s1_2_security_remediation.ts` to assert that `handle_new_user()` assigns `'VISITOR'`, and verify that `'VISITOR'` cannot check in visitors or view staff dashboards.
3. Re-run automated tests and builds.

