# CAMPUSPASS — CHECKOUT TOKEN ARCHITECTURE: PHASE 1 ARCHITECTURAL SPECIFICATION
## Confirmed Blueprint for Shared Checkout QR & Private Visit-Bound Tokens

**Version:** 2.0 (Post Phase 1.1 Challenge Review & Requirement Confirmation)  
**Date:** 2026-11-11  
**Author:** Independent Senior Backend & Application Security Engineer  
**Inspection Framework:** Reverse Engineer Anything (REA) Toolchain & Source Code Audit  
**Status:** **CONFIRMED ARCHITECTURAL BLUEPRINT (READ-ONLY INVESTIGATION)**  
**Restrictions:** Read-Only Analysis Only. Zero source modifications, zero SQL migrations, zero deployments.

---

## 1. Executive Summary & Confirmed User Requirements

This document formalizes the confirmed architectural blueprint for the CampusPass visitor checkout subsystem.

### Confirmed Core Requirement:
> **The visitor uses the SAME mobile phone for registration, check-in, and checkout.**

### Confirmed End-to-End Workflow:
1. **Registration & Phone Verification:** Visitor registers details and verifies their phone number via SMS OTP.
2. **Actual Check-In Confirmation:** Admin/Security confirms the visitor's actual physical check-in at the gate checkpoint.
3. **Automatic Supabase Persistence:** System automatically saves/updates the visit details in Supabase (`status = 'INSIDE'`, `check_in_time = now()`).
4. **Post-Check-In Private Token Issuance:** System generates a unique, private, cryptographically random checkout token **only after successful check-in**. Only its SHA-256 digest is stored in PostgreSQL; the raw token is delivered to the visitor's phone.
5. **Common Static Checkout QR Scan:** When departing, the visitor scans **ONE common static Checkout QR** using the same phone.
6. **Secure Visit Resolution:** The checkout page securely identifies the visitor and retrieves their exact active visit using their private credential.
7. **Sanitized Visitor Card Display:** The visitor card displays visitor name, masked phone number (`+91 98765 •••••`), Visit ID, purpose, entry time, and active status.
8. **Dual Action Controls:**
   - **CANCEL:** Closes the checkout view without changing any database records (visitor remains `INSIDE`).
   - **EXIT:** Confirms checkout, records `check_out_time = now()`, transitions status to `CHECKED_OUT`, and atomically revokes the token (`is_revoked = true`).

---

## 2. Baseline Architecture & Verified Source Evidence

Direct static inspection of the CampusPass codebase established the following confirmed baseline facts:

