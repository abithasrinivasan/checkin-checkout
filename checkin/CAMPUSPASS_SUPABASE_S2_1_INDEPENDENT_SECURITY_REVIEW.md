# CAMPUSPASS — STAGE S2.1: INDEPENDENT SECURITY CODE REVIEW & ARCHITECTURAL AUDIT

**Target:** Stage S2 Implementation (`SupabaseDataService` & Local Edge Functions)  
**Methodology:** Reverse Engineer Anything (REA) Static Analysis, Source Inspection & Mock Simulation  
**Date:** November 10, 2026  
**Auditor:** Independent Security Reviewer (REA Skill)  
**Status:** **AUDIT COMPLETE — VERDICT: BLOCKED FOR STAGE S3**

---

## 1. Executive Summary & Verdict

This independent audit conducted a thorough, adversarial inspection of the Stage S2 deliverables, including the Supabase Data Service Adapter ([`supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts)), client configuration ([`supabase.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabase.ts)), five local Edge Functions ([`supabase/functions/`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/)), automated test suites, and existing Firebase services.

The previous Stage S2 completion report claimed a clean "PASS" based on 31 passing assertions. However, an in-depth REA investigation has uncovered **three critical security and operational defects** that were masked by mock unit tests. If the frontend were connected to Supabase in Stage S3 with these defects present, all visitor self-checkouts, GPS tracking updates, and staff checkout requests would fail, and production database errors would be silently masked by false LocalStorage fallbacks.

### Final Verdict: **BLOCKED FOR STAGE S3**
Stage S3 (Frontend UI Integration) **must not proceed** until the confirmed vulnerabilities are remediated and verified under Stage S2.2.

---

## 2. Evaluation of the 12 Critical Checks

| # | Security / Architecture Requirement | Observed Status | Assessment |
| :- | :--- | :--- | :--- |
| **1** | **LocalStorage Fallback on Invalid Credentials** | When `isSupabaseConfigured === false` or `!client`, calls route to `StorageService` as intended. | **COMPLIANT** |
| **2** | **No Silent Fallback on Production DB Failure** | **VIOLATION FOUND.** Methods catch DB errors and silently save to LocalStorage even when configured. | **FAILED** |
| **3** | **Edge Function Auth & Role Authorization** | **VIOLATION FOUND.** Staff JWT is passed directly as a visitor token; `auth.uid()` context is lost. | **FAILED** |
| **4** | **Visitor & Group-Member Ownership** | Relational schema enforces foreign keys (`visitor_groups`, `visitor_group_members`, `visit_records`). | **COMPLIANT** |
| **5** | **Token Hashing & Expiration Security** | **VIOLATION FOUND.** Edge Functions & RPC pass raw tokens into SQL checking `token_hash = p_token` without hashing. | **FAILED** |
| **6** | **Checkout Cannot Affect Other Visits** | SQL procedure enforces `visit_id = v_record.id` on token lookup; cross-visitor checkout blocked. | **COMPLIANT** |
| **7** | **GPS Submissions Cannot Affect Other Visits** | SQL procedure enforces `visit_id = v_record.id` on token lookup; cross-visit GPS injection blocked. | **COMPLIANT** |
| **8** | **Registration Cannot Bypass PENDING Status** | `register-visitor` hardcodes `status: 'PENDING'`; PostgreSQL RLS enforces `status = 'PENDING'`. | **COMPLIANT** |
| **9** | **Service-Role Key Shielded from Frontend** | `src/services/supabase.ts` enforces runtime exception if `service_role` is supplied; never returned in HTTP bodies. | **COMPLIANT** |
| **10** | **Database Errors Not Converted to Success** | **VIOLATION FOUND.** `saveVisitor`, `saveGroup`, `saveVisitRecord` resolve `Promise<void>` on DB errors after local save. | **FAILED** |
| **11** | **Firebase Code & Workflows Intact** | Zero lines modified in `firebase.ts`, `firestoreService.ts`, or UI components. | **COMPLIANT** |
| **12** | **Audit Logs Tamper-Proof & Append-Only** | PostgreSQL RLS explicitly sets `audit_logs_deny_update` and `audit_logs_deny_delete` to `USING (false)`. | **COMPLIANT** |

---

## 3. Confirmed Vulnerabilities & Defect Analysis

### Vulnerability 1: Silent LocalStorage Fallback and Error Masking in Production Mode
- **Severity:** **HIGH**
- **Affected Files & Lines:**
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L121-L133) (`saveVisitor`, Lines 125–133)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L204-L215) (`saveGroup`, Lines 208–215)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L333-L344) (`saveVisitRecord`, Lines 337–344)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L146-L177) (`getVisitorById`, Lines 152–154, 175–177)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L432-L434) (`approveVisitorEntry`, Lines 432–434)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L507-L509) (`checkInVisitor`, Lines 507–509)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L580-L582) (`rejectVisitorEntry`, Lines 580–582)
- **Detailed Mechanism:**
  In `updateVisitorLocation` (Lines 736–743), the adapter strictly separates Demo Mode from Production Mode, refusing to fall back to LocalStorage when `isConfigured === true`. However, in `saveVisitor`, `saveGroup`, and `saveVisitRecord`, the adapter catches database errors (such as RLS denials, network interruptions, or constraint errors) and executes:
  ```typescript
  if (error) {
    console.warn('[CampusPass Supabase] saveVisitor upsert error:', error.message);
    StorageService.saveVisitor(visitor); // SILENT FALLBACK IN PRODUCTION!
  }
  ```
