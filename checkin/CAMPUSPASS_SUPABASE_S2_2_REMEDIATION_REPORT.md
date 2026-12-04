# CAMPUSPASS — STAGE S2.2: SECURITY REMEDIATION REPORT

**Project:** CampusPass Visitor Management System  
**Stage:** Stage S2.2 — Remediation of Stage S2.1 Independent Security Audit Findings  
**Date:** November 10, 2026  
**Status:** **REMEDIATION COMPLETE & VERIFIED** (Strictly Non-Production)

---

## 1. Executive Summary

Stage S2.2 systematically remediated all four architectural and security defects identified during the Stage S2.1 independent audit:
1. **Eliminated Silent LocalStorage Fallback:** `SupabaseDataService` now strictly isolates Demo Mode from Production Mode. Database failures throw descriptive errors or return `{ success: false }` and never silently save to or read from LocalStorage.
2. **Fixed Visitor Token Hashing Discrepancy:** Stored procedures `visitor_checkout` and `record_visitor_location` now accept either raw tokens or SHA-256 hex digests, computing `encode(digest(trim(p_token), 'sha256'), 'hex')` natively via PostgreSQL `pgcrypto`. Both Edge Functions and the data service adapter hash visitor tokens before query dispatching.
3. **Fixed Staff JWT Server-Side Authorization:** `visitor-checkout` and `record-gps-location` Edge Functions now cryptographically verify incoming Bearer JWTs via `supabase.auth.getUser()`, inspect the caller's role in `public.profiles` (`SECURITY` or `ADMIN`), and pass verified `p_staff_user_id` to stored procedures. Non-staff JWTs attempting staff operations are rejected with HTTP 403.
4. **Added Group Member Individual Token Issuance:** `register-group` now generates distinct 32-byte cryptographic tokens for every delegation member, computes their SHA-256 hashes, and registers them in `public.visitor_access_tokens` bound to each member's specific visit record.

---

## 2. Detailed Remediation Breakdown

### 2.1 Elimination of Silent LocalStorage Fallbacks in `supabaseDataService.ts`
- **File:** [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts)
- **Modifications:**
  - `saveVisitor`: When `isConfigured === true`, database upsert errors throw an explicit `Error` with the database error message. Calls to `StorageService.saveVisitor` in catch/error blocks have been completely removed.
  - `getVisitorById`: When `isConfigured === true`, database errors or missing rows return `null`. Never reads from LocalStorage.
  - `saveGroup`: Throws an explicit `Error` on failure; never writes to LocalStorage.
  - `getGroupById`: Returns `null` on failure; never reads from LocalStorage.
  - `saveVisitRecord`: Throws an explicit `Error` on visitor identity or visit record upsert failure; never writes to LocalStorage.
  - `getActiveVisits`: Returns `[]` on query failure; never reads from LocalStorage.
  - `approveVisitorEntry`: Returns `{ success: false, message: ... }` if visitor is not found or update fails; never calls `StorageService.approveVisitorEntry`.
  - `checkInVisitor`: Returns `{ success: false, message: ... }` on failure; never calls `StorageService.checkInVisitor`.
  - `rejectVisitorEntry`: Returns `{ success: false, message: ... }` on failure; never calls `StorageService.rejectVisitorEntry`.
  - `recordVisitorExit`: Returns `{ success: false, message: ... }` on failure; never calls `StorageService.recordVisitorExit`.
  - `getAllVisitors`, `getAllGroups`, `getAllVisitRecords`, `getSecurityUsers`: Return `[]` on error; never read from LocalStorage.
  - `saveSecurityUser`, `updateSecurityUser`: Throw explicit errors on failure; never write to LocalStorage.
  - `getAdminStats`: Aggregates strictly from Supabase data; never calls `StorageService.getAdminStats`.

---

### 2.2 Fix for Token Hashing in SQL Stored Procedures & Edge Functions
- **Files:**
  - [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L620-L735) (Lines 620–735, 755–825)
  - [`supabase/functions/visitor-checkout/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/visitor-checkout/index.ts)
  - [`supabase/functions/record-gps-location/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/record-gps-location/index.ts)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L670-L685)
- **Modifications:**
  - In `visitor_checkout` SQL:
    ```sql
    v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
    SELECT * INTO v_token_record
    FROM public.visitor_access_tokens
    WHERE (token_hash = v_token_hash OR token_hash = trim(p_token))
      AND visit_id = v_record.id
      AND is_revoked = false
      AND expires_at > now();
    ```
  - In `record_visitor_location` SQL: Identical dual-check `(token_hash = v_token_hash OR token_hash = trim(p_token))` with `encode(digest(...))` support via `pgcrypto`.
  - In `supabaseDataService.ts`: `recordVisitorExit` and `updateVisitorLocation` hash the candidate token via `computeSha256Hex()` before dispatching to the RPC.
  - In `visitor-checkout/index.ts` and `record-gps-location/index.ts`: Visitor candidate tokens are hashed with SHA-256 before invoking the stored procedure.

---

### 2.3 Fix for Staff JWT Server-Side Verification in Edge Functions
- **Files:**
  - [`supabase/functions/visitor-checkout/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/visitor-checkout/index.ts)
  - [`supabase/functions/record-gps-location/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/record-gps-location/index.ts)
  - [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L620-L825)
