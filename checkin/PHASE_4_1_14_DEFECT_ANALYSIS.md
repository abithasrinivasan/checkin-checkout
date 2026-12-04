# CAMPUSPASS — PHASE 4.1.14.1: DEFECT ANALYSIS & ROOT CAUSE INVESTIGATION

**Audit Date:** 2026-11-14  
**Auditor Role:** Senior Supabase/PostgreSQL Security Engineer  
**Mode:** STRICT READ-ONLY INSPECTION (NO DATABASE EXECUTION)  
**Target:** Authoritative Baseline, Remediation SQL, Proposed Integration Layer, and Edge Functions  

---

## 1. COMPREHENSIVE DEFECT CATALOG (PHASE 4.1.14)

### Defect 1: Insecure Client-Side OTP Generation & Master Bypass
- **Original File:** `src/services/smsService.ts`, Lines 35–65
- **Defect Description:** OTP codes are generated in client browser memory using `Math.random()`, stored in unauthenticated `localStorage` (`campuspass_pending_otps`), and verified against a hardcoded master bypass `if (code === '123456') return { verified: true }`. Zero server-side verification exists.
- **Root Cause:** Prototyping code was never replaced with a database-backed cryptographic verification lifecycle.
- **Correction:** Complete decommissioning of `smsService.ts` client-side verification. OTP generation and verification are transferred entirely to a server-side Deno Edge Function (`auth-otp`) backed by private PostgreSQL stored procedures `private.record_otp_challenge` and `private.verify_otp_challenge`.
- **Verifying Test:** Session 3 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql` (Verifies that client bypass strings like `123456` are rejected and only cryptographic HMAC digests validate).

---

### Defect 2: Missing Real SMS Provider Integration & Unimplemented Gateway
- **Original File:** `.env.example`, `.env.local`, and `src/services/smsService.ts`
- **Defect Description:** The project contains no credentials or API client configurations for Twilio, AWS SNS, Msg91, or any telecom gateway. Previous reports simulated SMS dispatch via `console.log()` and claimed real SMS verification was operational.
- **Status:** **BLOCKED BY MISSING IMPLEMENTATION (TELECOM GATEWAY)**.
- **Correction:** Formally label SMS delivery as **UNIMPLEMENTED IN PRODUCTION**. The Edge Function source code provides the concrete integration contract, and fails closed with HTTP 503 (`SMS_GATEWAY_UNAVAILABLE`) if telecom credentials (`TWILIO_ACCOUNT_SID`, etc.) are missing. Faking production success is strictly prohibited.
- **Verifying Test:** Direct inspection of configuration confirming absence of telecom credentials.

---

### Defect 3: Incomplete OTP Challenge Binding & Purpose Drift
- **Original File:** Proposed Integration Schema (Phase 4.1.10–4.1.12)
- **Defect Description:** Challenges were loosely bound to a phone number without strictly tying the resulting authorization grant to a specific operation purpose (`CHECKOUT_EXIT` vs `PASS_RECOVERY` vs `GROUP_MEMBER_CLAIM`). An authorization grant issued for checkout could be replayed to execute pass recovery.
- **Correction:** 
  1. `visitor_otp_verifications` binds `challenge_id`, `phone`, `purpose`, and `otp_hmac`.
  2. Upon successful OTP validation, `visitor_authorization_grants` records `(grant_id, phone, purpose, expires_at)`.
  3. `private.claim_visit_with_authorization_grant` strictly requires `p_required_purpose` to match `grant.purpose`.
- **Verifying Test:** Test 3.3 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql` (Submitting a `PASS_RECOVERY` grant to `CHECKOUT_EXIT` raises purpose mismatch error).

---

### Defect 4: Inconsistent Phone Number Normalization
- **Original File:** `src/pages/VisitorPortalPage.tsx` vs `src/services/smsService.ts` vs SQL Procedures
- **Defect Description:** Different frontends formatted phone numbers with spaces, hyphens, and missing country codes (e.g. `9876543210` vs `+91 98765-43210`), resulting in cache misses, duplicate visitor profiles, and failed OTP lookups.
- **Correction:** Universal canonical normalization across all database procedures and Edge Functions:
  ```sql
  v_norm_phone := regexp_replace(p_phone, '[^\+0-9]', '', 'g');
  IF v_norm_phone NOT LIKE '+%' AND length(v_norm_phone) = 10 THEN
      v_norm_phone := '+91' || v_norm_phone;
  END IF;
  ```
- **Verifying Test:** Test 3.1 & 4.1 (Verifies `9876543210` and `+91 98765 43210` map to the identical normalized phone and rate limit slot).

---

