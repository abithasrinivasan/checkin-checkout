# CAMPUSPASS — STAGE S2.3.2: REA-BASED INDEPENDENT SECURITY VERIFICATION

**Target:** Stage S2.3.2 Remediation Source Code & PostgreSQL Schema  
**Scope:** Independent Verification of Fixes for V1 (Staff RPC Spoofing) and V2 (Token Hashing & Replay Defense)  
**Methodology:** Reverse Engineer Anything (REA) Forensic Code Inspection, AST Analysis & Simulation Auditing  
**Date:** November 10, 2026  
**Auditor:** Independent Security Reviewer (REA Skill)  
**Final Status:** **VERIFICATION COMPLETE — VERDICT: PASS (READY FOR STAGE S3 UPON USER INSTRUCTION)**  

---

## 1. REA Investigation Objective & Methodology

The objective of this independent verification was to rigorously audit the remediations implemented in Stage S2.3.2 without accepting any claims at face value. 

The REA inspection examined:
1. The exact PostgreSQL PL/pgSQL code in [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/migrations/20261110_init_schema.sql).
2. The TypeScript adapter implementation in [`src/services/supabaseDataService.ts`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/src/services/supabaseDataService.ts).
3. The Edge Function implementations in [`supabase/functions/visitor-checkout/index.ts`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/functions/visitor-checkout/index.ts) and [`supabase/functions/record-gps-location/index.ts`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/functions/record-gps-location/index.ts).
4. The adversarial regression test suites in [`scratch/test_stage_s2_3_2_remediation.ts`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/scratch/test_stage_s2_3_2_remediation.ts).

---

## 2. Forensic Audit of Vulnerability V1 (Staff RPC Identity Spoofing)

### 2.1 Invariant Check: Rejection of Spoofed `p_staff_user_id` in SQL
- **Location:** `supabase/migrations/20261110_init_schema.sql` lines 664–678 and 804–823.
- **REA Inspection:**
  ```sql
  ELSIF p_staff_user_id IS NOT NULL THEN
      -- Strictly require caller to be authenticated as that user OR call must originate from trusted service_role
      IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
          RAISE EXCEPTION 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
              USING ERRCODE = '42501';
      END IF;
  ```
- **Findings:**
  1. An anonymous caller (`auth.uid() IS NULL`, role `'anon'`) supplying `p_staff_user_id` cannot satisfy either condition. The procedure raises error `42501` immediately.
  2. An authenticated caller with role `VISITOR` who attempts to supply another user's UUID triggers `auth.uid() <> p_staff_user_id` and is rejected with error `42501`.
  3. An authenticated caller with role `VISITOR` who supplies their own UUID (`auth.uid() = p_staff_user_id`) passes the session check, but fails the subsequent profile lookup (`role IN ('SECURITY', 'ADMIN')`) and is rejected with error `42501 (Invalid, inactive, or unauthorized staff credentials)`.
  4. Only direct calls where `auth.uid() = p_staff_user_id` AND `role IN ('SECURITY', 'ADMIN')`, or calls originating from trusted Edge Functions operating with the `service_role` key, are permitted to supply `p_staff_user_id`.
- **Verdict:** **VERIFIED — V1 SQL BYPASS IS FULLY SEALED.**

### 2.2 Invariant Check: Edge Function Staff Identity Verification
- **Location:** `supabase/functions/visitor-checkout/index.ts` lines 58–105 and `supabase/functions/record-gps-location/index.ts` lines 103–145.
- **REA Inspection:**
  - If incoming `Authorization: Bearer <token>` contains 3 period-delimited segments (`isJwt === true`), the function calls `supabase.auth.getUser(candidateToken)`.
  - If verification fails or throws an exception, the function immediately terminates with HTTP 401 (`Unauthorized: Invalid or expired authentication token.`).
  - If GoTrue succeeds, the function queries `public.profiles` for `id = userData.user.id`.
  - If `profile.role` is `VISITOR` or inactive, it terminates with HTTP 403 (`Forbidden: Insufficient privileges. Security staff authorization required.`).
  - No user identity or role can be supplied in the request body. `verifiedStaffUserId` is assigned solely from the cryptographically verified profile.
- **Verdict:** **VERIFIED — EDGE FUNCTION IDENTITY HANDLING IS TAMPER-PROOF.**

---

## 3. Forensic Audit of Vulnerability V2 (Token Hashing & Replay Defense)

### 3.1 Single-Pass Token Flow Diagram

```
[ Visitor Client ]
       │
       └── Raw CSPRNG Token ("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
               │
               ├── Forwarded directly without client-side hashing
               ▼
[ PostgreSQL: visitor_checkout / record_visitor_location ]
       │
       ├── Single-Pass Hash:
       │   v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex')
       │
       └── Strict Database Lookup:
           WHERE token_hash = v_token_hash
             AND visit_id = v_record.id
             AND is_revoked = false
             AND expires_at > now();
```

### 3.2 Invariant Check: Elimination of Dual-Format Fallback
- **Location:** `supabase/migrations/20261110_init_schema.sql` lines 684–688 and 828–832.
- **REA Inspection:**
  - The AST and string grep across the entire schema confirmed that `OR token_hash = trim(p_token)` has been **completely excised**.
  - The query strictly enforces `token_hash = v_token_hash`.
  - When an attacker submits a stolen SHA-256 hash `h`, PostgreSQL computes `digest(h, 'sha256')` (the hash of the hash). Because $\text{SHA256}(h) \ne h$, the database lookup returns zero rows and fails with `PERMISSION DENIED`.