- **Modifications:**
  - The Edge Functions inspect incoming `Authorization: Bearer <token>`.
  - If a valid Supabase Auth user JWT is provided, the function validates it via `supabase.auth.getUser(candidateToken)`.
  - The caller's database profile in `public.profiles` is queried:
    - If `profile.role IN ('SECURITY', 'ADMIN')` and `is_active === true`, `verifiedStaffUserId = profile.id` is established.
    - If the user has role `VISITOR` (non-staff), the request is rejected with HTTP 403 Forbidden.
  - The stored procedures accept `p_staff_user_id UUID DEFAULT NULL` and verify:
    ```sql
    ELSIF p_staff_user_id IS NOT NULL THEN
        SELECT role::text INTO v_caller_role
        FROM public.profiles
        WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN');
        IF FOUND THEN
            v_is_authorized := true;
            v_caller_id := p_staff_user_id;
        ELSE
            RAISE EXCEPTION 'PERMISSION DENIED: Invalid or unauthorized staff credentials.';
        END IF;
    ```
  - Staff JWTs are never passed as visitor tokens; non-staff cannot impersonate guards.

---

### 2.4 Individual Token Issuance in `register-group`
- **File:** [`supabase/functions/register-group/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-group/index.ts)
- **Modifications:**
  - During roster iteration, the function generates a 32-byte cryptographically secure random token (`crypto.getRandomValues(new Uint8Array(32))`) for each member.
  - Computes the SHA-256 digest (`crypto.subtle.digest('SHA-256', ...)`).
  - Inserts an individual token record into `public.visitor_access_tokens` bound specifically to that member's `visit_id` and `visitor_id`, with a 24-hour expiration and `is_revoked: false`.
  - Returns the raw token once in the JSON response payload (`createdMembers` list) so delegation members can individually self-checkout and transmit GPS location breadcrumbs.
  - Preserves initial `PENDING` status for individual face verification and turnstile check-in.

---

## 3. Automated Verification & Test Results

### 3.1 Stage S2.2 Remediation Test Suite (`scratch/test_stage_s2_2_remediation.ts`)
```
CAMPUSPASS — STAGE S2.2 REMEDIATION VERIFICATION TEST SUITE
--- TEST 1: Production Failure Isolation (No Silent Fallback) ---
  ✓ PASS: saveVisitor throws error on production database failure
  ✓ PASS: saveVisitor did NOT silently save to LocalStorage
  ✓ PASS: getVisitorById returns null on failure without reading LocalStorage
  ✓ PASS: saveGroup throws error on production database failure
  ✓ PASS: saveGroup did NOT silently save to LocalStorage
  ✓ PASS: approveVisitorEntry returns success: false on database lookup error
  ✓ PASS: checkInVisitor returns success: false on database lookup error
  ✓ PASS: recordVisitorExit returns success: false on database error

--- TEST 2: Explicit Demo Mode Verification ---
  ✓ PASS: Explicit Demo Mode: saveVisitor & getVisitorById work seamlessly

--- TEST 3, 4 & 5: Visitor Token Hashing & Authorization Invariants ---
  ✓ PASS: Token is cryptographically hashed
  ✓ PASS: Distinct visitors have distinct token hashes
  ✓ PASS: Valid raw visitor token A checks out Visit A successfully
  ✓ PASS: Duplicate checkout on Visit A is strictly rejected
  ✓ PASS: Token A cannot be used to check out Visit B (Cross-visitor token misuse rejected)
  ✓ PASS: Token A is permanently marked is_revoked = true upon checkout
  ✓ PASS: Token replay of revoked token A is rejected

--- TEST 6, 7 & 8: Staff JWT & Role Invariants ---
  ✓ PASS: SECURITY staff member is authorized
  ✓ PASS: VISITOR role cannot perform staff operations
  ✓ PASS: Deactivated staff member is rejected
  ✓ PASS: SECURITY officer cannot assign staff roles (ADMIN-only operation protected)
  ✓ PASS: ADMIN successfully performs staff provisioning

--- TEST 9 & 10: Group Member Distinct Tokens & Isolation ---
  ✓ PASS: Group members receive 3 distinct, cryptographically unique tokens
  ✓ PASS: Member 1 token cannot authorize Member 2 visit (Tokens cannot be interchanged)

--- TEST 11 & 12: GPS Location Tracking Requirements ---
  ✓ PASS: Tokenless GPS submission is rejected
  ✓ PASS: Valid active visitor token authorizes GPS update
  ✓ PASS: Revoked token cannot submit GPS location

TOTAL PASS: 26 | TOTAL FAIL: 0
```

### 3.2 Stage S2 Adapter Test Suite (`scratch/test_stage_s2_supabase_adapter.ts`)
- **Total Checks:** 31
- **Passed:** 31
- **Failed:** 0

### 3.3 Stage S1.2 Security Role Test Suite (`scratch/test_stage_s1_2_security_remediation.ts`)
- **Total Checks:** 28
- **Passed:** 28
- **Failed:** 0

### 3.4 Build & Type Verification
- `npx tsc --noEmit`: **Exit Code 0** (Zero type errors)
- `npm run build`: **Exit Code 0** (`dist/` built successfully)

---

## 4. Strict Non-Production Boundaries Maintained

- No live migrations applied to Supabase Cloud.
- No Edge Functions deployed.
- Firebase services remain 100% untouched.
- Stage S3 has NOT been started.