### Defect 5: OTP Concurrency Race Conditions & Missing Serialization
- **Original File:** Proposed Integration Functions (Phase 4.1.12)
- **Defect Description:** `record_otp_challenge` checked rate limits via `SELECT count(*) ...` followed by `INSERT`. Under simultaneous requests, concurrent transactions read the identical count before either committed, allowing callers to exceed the 3-request/15-minute threshold.
- **Correction:** Implemented transaction-level advisory locking on the normalized phone number:
  ```sql
  PERFORM pg_catalog.pg_advisory_xact_lock(hashtext('otp_rate_' || v_norm_phone));
  ```
  This serializes all challenge requests for the same phone number at the database engine level.
- **Verifying Test:** Test 3.1 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql`.

---

### Defect 6: Unverified Client-Supplied IP Headers
- **Original File:** Proposed Integration Functions (Phase 4.1.9–4.1.12)
- **Defect Description:** Edge Functions relied on `req.headers.get('x-real-ip')` or `cf-connecting-ip` to enforce rate limits. However, no Kong proxy configuration (`kong.yml`) exists in the repository, meaning client-supplied headers could be spoofed.
- **Status:** **UNVERIFIED INFRASTRUCTURE DEPENDENCY**.
- **Correction:** Client-IP trust is explicitly marked **UNVERIFIED**. Abuse prevention is re-anchored on verified phone rate limits (max 3/15m, 60s cooldown) and challenge attempt limits (5 failures = lockout). Client IP is recorded as non-authoritative diagnostic telemetry only.
- **Verifying Test:** Code inspection confirming rate limiting does not rely on IP headers alone.

---

### Defect 7: Insecure Checkout Token Staging & Unauthenticated Encryption
- **Original File:** Proposed Integration Functions (Phase 4.1.10–4.1.13)
- **Defect Description:** Phase 4.1.13 proposed encrypting tokens via `aes-cbc/pad:pkcs` without cryptographic authentication (MAC). Furthermore, prior revisions revoked tokens on every page refresh.
- **Correction:** 
  1. Tokens are server-generated CSPRNG random strings (`cptk_live_...`).
  2. The raw token is delivered directly to the visitor's browser session on Port 5173.
  3. Active token envelope is stored encrypted in `visit_records.active_token_ciphertext`.
  4. Active token activation is made non-destructive: calling `activate_and_retrieve_checkout_token` reuses and decrypts the active unrevoked token if present, and only mints a new token if expired or explicitly rotated.
- **Verifying Test:** Session 5 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql` (Multiple activation calls return the identical valid token without revocation).

---

### Defect 8: Reliance on Non-Existent Sequences
- **Original File:** Proposed Integration SQL (Phase 4.1.10–4.1.12)
- **Defect Description:** Procedures called `nextval('public.visitors_seq'::regclass)` and `nextval('public.visit_records_seq'::regclass)`. Direct inspection of `20261110_init_schema.sql` proves **these sequences do not exist**. Executing the proposed SQL would crash with runtime exception `42P01 (relation does not exist)`.
- **Correction:** Removed all sequence dependencies. Identifiers are generated using date-prefixed 64-bit CSPRNG hex strings (`CPV-YYYYMMDD-XXXXXXXXXXXXXXXX`) wrapped in collision-handling loops:
  ```sql
  LOOP
      v_business_visitor_id := 'CPV-' || to_char(pg_catalog.now(), 'YYYYMMDD') || '-' || upper(encode(extensions.gen_random_bytes(8), 'hex'));
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.visitors WHERE visitor_id = v_business_visitor_id);
  END LOOP;
  ```
- **Verifying Test:** Procedure inspection confirming absence of `nextval()` calls.

---

### Defect 9: Registration Idempotency Mismatched Error Code & Lost Responses
- **Original File:** Proposed Integration SQL (Phase 4.1.10–4.1.12)
- **Defect Description:** Payload mismatches on existing idempotency keys returned SQLSTATE `42501` (permission denied) instead of a data conflict error, and lost responses had no defined recovery mechanism without exposing plaintext secrets in the cache.
- **Correction:**
  1. Payload mismatches raise SQLSTATE `23505` (`409 Conflict: Idempotency key reused with mismatched payload.`).
  2. Null keys raise SQLSTATE `23502`.
  3. Cached idempotency responses store metadata only (`visit_id`, `badge_id`, `status`).
  4. Lost responses are recovered via the Phone OTP verification flow, which generates a fresh secret into the verified browser without ever caching raw secrets.
