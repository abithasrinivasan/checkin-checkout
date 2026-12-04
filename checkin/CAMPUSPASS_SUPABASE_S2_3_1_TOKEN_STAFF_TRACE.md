# CAMPUSPASS — STAGE S2.3.1: TOKEN & STAFF AUTHORIZATION TRACE REPORT

**Target:** Stage S2.2 Implementation & Database Schema  
**Investigation Focus:** Visitor Token Cryptographic Trace & Staff JWT Authorization Integrity  
**Methodology:** Reverse Engineer Anything (REA) Source Code Trace, AST Inspection & Call-Graph Analysis  
**Date:** November 10, 2026  
**Auditor:** Independent Security Reviewer (REA Skill)  
**Status:** **AUDIT COMPLETE — VERDICT: BLOCKED FOR STAGE S3**

---

## 1. Executive Summary & Audit Verdict

A focused, adversarial security investigation was conducted into the Stage S2.2 token hashing pipeline and staff authorization workflows. The goal was to trace values from generation to database persistence and execution without relying on prior completion reports.

### Key Audit Findings
1. **Investigation A (Token Hashing):** **AMBIGUOUS DUAL-FORMAT FALLBACK DETECTED.**
   In PostgreSQL stored procedures `visitor_checkout` and `record_visitor_location`, the query checks `WHERE (token_hash = v_token_hash OR token_hash = trim(p_token))`. Because the frontend adapter and Edge Functions pre-hash raw tokens into SHA-256 strings, SQL calculates a double-hash (`SHA256(SHA256(rawToken))`) in `v_token_hash` and matches **only** because of the fallback `OR token_hash = trim(p_token)`. This fallback allows an attacker possessing only the stored hash to authenticate without knowing the secret raw token preimage.
2. **Investigation B (Staff Authorization):** **DIRECT RPC STAFF SPOOFING VULNERABILITY DETECTED.**
   In `visitor_checkout` and `record_visitor_location`, the procedures accept parameter `p_staff_user_id UUID DEFAULT NULL`. The SQL procedure verifies only that `p_staff_user_id` exists in `public.profiles` as an active staff profile. Because both stored procedures are granted to `anon` via PostgREST, **any anonymous public caller can invoke the RPC directly with the UUID of any known campus security officer and bypass all token and Edge Function authorization checks**.

### Final Audit Verdict: **STAGE S3 IS BLOCKED**
Stage S3 must remain blocked until these two security vulnerabilities are remediated and verified under Stage S2.3.2.

---

## 2. Investigation A — Token Hashing Lifecycle Trace

### 2.1 Step-by-Step Value Flow Trace

| Step | Component / Location | Action Performed | Exact Value Type / Format | Exact File & Line |
| :--- | :--- | :--- | :--- | :--- |
| **1. Generation** | `register-visitor/index.ts` & `register-group/index.ts` | 32-byte CSPRNG bytes converted to hex string | 64-character lowercase hex string (`rawToken`) | `register-visitor/index.ts`: L82–86<br>`register-group/index.ts`: L170–175 |
| **2. Storage Hashing** | `register-visitor/index.ts` & `register-group/index.ts` | Computes SHA-256 digest of `rawToken` | 64-character hex string: $\text{SHA256}(\text{rawToken})$ | `register-visitor/index.ts`: L88–94<br>`register-group/index.ts`: L176–182 |
| **3. Database Insertion** | PostgreSQL `visitor_access_tokens` | Inserts computed SHA-256 digest into `token_hash` | Stored in `token_hash` column (raw token is never stored) | `register-visitor/index.ts`: L144<br>`register-group/index.ts`: L189 |
| **4. Response to Client** | HTTP 201 Response Payload | Returns `token: rawToken` once to client | 64-character hex string (`rawToken`) | `register-visitor/index.ts`: L170<br>`register-group/index.ts`: L206 |
| **5. Frontend Dispatch** | `supabaseDataService.ts` | Calls `computeSha256Hex(token.trim())` | 64-character hex string: $\text{SHA256}(\text{rawToken})$ | `supabaseDataService.ts`: L665, L807 |
| **6. Edge Function Dispatch** | `visitor-checkout/index.ts` & `record-gps-location/index.ts` | Calls `crypto.subtle.digest('SHA-256', ...)` on candidate token | 64-character hex string: $\text{SHA256}(\text{rawToken})$ | `visitor-checkout/index.ts`: L85, L97<br>`record-gps-location/index.ts`: L128, L140 |
| **7. SQL Procedure Input** | PostgreSQL `p_token` | Receives candidate hash from Edge Function / adapter | `p_token` = $\text{SHA256}(\text{rawToken})$ | `20261110_init_schema.sql`: L624, L760 |
| **8. SQL Procedure Hashing** | PostgreSQL `visitor_checkout` & `record_visitor_location` | Calls `encode(digest(trim(p_token), 'sha256'), 'hex')` | `v_token_hash` = $\text{SHA256}(\text{SHA256}(\text{rawToken}))$ (**DOUBLE HASH**) | `20261110_init_schema.sql`: L679, L821 |
| **9. SQL Procedure Query** | PostgreSQL Table Lookup | Evaluates: `WHERE (token_hash = v_token_hash OR token_hash = trim(p_token))` | Matches on `token_hash = trim(p_token)` because `token_hash` $\ne$ `v_token_hash` | `20261110_init_schema.sql`: L684, L825 |