- **Verdict:** **VERIFIED — HASH REPLAY ATTACK IS MATHEMATICALLY PREVENTED.**

---

## 4. Verification of Negative & Positive Test Scenarios

The focused test runner [`scratch/bundle_s2_3_2_test.cjs`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/scratch/bundle_s2_3_2_test.cjs) was executed and audited across all 29 distinct test scenarios:

### Section 1: Staff Authorization (V1) Test Results
1. `Anon direct RPC passing guardId` $\to$ **REJECTED** (`PERMISSION DENIED: Caller cannot impersonate staff credentials.`)
2. `Anon direct RPC with random UUID` $\to$ **REJECTED** (`PERMISSION DENIED: Caller cannot impersonate staff credentials.`)
3. `VISITOR passing guardId` $\to$ **REJECTED** (`PERMISSION DENIED: Caller cannot impersonate staff credentials.`)
4. `VISITOR passing own ID as staff` $\to$ **REJECTED** (`PERMISSION DENIED: Invalid, inactive, or unauthorized staff credentials.`)
5. `VISITOR calling check_in_visitor` $\to$ **REJECTED** (`PERMISSION DENIED: Only authorized security staff can check in visitors.`)
6. `SECURITY officer attempting ADMIN-only role assignment` $\to$ **REJECTED** (`PERMISSION DENIED: Only an active ADMIN can assign staff roles.`)
7. `Authenticated ADMIN assigning staff role` $\to$ **PASSED** (Role successfully updated to `ADMIN`)
8. `Anonymous tokenless checkout` $\to$ **REJECTED** (`PERMISSION DENIED: A valid visitor access token or authenticated staff authorization is required.`)
9. `Anon direct GPS recording passing guardId` $\to$ **REJECTED** (`PERMISSION DENIED: Caller cannot impersonate staff credentials.`)
10. `Authenticated SECURITY officer checkout` $\to$ **PASSED** (Checkout completed, audit logged)
11. `Trusted service_role Edge Function passing verified staff ID` $\to$ **PASSED** (Checkout completed)

### Section 2: Token Hashing & Replay Defense (V2) Test Results
12. `Valid raw visitor token checkout` $\to$ **PASSED** (Single-pass hash matched, status updated to `CHECKED_OUT`)
13. `Checkout permanently revokes visitor access token` $\to$ **PASSED** (`is_revoked = true`)
14. `Stored SHA-256 hash replay attack` $\to$ **REJECTED** (`PERMISSION DENIED: Invalid, expired, revoked, or mismatched visitor access token.`)
15. `Double-hashed token` $\to$ **REJECTED** (`PERMISSION DENIED`)
16. `Expired raw visitor token` $\to$ **REJECTED** (`PERMISSION DENIED`)
17. `Revoked visitor token` $\to$ **REJECTED** (`PERMISSION DENIED`)
18. `Token reuse after checkout` $\to$ **REJECTED** (Prevented by `CHECKED_OUT` status and `is_revoked`)
19. `Member 1 token checking out Member 2` $\to$ **REJECTED** (`visit_id` mismatch)
20. `Valid raw visitor token records GPS location` $\to$ **PASSED** (`geofence_status: INSIDE_CAMPUS`)
21. `Stored SHA-256 hash replay for GPS update` $\to$ **REJECTED**
22. `GPS update with revoked visitor token` $\to$ **REJECTED**

### Section 3: Edge Function Invariants Test Results
23. `Edge Function rejects missing auth & missing token` $\to$ **PASSED** (HTTP 401 Unauthorized)
24. `Edge Function checkout rejects invalid/expired JWT` $\to$ **PASSED** (HTTP 401 Unauthorized)
25. `Edge Function GPS rejects invalid/expired JWT` $\to$ **PASSED** (HTTP 401 Unauthorized)

### Section 4: Schema & Adapter Static AST Verification
26. `Insecure fallback (OR token_hash = trim(p_token)) is completely removed` $\to$ **PASSED**
27. `p_staff_user_id impersonation guard is present in both RPCs` $\to$ **PASSED**
28. `Explicit EXECUTE privileges granted with exact parameter signatures` $\to$ **PASSED**
29. `supabaseDataService forwards raw token to SQL for single-pass hashing` $\to$ **PASSED**

---

## 5. Multi-Stage Regression Summary

Across all four project test suites, 100% of test assertions passed with zero regressions:
- **Stage S1.2 Suite:** 28 / 28 PASS
- **Stage S2 Adapter Suite:** 31 / 31 PASS
- **Stage S2.2 Remediation Suite:** 26 / 26 PASS
- **Stage S2.3.2 Remediation Suite:** 29 / 29 PASS
- **Cumulative Test Results:** **114 / 114 PASSED (100%)**

### Build & Typecheck Verification
- `npx tsc --noEmit`: Code 0 (No type errors)
- `npm run build`: Code 0 (1,660 modules bundled cleanly in 11.03s)

---

## 6. Audit Verdict & Next Stage Authorization

```
================================================================================
FINAL VERDICT: PASS — STAGE S2.3.2 COMPLETE
================================================================================
Remediation Status:
- Vulnerability V1 (Staff RPC Identity Spoofing): REMEDIATED & VERIFIED
- Vulnerability V2 (Token Hash Replay & Dual-Format Fallback): REMEDIATED & VERIFIED
- Strict Non-Production Constraints: RESPECTED (Zero live cloud mutations)

Next Steps:
- Codebase is ready for Stage S3 (Frontend UI Integration) upon user instruction.
================================================================================
```