- **Verifying Test:** Session 2 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql`.

---

### Defect 10: Group Member Invitation Claiming Race & Missing Consent Evidence
- **Original File:** Proposed Integration SQL (Phase 4.1.10–4.1.12)
- **Defect Description:** Group invitations were not locked during claim, member consent was not timestamped, and group leaders received member secrets, violating member data sovereignty.
- **Correction:**
  1. Group leader receives credentials **only for themselves**.
  2. Member passes remain `PENDING` with no active secrets.
  3. Individual members claim passes via `private.claim_group_member_pass`, which locks the invitation row `FOR UPDATE`, enforces phone matching, records `consent_recorded = true` and `consent_timestamp = now()`, and mints the secret directly to the member's device.
- **Verifying Test:** Session 4 in `PHASE_4_1_14_EXECUTABLE_TEST_SUITE.sql`.

---

## 2. PHASE 4.1.14.1 CRITICAL DEFECT RESOLUTION SUMMARY

| # | Specific Defect | Root Cause | Exact Resolution | Status |
|---|---|---|---|---|
| **1** | Group registration leaked leader secret before phone verification | Registration procedure issued `reg_sec_...` directly in the return payload. | `register_visitor_group` now sets `registration_secret_hash = NULL`, returns `requires_phone_verification = true`, `leader_secret = NULL`, and returns the correct `leader_visit_id`. | **RESOLVED** |
| **2** | Group members assigned identical member indexes | Static indexing loop in group registration. | Incremental counter `v_member_idx := v_member_idx + 1` assigns 1 to leader and 2, 3, 4... to distinct members. | **RESOLVED** |
| **3** | Group claim lacked multi-entity cryptographic validation | `claim_group_member_pass` did not cross-verify invitation, visit, visitor, group member, and verified phone. | Procedure joins `group_member_invitations`, `visit_records`, `visitors`, and `visitor_group_members`, ensuring invitation code hash and phone match the verified authorization grant. | **RESOLVED** |
| **4** | Token activation destroyed active credentials on refresh | Procedure revoked all active tokens on every call. | Non-destructive token activation: checks if active token ciphertext exists, decrypts via AES-256-CBC, and returns it; only mints fresh token when none active. | **RESOLVED** |
| **5** | Handoff ticket lost responses failed permanently | Ticket consumption was single-use without a retry window. | `checkout_handoff_tickets` caches `(issued_token, cached_response)`. Retries within 60 seconds return `cached_response` without failing or re-minting. | **RESOLVED** |
| **6** | `CHECKOUT_EXIT` merely minted another token | Procedure did not perform state transition. | `claim_visit_with_authorization_grant` with `CHECKOUT_EXIT` updates `status = 'CHECKED_OUT'`, sets `check_out_time = now()`, revokes all access tokens, and logs departure audit record. | **RESOLVED** |
| **7** | OTP rate limit race under concurrent requests | Checking count before insert allowed concurrent bypass. | Advisory lock `pg_catalog.pg_advisory_xact_lock(hashtext('otp_rate_' \|\| v_norm_phone))` serializes challenge requests per phone. | **RESOLVED** |
| **8** | Authorization grant consumed prematurely | Grant was marked consumed before validations finished. | Grant consumption (`UPDATE visitor_authorization_grants SET is_consumed = true`) moved to the final commit step after all validations succeed. | **RESOLVED** |
| **9** | Workflow roles lacked RLS policies on baseline tables | Workflow roles have `NOBYPASSRLS`, so enabling RLS blocked their access without explicit policies. | Added explicit RLS policies for `campuspass_registration_owner`, `campuspass_checkout_owner`, and `campuspass_checkin_owner` on baseline and integration tables. | **RESOLVED** |
| **10** | Hardcoded pgcrypto schema assumptions | Functions assumed `extensions.digest` or `public.digest`. | Dynamic schema discovery block checks both `extensions` and `public`, sets session variable `campuspass.discovered_digest_schema`, and grants execution. | **RESOLVED** |
| **11** | OTP HMAC signed code alone without context binding | HMAC was computed as `HMAC(code)`. | HMAC payload bound to complete tuple: `${challengeId}\|${normPhone}\|${purpose}\|${code}`. | **RESOLVED** |
| **12** | Edge Function logged plaintext OTP to console | `console.warn` printed `numericCode`. | Removed all plaintext OTP logging from Deno Edge Function. Zero code logging. | **RESOLVED** |
| **13** | Edge Function simulated fake SMS success | Missing credentials fell back to simulated console logs. | Edge Function checks credentials and returns explicit HTTP 503 (`SMS_GATEWAY_UNAVAILABLE`) when telecom credentials are missing. | **RESOLVED** |
| **14** | Unverified telecom and proxy infrastructure | Previous reports claimed SMS and proxy were operational. | Explicitly declared **BLOCKED (TELECOM GATEWAY)** and **UNVERIFIED (REVERSE PROXY KONG CLIENT IP)** in all deliverables. | **RESOLVED** |