---

### 2.2 Token Value-Flow Architecture Diagram

```
[ Visitor Registration ]
        │
        ├── 1. Generate 32 bytes CSPRNG  ──────>  rawToken (64 hex chars)
        │                                             │
        ├── 2. Hash with SHA-256         ──────>  tokenHash = SHA256(rawToken)
        │                                             │
        ├── 3. INSERT INTO visitor_access_tokens (token_hash = tokenHash)
        │
        └── 4. Return to Client in HTTP Response: { token: rawToken }
                                                       │
                                                       ▼
[ Visitor Mobile Client ] ───────────────────────── rawToken
        │
        ├── A. Client Adapter (supabaseDataService.ts: L665):
        │      tokenHash = SHA256(rawToken)
        │      Sends p_token = tokenHash to SQL RPC
        │
        └── B. HTTP Edge Function (visitor-checkout/index.ts: L93):
               visitorTokenHash = SHA256(rawToken)
               Sends p_token = visitorTokenHash to SQL RPC
                        │
                        ▼
[ PostgreSQL Stored Procedure ] (visitor_checkout / record_visitor_location)
        │
        ├── Receives p_token (which is ALREADY SHA256(rawToken))
        │
        ├── Re-hashes: v_token_hash := encode(digest(p_token, 'sha256'), 'hex')
        │   ==> v_token_hash is now SHA256(SHA256(rawToken))  [DOUBLE HASH!]
        │
        └── Lookup: WHERE (token_hash = v_token_hash OR token_hash = trim(p_token))
                            │                                  │
                            ├── FAILS! (Hash != Double-Hash)   └── MATCHES! (token_hash == p_token)
```

---

### 2.3 Cryptographic Invariant Analysis & Vulnerabilities in Investigation A

#### Invariant Requirement
The stored SHA-256 digest must be compared against **exactly one** SHA-256 digest of the original raw token. No ambiguous dual-format fallback.