| Source File & Reference | Verified Source Implementation | Architectural Finding |
|---|---|---|
| [`supabase/migrations/20261110_init_schema.sql#L164-L173`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L164-L173) | `CREATE TABLE public.visitor_access_tokens` (`token_hash TEXT UNIQUE`, `visit_id UUID REFERENCES visit_records(id)`, `is_revoked BOOLEAN`) | **CONFIRMED:** Schema binds each token to a single `visit_records` row and stores only a hash. B-Tree unique index on `token_hash` guarantees 1:1 token-to-visit resolution. |
| [`supabase/functions/register-visitor/index.ts#L81-L150`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-visitor/index.ts#L81-L150) | Generates 32-byte CSPRNG token and inserts hash into `visitor_access_tokens` during registration when `status = 'PENDING'`. | **DEFECT CONFIRMED:** Token is issued prematurely at registration, 24 hours before admin approval or turnstile check-in. |
| [`supabase/migrations/20261110_init_schema.sql#L531-L534`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L531-L534) | `check_in_visitor` stored procedure strictly enforces `IF NOT public.is_staff() THEN RAISE EXCEPTION 'PERMISSION DENIED'`. | **CONFIRMED:** Check-in requires staff credentials. System-driven check-in upon guard turnstile confirmation must trigger token minting. |
| [`supabase/migrations/20261110_init_schema.sql#L620-L750`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L620-L750) | `visitor_checkout(p_visit_id, p_token, ...)` executes `SELECT FOR UPDATE` on `visit_records`, verifies `token_hash = SHA256(p_token)`, updates `status = 'CHECKED_OUT'`, and sets `is_revoked = true`. | **CONFIRMED:** Stored procedure is concurrency-safe and atomic. However, it requires `p_visit_id` in addition to `p_token`. |
| [`src/pages/QrCheckoutPage.tsx#L70-L74`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/QrCheckoutPage.tsx#L70-L74) | If no `visitorId` is present in URL params, automatically selects `insideList[0].visitor.visitorId`. | **CRITICAL VULNERABILITY CONFIRMED (V-CHECKOUT-01):** Prototype UI auto-selects the first person on campus and allows tokenless checkout. Must be permanently removed. |
| [`src/pages/VisitorPortalPage.tsx#L400-L460`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/VisitorPortalPage.tsx#L400-L460) | Stage 12 Visitor Pass polls `StorageService` every 3s to detect guard approval/check-in. | **CONFIRMED:** UI already supports reactive polling for gate security actions. |

---

## 3. Confirmed End-to-End Architectural Flow

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor Mobile Phone
    participant Portal as CampusPass Web App
    actor Staff as Admin / Security Guard
    participant EdgeCheckIn as Supabase Backend (Check-In)
    participant EdgeToken as Edge Function (verify-visitor-token)
    participant EdgeOut as Edge Function (visitor-checkout)
    participant DB as PostgreSQL (Supabase Cloud)

    Note over V,Portal: 1. REGISTRATION & PHONE OTP VERIFICATION
    V->>Portal: Enters registration details (name, phone, host, purpose)
    Portal->>V: Verifies phone number via 6-digit SMS OTP
    Portal->>DB: Saves registration (status = 'PENDING') [NO TOKEN ISSUED]

    Note over Staff,DB: 2. PHYSICAL ARRIVAL & GUARD CONFIRMATION
    V->>Staff: Visitor arrives at gate turnstile & presents Pass QR
    Staff->>DB: Admin/Security inspects ID and confirms check-in

    Note over EdgeCheckIn,DB: 3 & 4. ATOMIC PERSISTENCE & CHECKOUT TOKEN ISSUANCE
    EdgeCheckIn->>DB: Updates visit_records: status = 'INSIDE', check_in_time = now()
    EdgeCheckIn->>EdgeCheckIn: Generates 32-byte CSPRNG token (rawToken)
    EdgeCheckIn->>EdgeCheckIn: Computes tokenHash = SHA-256(rawToken)
    EdgeCheckIn->>DB: Inserts visitor_access_tokens (token_hash, expires_at = now + 12h)
    EdgeCheckIn-->>Portal: Delivers rawToken to visitor's phone via response payload / HttpOnly cookie
    Portal->>Portal: Securely persists rawToken on visitor's phone

    Note over V,EdgeOut: 5, 6 & 7. SCAN SHARED CHECKOUT QR & DISPLAY VISITOR CARD
    V->>Portal: 5. Later scans ONE common static Checkout QR at exit gate
    Note right of V: Static QR contains ONLY https://campuspass.edu/checkout (Zero PII, Zero Tokens)
    Portal->>EdgeToken: 6. GET /verify-visitor-token (Bearer rawToken)
    EdgeToken->>DB: Hashes rawToken, verifies token_hash, checks is_revoked = false & status = 'INSIDE'
    DB-->>EdgeToken: Returns visitor name, masked phone, visitId, purpose, entryTime
    EdgeToken-->>Portal: 7. Renders Visitor Card: Name, +91 98765 •••••, Visit ID, Purpose, Entry Time, Status: INSIDE

    Note over V,DB: 8. DUAL-ACTION CONTROLS (CANCEL vs. EXIT)
    alt Visitor Taps CANCEL
        V->>Portal: Taps "CANCEL"
        Portal->>Portal: Closes checkout view & returns to active visit
        Note over DB: ZERO database mutations. Visitor remains INSIDE.
    else Visitor Taps EXIT
        V->>Portal: Taps "EXIT"
        Portal->>EdgeOut: POST /visitor-checkout (Bearer rawToken)
        EdgeOut->>DB: RPC visitor_checkout(p_token)
        DB->>DB: SELECT FOR UPDATE; check_out_time = now(), status = 'CHECKED_OUT'
        DB->>DB: UPDATE visitor_access_tokens SET is_revoked = true
        DB->>DB: INSERT audit_logs ('VISITOR_CHECK_OUT', actor_role = 'VISITOR')
        DB-->>EdgeOut: Success { check_out_time }
        EdgeOut-->>Portal: Confirmed
        Portal->>Portal: Clears checkout token credential from device storage
        Portal-->>V: Displays "Check-Out Successful!" with exit timestamp & duration
    end
```

---

## 4. Token Storage and Retrieval Decision

The selection of client storage on the visitor's mobile phone dictates whether the automatic checkout flow succeeds or fails when scanning a physical QR code.

### 4.1 Deployment Topology & Decision Matrix

| Deployment Model | Primary Storage Mechanism | Secondary / Fallback Mechanism | Security & Cross-Tab Evaluation |
|---|---|---|---|
| **Same-Origin Deployment** (e.g. Reverse Proxy / Gateway routing `https://campuspass.edu/api/*` to Supabase) | **`HttpOnly; Secure; SameSite=Strict` Cookie** (`__Host-cp_checkout_tok`) | Scoped `localStorage` backup | **GOLD STANDARD:** Browser automatically transmits cookie on scanning Checkout QR. Inaccessible to JavaScript (100% immune to XSS token theft). Automatically shared across tabs. |
| **Cross-Origin Deployment** (e.g. Frontend on `campuspass.edu`, Supabase API on `xyz.supabase.co`) | **Scoped `localStorage`** (`campuspass_active_token_v1`) | Phone OTP Recovery | Modern mobile Safari (ITP) blocks third-party cross-origin cookies. Persistent scoped `localStorage` is required. Shared across tabs of the same origin. |
| **`sessionStorage`** | ❌ **PROHIBITED** | N/A | **FAILS:** Mobile camera QR scanners launch a new tab. `sessionStorage` is strictly tab-isolated and will be `null` in the new tab. |

### 4.2 Confirmed Implementation Standard
1. **Primary Transport:** Deliver the raw token in the JSON body of the check-in confirmation response.
2. **Persistent Storage:** Store the raw token in persistent scoped `localStorage` under `campuspass_active_checkout_credential_v1`.
3. **Cookie Enhancement (Where same-origin gateway is present):** Set a response cookie:
   `Set-Cookie: cp_checkout_tok=<rawToken>; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=43200`
4. **Checkout Header Dispatch:** When `/checkout` loads, it extracts the token from local storage and dispatches it via HTTP header:
   `Authorization: Bearer <rawToken>`

---

## 5. Same-Phone Mobile Browser Edge Cases & Limitations

Using the same phone does **not** guarantee that browser storage will be intact. Mobile operating systems introduce unique behavioral constraints:

```
┌────────────────────────────────────────────────────────────────────────┐
│               MOBILE SCANNING BROWSER PARTITIONING                     │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Native Camera Scan (iOS / Android)                                  │
│    └─► Launches a NEW browser tab. sessionStorage is EMPTY.            │
│        Scoped localStorage or Cookies are MANDATORY.                   │
│                                                                        │
│ 2. In-App WebView Partitioning (WhatsApp, WeChat, Instagram)          │
│    └─► Visitor registers via link opened in WhatsApp webview.          │
│    └─► Later scans Checkout QR via native phone camera (Safari/Chrome).│
│    └─► Storage between In-App WebView and Safari is STRICTLY ISOLATED. │
│        Credential will be MISSING in Safari. Requires OTP Recovery.    │
│                                                                        │
│ 3. Private / Incognito Browsing                                        │
│    └─► Closing the tab or browser wipes all local storage and cookies. │
│        Requires OTP Recovery.                                          │
│                                                                        │
│ 4. OS Memory Eviction & Tab Discarding                                 │
│    └─► Mobile OS terminates background browser processes under memory  │
│        pressure. Persistent storage survives; in-memory state is lost. │
└────────────────────────────────────────────────────────────────────────┘
```

**Core Security Rule:**
> **Same-phone usage must NEVER be treated as cryptographic proof of authorization.** The client must present the valid, unrevoked private token or undergo OTP-based re-authentication.

---

## 6. Secure Recovery Workflow

When the private token is missing (due to incognito mode, in-app browser switching, cleared history, or token expiry), the application must recover the visit **without exposing any other visitor's data**.

### 6.1 Prohibited Insecure Recovery
```
❌ CRITICAL SECURITY VIOLATION:
Allowing a user to type a "Visitor ID" or "Full Name" to look up and check out a visit.
ATTACK: Any user could type another person's name or guess a sequential ID and check them out.
```

### 6.2 Confirmed Secure Recovery Architecture

```mermaid
flowchart TD
    Scan["Visitor scans shared Checkout QR (/checkout)"] --> CheckStorage{"Token present in device storage?"}
    
    CheckStorage -- YES --> CallVerify["Call verify-visitor-token (Bearer rawToken)"]
    CallVerify --> DisplayCard["Display Visitor Card (Name, Masked Phone, Visit ID, Entry Time)"]
    
    CheckStorage -- NO / EXPIRED --> ShowPrompt["Display: 'No active credential on this browser tab'"]
    ShowPrompt --> TapRecovery["Visitor taps: 'Recover Active Visit via Phone OTP'"]
    
    TapRecovery --> EnterPhone["Visitor enters registered 10-digit mobile number"]
    EnterPhone --> CallOtpAPI["POST /recover-checkout-token { phone }"]
    
    CallOtpAPI --> DBCheck{"Active visit in status 'INSIDE' for phone?"}
    DBCheck -- NO --> Deny["Return 404: 'No active on-campus visit found for this number'"]
    
    DBCheck -- YES --> SendSMS["Backend sends 6-digit SMS OTP to registered phone"]
    SendSMS --> EnterCode["Visitor enters received OTP"]
    
    EnterCode --> VerifyOTP["Backend verifies OTP code"]
    VerifyOTP -- VALID --> RotateToken["ATOMIC TOKEN ROTATION:
    1. Revoke any previous token for this visit
    2. Generate fresh 32-byte CSPRNG rawToken
    3. Insert SHA-256(rawToken) into visitor_access_tokens
    4. Deliver rawToken to current browser session"]
    
    RotateToken --> SaveLocal["Save fresh rawToken to device localStorage"]
    SaveLocal --> DisplayCard
    
    DisplayCard --> UserChoice{"Visitor Action"}
    UserChoice -- CANCEL --> NoChange["Close checkout view. Zero DB changes. Status remains INSIDE."]
    UserChoice -- EXIT --> ConfirmCheckout["POST /visitor-checkout (Bearer rawToken)"]
    ConfirmCheckout --> Closed["DB: status='CHECKED_OUT', check_out_time=now(), is_revoked=true. Pass closed."]
```

### 6.3 In-Person Guard Security Booth Override
If the visitor's phone battery is dead, damaged, or lost:
1. Visitor approaches Gate Security Booth.
2. Security Officer physically inspects government photo ID.
3. Officer queries [`src/pages/SecurityDashboardPage.tsx`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/src/pages/SecurityDashboardPage.tsx) under an authenticated `SECURITY` session.
4. Officer executes staff departure via `visitor_checkout(p_visit_id, p_staff_user_id)`.
5. Audit trail records `actor_role = 'GUARD'` with officer ID and physical verification notes.

---

## 7. Security Risks, Invariants & Mitigations

| Threat / Invariant | Risk Description | Architectural Mitigation |
|---|---|---|
| **Static QR Eavesdropping** | Physical QR code photographed by malicious actors or bystanders. | **Zero Credentials in QR:** The shared QR encodes strictly the static URL (`https://campuspass.edu/checkout`). Zero tokens, zero visitor IDs, and zero parameters. |
| **Parameter Hijacking (V-CHECKOUT-01)** | Prototype previously checked out the first person inside campus if URL was parameterless. | **Permanent Removal:** The checkout page **never** queries the global active visitor list. It only reads the private token from device storage. If missing, it prompts for phone OTP recovery. |
| **Token Replay Attack** | Malicious actor captures a used token and attempts to falsify checkout or location. | **Atomic Invalidation:** `visitor_checkout` sets `is_revoked = true` in the exact same transaction as the status update. Reused tokens are rejected with `401/403`. |
| **Database Compromise (Hash Replay)** | Stolen database export exposing token hashes to attackers. | **Single-Pass Hashing:** Database stores exclusively the SHA-256 digest (`token_hash`). The stored procedure hashes incoming tokens: `digest(trim(p_token), 'sha256')`. Passing a stolen hash causes a double-hash mismatch. |
| **Concurrent Checkout Race Conditions** | Rapid double-taps on "EXIT" creating duplicate checkout audit records. | **Row-Level Write Locking:** Stored procedure executes `SELECT FOR UPDATE` on `visit_records`. The second transaction unblocks, sees `status = 'CHECKED_OUT'`, and aborts immediately. |
| **PII Exposure on Screen** | Sensitive phone numbers displayed on the visitor card. | **Phone Masking:** `verify-visitor-token` masks the middle digits (`+91 98765 •••••`). Full phone numbers and government IDs are never returned to public tokens. |
| **Group Contingent Interference** | Group member checking out another member or cascading checkout to the entire delegation. | **Strict Lifecycle Decoupling:** Every group member receives a distinct 32-byte token bound strictly to their own `visit_records.id`. Checking out Member 1 leaves Member 2 `INSIDE`. |

---

## 8. Required Implementation Changes

### 8.1 Database Changes (`supabase/migrations/`)
1. **Partial Unique Index on Active Tokens:**
   ```sql
   CREATE UNIQUE INDEX IF NOT EXISTS uq_active_visit_checkout_token 
   ON public.visitor_access_tokens(visit_id) 
   WHERE is_revoked = false;
   ```
2. **Update `visitor_checkout` Stored Procedure:**
   Modify `p_visit_id TEXT DEFAULT NULL`. If `p_visit_id` is omitted, resolve `visit_id` directly from `token_hash`:
   ```sql
   IF p_visit_id IS NULL AND p_token IS NOT NULL THEN
       v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
       SELECT visit_id INTO v_token_visit_uuid 
       FROM public.visitor_access_tokens 
       WHERE token_hash = v_token_hash AND is_revoked = false AND expires_at > now();
       
       IF NOT FOUND THEN
           RAISE EXCEPTION 'PERMISSION DENIED: Invalid, expired, or revoked visitor checkout token.'
               USING ERRCODE = '42501';
       END IF;
       
       SELECT * INTO v_record FROM public.visit_records WHERE id = v_token_visit_uuid FOR UPDATE;
   END IF;
   ```
3. **Stored Procedure `visitor_checkin_issue_token`:**
   Triggered by guard check-in or gate turnstile scan: transitions `status` &rarr; `INSIDE`, sets `check_in_time`, and inserts SHA-256 token hash into `visitor_access_tokens`.

### 8.2 Edge Function Changes (`supabase/functions/`)
1. **Refactor `register-visitor` & `register-group`:**
   Remove premature token generation. Return `{ success: true, visitorId, visitId, status: 'PENDING' }`.
2. **Implement `issue-checkout-token`:**
   Called when check-in is confirmed: generates 32-byte CSPRNG token, computes SHA-256, calls database to transition to `INSIDE`, and returns raw token.
3. **Enhance `verify-visitor-token`:**
   Mask phone numbers in output payload (`+91 98765 •••••`).
4. **Update `visitor-checkout`:**
   Accept `Authorization: Bearer <rawToken>` without requiring `visitId` in request body.
5. **Implement `recover-checkout-token`:**
   Sends SMS OTP to registered phone, validates code, revokes old token hash, generates fresh raw token, inserts new hash, and returns fresh raw token.

### 8.3 Frontend UI Changes (`src/pages/`)
1. **Refactor [`src/pages/QrCheckoutPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/QrCheckoutPage.tsx):**
   - Completely delete lines 70–74 (auto-selecting `insideList[0]`).
   - Read token from `localStorage.getItem('campuspass_active_checkout_credential_v1')`.
   - Call `verify-visitor-token` to render the Visitor Card.
   - Implement **CANCEL** button (navigates away, zero API calls).
   - Implement **EXIT** button (calls `visitor-checkout`, clears local storage, shows departure card).
   - Implement **Lost Credential / OTP Recovery** drawer for missing tokens.

---

## 9. S2.3.1 Security Re-Verification (Audit of Current Code)

Direct inspection of [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/migrations/20261110_init_schema.sql) re-verified the two critical vulnerabilities investigated in Stage S2.3.1:

```sql
-- Lines 664-682 of init_schema.sql (visitor_checkout):
ELSIF p_staff_user_id IS NOT NULL THEN
    -- Strictly require caller to be authenticated as that user OR call must originate from trusted service_role
    IF (auth.uid() IS NULL OR auth.uid() <> p_staff_user_id) 
       AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
        RAISE EXCEPTION 'PERMISSION DENIED: Caller cannot impersonate staff credentials.'
            USING ERRCODE = '42501';
    END IF;

    -- Verify staff credentials from trusted profiles table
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
```

### Verified Verdict:
1. **Staff RPC Spoofing:** **REMEDIATED & INTACT.** Anonymous or non-staff callers cannot supply arbitrary `p_staff_user_id` without triggering an impersonation denial (`ERRCODE = 42501`).
2. **Token-Hash Replay Defense:** **REMEDIATED & INTACT.** Line 685 strictly executes `v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex')`. Passing a pre-hashed token results in a double-hash mismatch.

---

## 10. Pre-Implementation Test Matrix

The following test suites must be executed and confirmed passing before any production deployment:

### 10.1 Individual Visitor Automated Tests

| ID | Test Scenario | Verified Expected Outcome |
|---|---|---|
| **T-IND-01** | Visitor registers details and verifies OTP | Visit saved in `PENDING` status. **Zero tokens exist in `visitor_access_tokens`.** |
| **T-IND-02** | Guard confirms physical check-in | Status &rarr; `INSIDE`, `check_in_time` recorded. Raw token generated; SHA-256 stored in DB. |
| **T-IND-03** | Visitor scans shared Checkout QR (`/checkout`) with valid token | Visitor Card renders: Name, `+91 98765 •••••`, Visit ID, Purpose, Entry Time, Status: `INSIDE`. |
| **T-IND-04** | Visitor taps **CANCEL** button | Checkout closes. **Database visit record remains `INSIDE`; check_out_time is NULL; token remains unrevoked.** |
| **T-IND-05** | Visitor taps **EXIT** button | Status &rarr; `CHECKED_OUT`, `check_out_time` stamped, token `is_revoked = true`. Local token cleared. |
| **T-IND-06** | Visitor rescans Checkout QR after exit | Token rejected with *"Visitor access token has been revoked."* |
| **T-IND-07** | Visitor scans Checkout QR with no token in local storage | Screen displays *"No active checkout credential found."* Zero visitor data exposed. |
| **T-IND-08** | Visitor with cleared storage enters registered phone and correct OTP | Token rotated: old hash revoked, new token generated, fresh raw token returned. Active visit loaded. |
| **T-IND-09** | Attacker enters stranger's phone number without OTP access | OTP sent to victim. Attacker blocked; zero visit data disclosed. |
| **T-IND-10** | Concurrent checkout calls executed simultaneously | Row lock (`SELECT FOR UPDATE`) serializes execution: 1st succeeds, 2nd rejected with *"Already checked out"*. |

### 10.2 Group Contingent Automated Tests

| ID | Test Scenario | Verified Expected Outcome |
|---|---|---|
| **T-GRP-01** | Team leader registers 3-member contingent | Group & members created in `PENDING` status. Zero tokens issued. |
| **T-GRP-02** | Security confirms contingent check-in | 3 distinct visit records set to `INSIDE`. 3 independent tokens minted. |
| **T-GRP-03** | Member 1 scans Checkout QR and taps EXIT | Member 1 &rarr; `CHECKED_OUT`. Token 1 revoked. **Members 2 & 3 remain strictly `INSIDE`.** |
| **T-GRP-04** | Member 2 attempts to present Token 1 | Token 1 is revoked and bound to Member 1's visit. Rejection: `PERMISSION DENIED`. |

---

## 11. Phased Rollout Order & Rollback Plan

### 11.1 Phased Implementation Order
```
Phase 2.1: Database Migration
  ├── Deploy partial unique index uq_active_visit_checkout_token.
  ├── Deploy visitor_checkin_issue_token stored procedure.
  └── Update visitor_checkout to allow token-only lookup (p_visit_id DEFAULT NULL).

Phase 2.2: Edge Function Deployment
  ├── Deploy visitor-checkin & recover-checkout-token.
  ├── Update register-visitor & register-group (remove premature tokens).
  └── Update verify-visitor-token (phone masking) & visitor-checkout.

Phase 2.3: Frontend UI Refactoring
  ├── Remove V-CHECKOUT-01 auto-select fallback from QrCheckoutPage.tsx.
  ├── Wire scoped localStorage (and HttpOnly cookie handling where applicable).
  ├── Implement Visitor Card with CANCEL and EXIT actions.
  └── Implement Phone OTP Recovery drawer.

Phase 2.4: Verification
  └── Execute all 14 tests in Pre-Implementation Test Matrix.
```

### 11.2 Rollback Strategy
- **Database:** Changes to `visitor_checkout` are purely backward-compatible (adding default parameters). Reverting is a zero-downtime procedure.
- **Edge Functions:** Previous versions can be restored instantly via Supabase CLI.
- **Frontend:** Isolated to `/checkout` component. Reverting component restores previous view without impacting existing registration routes.

---

## 12. Separation of Verified Evidence, Assumptions & Blockers

1. **Verified Source Evidence:**
   - Database schema, row locks, token tables, and stored procedures audited directly from [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/supabase/migrations/20261110_init_schema.sql).
   - Edge Functions audited directly from `supabase/functions/`.
   - V-CHECKOUT-01 confirmed present in [`src/pages/QrCheckoutPage.tsx`](file:///c:/Users/ABITHA S/OneDrive/Desktop/GPS project as QR scan/src/pages/QrCheckoutPage.tsx).
2. **Assumptions Awaiting Production Deployment:**
   - Production SMS provider (e.g. Twilio or MSG91) will deliver the recovery OTP (mock OTP used in dev environment).
   - Domain deployment will determine whether Tier 1 (HttpOnly same-origin cookie) or Tier 2 (scoped `localStorage`) is the primary transport.
3. **Unresolved Issues / Prerequisites Before Code Implementation:**
   - Formal sign-off on the confirmed 8-step workflow.
   - Approval of database migration script adding `visitor_checkin_issue_token` and token-only `visitor_checkout`.

*End of Architecture Confirmation Document. Prepared under read-only restrictions.*