- **Security & Operational Impact:**
  1. **False Success Masking:** Because `saveVisitor` returns `Promise<void>`, resolving after writing to `StorageService` gives the calling registration form the false impression that the visitor was saved to the central cloud database.
  2. **Phantom Registrations:** The visitor's record exists only on the local device's browser storage. Security turnstiles at campus gates querying Supabase will have no record of the visitor.
  3. **Inconsistent State:** In `approveVisitorEntry` and `checkInVisitor`, if `visitorData` is not found in Supabase, the function falls back to `StorageService.checkInVisitor(visitorId)` and returns `{ success: true }`, creating an out-of-sync phantom admission.

---

### Vulnerability 2: Plaintext Token vs. SHA-256 Hash Mismatch in Stored Procedures & Edge Functions
- **Severity:** **HIGH**
- **Affected Files & Lines:**
  - [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L664-L670) (`visitor_checkout` SQL, Lines 664–670)
  - [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L786-L792) (`record_visitor_location` SQL, Lines 786–792)
  - [`supabase/functions/visitor-checkout/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/visitor-checkout/index.ts#L57-L62) (Line 61)
  - [`supabase/functions/record-gps-location/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/record-gps-location/index.ts#L60-L70) (Line 65)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L676-L688) (Line 680)
  - [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabaseDataService.ts#L808-L816) (Line 810)
- **Detailed Mechanism:**
  When a visitor is registered via [`register-visitor`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-visitor/index.ts#L88-L95), the server generates a 32-byte cryptographic token, computes its SHA-256 digest (`tokenHash`), and stores the hash in `public.visitor_access_tokens.token_hash`. The raw unhashed token (`rawToken`) is returned to the visitor.
  
  When verifying tokens in [`verify-visitor-token`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/verify-visitor-token/index.ts#L50-L57), the function correctly hashes the incoming raw token with SHA-256 before querying `WHERE token_hash = tokenHash`.
  
  However, in `visitor-checkout/index.ts`, `record-gps-location/index.ts`, and `supabaseDataService.ts`, the raw unhashed token is passed directly as `p_token`. Inside PostgreSQL:
  ```sql
  SELECT * INTO v_token_record
  FROM public.visitor_access_tokens
  WHERE token_hash = p_token
    AND visit_id = v_record.id
    AND is_revoked = false
    AND expires_at > now();
  ```
  The SQL query compares the stored SHA-256 hash against the raw unhashed token!
- **Security & Operational Impact:**
  `token_hash = p_token` will **never match** for any valid visitor. Every legitimate visitor self-checkout and GPS location submission will be rejected by the database with:
  `PERMISSION DENIED: Invalid, expired, revoked, or mismatched visitor access token.`

---

### Vulnerability 3: Edge Function Security Staff Authentication Conflation & Context Loss
- **Severity:** **MEDIUM**
- **Affected Files & Lines:**
  - [`supabase/functions/visitor-checkout/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/visitor-checkout/index.ts#L39-L62) (Lines 39–62)
  - [`supabase/functions/record-gps-location/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/record-gps-location/index.ts#L47-L70) (Lines 47–70)
- **Detailed Mechanism:**
  The `visitor-checkout` and `record-gps-location` Edge Functions initialize a Supabase client using `SUPABASE_SERVICE_ROLE_KEY`:
  ```typescript
  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  ```
  When an authenticated security officer calls `visitor-checkout` with their user session header (`Authorization: Bearer <staff_supabase_jwt>`), the Edge Function:
  1. Strips the Bearer header and assigns it to `token = authHeader.substring(7).trim()`.
  2. Passes the entire staff JWT as `p_token` to `visitor_checkout(p_visit_id, ..., p_token)`.
  3. Calls the RPC over a generic `service_role` connection without forwarding the caller's JWT auth context.
  
  In PostgreSQL, `auth.uid()` evaluates to `NULL` (since the RPC runs via service role without user impersonation). As a consequence:
  - `public.is_staff()` returns `FALSE`.
  - The procedure enters `ELSIF p_token IS NOT NULL`, treating the staff JWT as an unhashed visitor access token.
  - Token lookup fails, and the staff officer's checkout is rejected with `PERMISSION DENIED`.
- **Security & Operational Impact:**
  Security guards and administrators cannot use the checkout or GPS Edge Functions using their standard Supabase session JWTs.

---

### Vulnerability 4: Absence of Visitor Access Tokens in Group Delegation Registration
- **Severity:** **LOW / FUNCTIONAL GAP**
- **Affected Files & Lines:**
  - [`supabase/functions/register-group/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-group/index.ts#L120-L160) (Lines 120–160)
- **Detailed Mechanism:**
  When [`register-group`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-group/index.ts) registers contingent members, it creates rows in `visitors`, `visitor_groups`, `visitor_group_members`, and `visit_records`, but does not generate or insert entries into `visitor_access_tokens` for the leader or members.
- **Security & Operational Impact:**
  Group delegation members who later attempt individual QR self-checkout or background GPS tracking will have no valid access token in `visitor_access_tokens`, preventing them from closing their visits.

---

## 4. Testing Evidence & Limitations

### 4.1 Static REA Codebase Inspection
- **Examined:** All 1,167 lines of `supabaseDataService.ts`, all 871 lines of `20261110_init_schema.sql`, and all 5 Edge Functions.
- **Result:** Confirmed the presence of the 4 vulnerabilities documented above.

### 4.2 Mock & In-Memory Simulation Tests
- **Test File:** [`scratch/test_stage_s2_supabase_adapter.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/scratch/test_stage_s2_supabase_adapter.ts)
- **Outcome:** 31/31 assertions passed.
- **Critical Limitation of Previous Tests:**
  The mock simulator in `test_stage_s2_supabase_adapter.ts` mocked the RPC response:
  ```typescript
  if (name === 'visitor_checkout') {
    return { data: { success: true, message: 'Checkout successful' }, error: null };
  }
  ```
  Because the RPC was mocked at the interface boundary, the test **did not execute the actual SQL query** (`WHERE token_hash = p_token`). Thus, the mock test masked the token hash mismatch!

### 4.3 Real PostgreSQL / Live Database Tests
- **Status:** **0 TESTS EXECUTED ON LIVE DATABASE.**
- In accordance with the Stage S2 mandate ("strict non-production restrictions, do not apply migrations to live database"), no tests were run against a live Supabase instance.
- **Audit Requirement:** The team must not report or claim live database verification until real database connectivity is tested with valid project credentials.

---

## 5. Required Remediation Plan (Stage S2.2 Roadmap)

Before Stage S3 can proceed, the following fixes must be implemented in Stage S2.2:

1. **Eliminate Silent LocalStorage Fallback in `supabaseDataService.ts`:**
   - In `saveVisitor`, `saveGroup`, and `saveVisitRecord`: When `this.isConfigured === true`, any database error from Supabase must throw or return a descriptive error `{ success: false, error: ... }`. Never silently call `StorageService`.
   - In `getVisitorById`, `getGroupById`, and query methods: When `this.isConfigured === true`, return `null` or empty array on missing/error; do not silently read from LocalStorage.
   - Restrict `StorageService` calls strictly to explicit Demo Mode (`!this.isConfigured || !this.client`).

2. **Fix Token Hashing in SQL Stored Procedures and Edge Functions:**
   - Update `visitor_checkout` and `record_visitor_location` in SQL:
     Either compute `encode(digest(p_token, 'sha256'), 'hex')` within the stored procedure, OR update the callers (`supabaseDataService.ts`, `visitor-checkout/index.ts`, `record-gps-location/index.ts`) to hash `p_token` with SHA-256 before passing it to the RPC.
     *(Recommendation: Compute `encode(digest(trim(p_token), 'sha256'), 'hex')` directly inside the PostgreSQL stored procedures, or check both raw and hashed token to ensure defense-in-depth).*

3. **Separate Staff JWT Authorization from Visitor Access Tokens in Edge Functions:**
   - In `visitor-checkout/index.ts` and `record-gps-location/index.ts`:
     Check if the incoming `Authorization` header is a Supabase Auth user JWT. If so, verify caller role via `supabase.auth.getUser(jwt)` and invoke the RPC under user auth context.
     If the caller is an unauthenticated visitor, extract the visitor token from body or `x-visitor-token` header and pass it as `p_token`.

4. **Issue Visitor Access Tokens in `register-group`:**
   - In `register-group/index.ts`: Generate 32-byte secure tokens for the group leader and members, hash with SHA-256, and store in `visitor_access_tokens` so group members can use GPS and self-checkout.

---

## 6. Remaining Risks

1. **Dual-Stack Desynchronization:** While Firebase and Demo Mode remain 100% operational, premature switching of UI components to Supabase before remediating the token hash mismatch would break production visitor exits.
2. **Realtime Exclusions:** `audit_logs` and `visitor_access_tokens` are correctly excluded from Supabase Realtime publication to prevent unauthorized eavesdropping.

---

## 7. Final Audit Verdict

```
================================================================================
AUDIT VERDICT: STAGE S3 BLOCKED
================================================================================
Critical Vulnerabilities Identified: 3
Functional Gaps Identified:          1
Live Database Tests Claimed:         0 (Correctly acknowledged)
Regression on Existing Firebase:     0 (Intact and functional)

Action Required:
Implement Stage S2.2 remediation to resolve the token hash mismatch,
eliminate silent LocalStorage fallbacks in production mode, and fix staff JWT
handling in Edge Functions before proceeding to Stage S3.
================================================================================
```