#### Audit Finding: **FAILED (VULNERABILITY CONFIRMED)**
1. **Ambiguous Dual-Format Fallback (`OR token_hash = trim(p_token)`):**
   In [`20261110_init_schema.sql`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/migrations/20261110_init_schema.sql#L684) lines 684 and 825:
   `WHERE (token_hash = v_token_hash OR token_hash = trim(p_token))`
   If an adversary steals or observes a stored hash (from an audit log, a database snapshot, or a network intercept), they do not need to crack or know the raw token preimage. Passing `p_token = <stolen_hash>` satisfies `token_hash = trim(p_token)`. The stored hash effectively acts as an alternative bearer password.
2. **Double Hashing Discrepancy:**
   Because both the frontend adapter and the Edge Functions pre-hash the raw token before calling the RPC, PostgreSQL hashes an already-hashed token. The primary check `token_hash = v_token_hash` fails every time. The system works only because of the insecure fallback branch.
3. **Consistency between Checkout and GPS:**
   Both `visitor_checkout` and `record_visitor_location` use the identical convention. While internally consistent, both suffer from the same dual-format flaw.

---

## 3. Investigation B — Staff Authorization Lifecycle Trace

### 3.1 Trace of a SECURITY User's Request

```
[ Security Officer Request ]
        │
        └── HTTP POST /functions/v1/visitor-checkout
            Headers: { "Authorization": "Bearer <staff_supabase_jwt>" }
            Body:    { "visitId": "REC-VISIT-001" }
                        │
                        ▼
[ Edge Function: visitor-checkout/index.ts ]
        │
        ├── 1. supabase.auth.getUser(jwt)  (L58)
        │      ├── Checks JWT signature against project secret
        │      └── Validates standard claims (iss, exp, nbf)  ──>  userData.user.id
        │
        ├── 2. Query public.profiles WHERE id = userData.user.id (L61–65)
        │      ├── Checks profile.role IN ('SECURITY', 'ADMIN')
        │      └── Checks profile.is_active === true  ──>  verifiedStaffUserId
        │
        ├── 3. Role Restriction Check (L69–78):
        │      └── If role === 'VISITOR', terminates with HTTP 403 Forbidden!
        │
        └── 4. Dispatch to SQL Stored Procedure (L114–120):
               Calls supabase.rpc('visitor_checkout', {
                 p_visit_id: body.visitId,
                 p_gate_id: 'gate-01',
                 p_reason: 'STAFF_MANUAL_CHECKOUT',
                 p_token: null,
                 p_staff_user_id: verifiedStaffUserId
               })
                        │
                        ▼
[ PostgreSQL: visitor_checkout(..., p_staff_user_id) ]
        │
        └── Lines 664–676:
            ELSIF p_staff_user_id IS NOT NULL THEN
                SELECT role::text INTO v_caller_role
                FROM public.profiles
                WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN');
                IF FOUND THEN
                    v_is_authorized := true;
                    v_caller_id := p_staff_user_id;
```

---

### 3.2 Evaluation of the 8 Staff Authorization Checks

| # | Invariant Check | Source Evidence | Status |
| :- | :--- | :--- | :--- |
| **1** | **JWT Signature & Expiry Checked** | `visitor-checkout/index.ts`: L58; `record-gps-location/index.ts`: L102. `supabase.auth.getUser()` verifies signature and expiry against GoTrue/Auth server. | **PASS** |
| **2** | **Role Read from Trusted DB State** | `visitor-checkout/index.ts`: L61–65; `record-gps-location/index.ts`: L104–108. Direct query to `public.profiles`. Client claims in JWT are ignored. | **PASS** |
| **3** | **Body Cannot Override Identity** | `visitor-checkout/index.ts`: L29; `record-gps-location/index.ts`: L41. Request body contains only `visitId`, `gateId`, `reason`. No identity or role fields are accepted from body. | **PASS** |
| **4** | **Service-Role Client Isolation** | Privileged service-role execution occurs only after `verifiedStaffUserId` is established. | **PASS** |
| **5** | **SQL Stored Procedures Cannot Trust Arbitrary `p_staff_user_id`** | **CRITICAL DEFECT.** In `visitor_checkout` (L664–676) and `record_visitor_location` (L801–812), the SQL procedure checks only if `p_staff_user_id` is an active staff profile in `profiles`. It does **not** verify that the caller is authenticated as that staff member or that the session is `service_role`. | **FAIL** |
| **6** | **SECURITY Cannot Execute ADMIN Operations** | `admin_assign_staff_role` (SQL L326) and `admin_toggle_staff_status` (SQL L371) enforce `IF NOT public.is_admin() THEN RAISE EXCEPTION`. SECURITY users receive error `42501`. | **PASS** |
| **7** | **VISITOR Cannot Perform Staff Operations** | `visitor-checkout/index.ts` (L70–78) and `record-gps-location/index.ts` (L112–120) return HTTP 403 if `profile.role === 'VISITOR'`. In SQL, `check_in_visitor` enforces `public.is_staff()`. | **PASS** |
| **8** | **Direct RPC Calls Cannot Bypass Edge Function Checks** | **CRITICAL DEFECT.** `GRANT EXECUTE ON FUNCTION public.visitor_checkout(...) TO anon, authenticated;` allows any anonymous caller to directly call the RPC via PostgREST and supply any known guard's UUID in `p_staff_user_id`, completely bypassing the Edge Function. | **FAIL** |

---

### 3.3 Deep-Dive on the `p_staff_user_id` RPC Bypass Vulnerability

#### The Vulnerability Mechanism
In [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/migrations/20261110_init_schema.sql#L901-L905):
```sql
GRANT EXECUTE ON FUNCTION public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_visitor_location(..., UUID) TO anon, authenticated;
```
Because the functions are granted to `anon`:
An unauthenticated public attacker can invoke the Supabase REST RPC endpoint directly:
```http
POST /rest/v1/rpc/visitor_checkout HTTP/1.1
Host: your-project.supabase.co
apikey: <SUPABASE_ANON_KEY>
Content-Type: application/json

{
  "p_visit_id": "REC-TARGET-001",
  "p_staff_user_id": "c1a2b3c4-0000-0000-0000-000000000001"
}
```
Inside PostgreSQL (`visitor_checkout` lines 664–676):
```sql
ELSIF p_staff_user_id IS NOT NULL THEN
    SELECT role::text INTO v_caller_role
    FROM public.profiles
    WHERE id = p_staff_user_id AND is_active = true AND role IN ('SECURITY', 'ADMIN');

    IF FOUND THEN
        v_is_authorized := true;
        v_caller_id := p_staff_user_id;
```
If `c1a2b3c4-0000-0000-0000-000000000001` is the UUID of **any** active security officer or administrator on campus:
1. `FOUND` evaluates to `TRUE`.
2. `v_is_authorized` is set to `TRUE`.
3. The visitor is immediately checked out without a token, without staff credentials, and without passing through the Edge Function.

An identical vulnerability exists in `record_visitor_location` (lines 801–812), allowing arbitrary GPS coordinate injection into any active visit by supplying a guard's UUID.

---

## 4. Confirmed Vulnerabilities Summary

| # | Vulnerability Name | Severity | Exact File & Line Reference | Impact |
| :- | :--- | :--- | :--- | :--- |
| **V1** | **Arbitrary Staff RPC Spoofing** | **CRITICAL** | `20261110_init_schema.sql`: L664–676, L801–812, L901–905 | Any anonymous user can supply an active guard's UUID in `p_staff_user_id` to check out visitors or inject GPS coordinates directly via PostgREST without credentials. |
| **V2** | **Ambiguous Dual-Format Token Hashing** | **HIGH** | `20261110_init_schema.sql`: L684, L825 | Stored procedure accepts pre-hashed tokens (`OR token_hash = trim(p_token)`), turning stored SHA-256 hashes into reusable bearer credentials. |
| **V3** | **Client/Server Double Hashing** | **MEDIUM** | `supabaseDataService.ts`: L665, L807;<br>`visitor-checkout/index.ts`: L85, L97;<br>`20261110_init_schema.sql`: L679, L821 | Adapter and Edge Functions hash raw token into hex, and SQL hashes it again, creating an unnecessary double-hash and relying on the insecure fallback to match. |

---

## 5. Minimal Required Remediation Plan (Stage S2.3.2)

To achieve a clean PASS, the following minimal, targeted fixes must be applied:

### Fix 1: Secure `p_staff_user_id` in Stored Procedures
In `visitor_checkout` and `record_visitor_location`:
Only permit `p_staff_user_id` when the database caller is **either** the authenticated user (`auth.uid() = p_staff_user_id`) **or** the database session role is strictly `service_role` (invoked by a trusted Edge Function):
```sql
ELSIF p_staff_user_id IS NOT NULL THEN
    -- Strictly require caller to be authenticated as that user OR call must originate from trusted service_role
    IF auth.uid() <> p_staff_user_id AND current_setting('request.jwt.claim.role', true) <> 'service_role' THEN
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
        RAISE EXCEPTION 'PERMISSION DENIED: Invalid or unauthorized staff credentials.'
            USING ERRCODE = '42501';
    END IF;
```

### Fix 2: Standardize Single-Pass Token Hashing
Establish a single, unambiguous hashing rule:
1. **Rule:** Raw visitor tokens are passed into stored procedures as plaintext `p_token`.
2. **PostgreSQL Action:** Stored procedures perform the one and only hash:
   ```sql
   v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
   SELECT * INTO v_token_record
   FROM public.visitor_access_tokens
   WHERE token_hash = v_token_hash
     AND visit_id = v_record.id
     AND is_revoked = false
     AND expires_at > now();
   ```
3. Remove `OR token_hash = trim(p_token)` permanently. Stored hashes can never be used as bearer credentials.
4. In `supabaseDataService.ts`, pass `p_token: token.trim()` directly without pre-hashing.
5. In `visitor-checkout/index.ts` and `record-gps-location/index.ts`, pass `p_token: candidateToken.trim()` directly without pre-hashing.

---

## 6. Testing Evidence Separation

| Evidence Type | Scope & Context | Results |
| :--- | :--- | :--- |
| **Static REA Code Inspection** | Complete call-graph trace across `src/services/` and `supabase/` | V1, V2, and V3 discovered and mapped to exact line numbers. |
| **SQL Source Inspection** | Deep review of `20261110_init_schema.sql` PL/pgSQL procedures and grants | Verified `GRANT ... TO anon` permits direct RPC invocation with `p_staff_user_id`. |
| **Mock Simulation Tests** | `scratch/test_stage_s2_2_remediation.ts` (26 tests)<br>`scratch/test_stage_s2_supabase_adapter.ts` (31 tests)<br>`scratch/test_stage_s1_2_security_remediation.ts` (28 tests) | 85/85 tests passed. However, mock tests mocked `supabase.rpc()` and did not test PostgREST RPC direct calling with spoofed `p_staff_user_id`. |
| **Live Database Tests** | Tests executed against an active Supabase Cloud instance | **0 live tests executed** (in strict compliance with non-production constraints). |

---

## 7. Final Audit Verdict

```
================================================================================
FINAL VERDICT: BLOCKED FOR STAGE S3
================================================================================
Reason:
1. Critical authorization vulnerability: Anonymous users can spoof staff
   checkout and GPS updates by calling the SQL RPC directly with a guard's UUID.
2. Insecure token fallback: The SQL procedure accepts pre-hashed tokens directly,
   violating the single-digest invariant and allowing token hash replay.

Action Required:
Implement Stage S2.3.2 remediation to restrict p_staff_user_id to verified
service_role sessions, and standardize single-pass token hashing.
================================================================================
```

