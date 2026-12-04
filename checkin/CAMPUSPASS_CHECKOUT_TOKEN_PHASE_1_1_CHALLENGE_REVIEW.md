# CAMPUSPASS — CHECKOUT TOKEN ARCHITECTURE: PHASE 1.1 CHALLENGE REVIEW

**Date:** 2026-11-11  
**Author:** Independent Senior Application Security & Systems Engineer  
**Inspection Framework:** Reverse Engineer Anything (REA) Toolchain & Adversarial Security Review  
**Subject:** Challenge Review of `CAMPUSPASS_CHECKOUT_TOKEN_PHASE_1_ANALYSIS.md`  
**Status:** **CRITICAL CORRECTIONS REQUIRED BEFORE PHASE 2 IMPLEMENTATION**  
**Restrictions:** Read-Only Audit (Zero code modifications, zero SQL migrations, zero cloud deployments)

---

## 1. Executive Summary & Review Scope

This independent challenge review critically evaluates the checkout token architecture proposed in `CAMPUSPASS_CHECKOUT_TOKEN_PHASE_1_ANALYSIS.md`. 

While the Phase 1 proposal correctly identified the premature token generation flaw and the `V-CHECKOUT-01` parameter fallback vulnerability, **the proposed solution introduced severe practical, physical, and cross-platform flaws that would cause catastrophic operational failure on real-world smartphones.**

### Summary of Critical Findings
1. **The `sessionStorage` Flaw (P0 Blocker):** The Phase 1 proposal recommended storing the private checkout token in `sessionStorage`. In mobile operating systems (iOS and Android), scanning a physical QR code via native camera apps launches a **new browser tab or in-app webview**, where `sessionStorage` from prior tabs is completely absent. The visitor would be permanently locked out at checkout.
2. **Physical Check-In Bypass via Static QR Photography (P0 Security Risk):** The Phase 1 proposal suggested a static printed Check-in QR code (`/checkin?gate=gate-01`). An approved visitor could photograph this placard, send it to a friend off-campus, and check in remotely without being physically present.
3. **Absence of Token Recovery Protocol:** The Phase 1 proposal did not specify how a visitor with a cleared cache, dead battery, or lost device could safely check out without exposing another visitor's records.
4. **Verified Solid Invariants:** Token single-pass SHA-256 hashing, PostgreSQL row-level locks (`FOR UPDATE`), group member token decoupling, and S2.3.2 staff RPC identity spoofing defenses are verified intact and robust.

---

## 2. Investigation 1 — Browser Token Persistence & Mobile OS Realities

The Phase 1 proposal specifies: *"The visitor's browser stores the raw token in `sessionStorage`... When the visitor scans the static Checkout QR, `/checkout` reads the token from local storage."* This design exhibits severe cross-platform failure modes.

### 2.1 The Cross-Tab SessionStorage Isolation Trap
- **W3C HTML5 Storage Specification:** `sessionStorage` is strictly scoped to the *top-level browsing context (individual tab/window)*. It is **never shared** across tabs.
- **Real-World Mobile Camera Behavior:**
  - **Apple iPhone (iOS 15–18+ Camera / Code Scanner):** Scanning a QR code via the native camera app triggers a Safari banner that opens a **new Safari tab** (or a modal `SFSafariViewController`).
  - **Android (Google Chrome / Google Lens / Samsung Camera):** Scanning a QR code launches a **new Chrome tab** or Chrome Custom Tab intent.
- **The Failure Mode:**
  1. Visitor checks in at Gate 01 in Tab A. Token is written to Tab A's `sessionStorage`.
  2. Visitor walks campus for 2 hours.
  3. Visitor reaches Reception and scans the physical Checkout QR with their native phone camera.
  4. The phone camera opens Tab B.
  5. In Tab B, `sessionStorage.getItem('checkout_token')` is `null`!
  6. The checkout page fails with: *"No active checkout credential found."* The visitor cannot exit.

### 2.2 Storage Model Comparison Matrix

| Storage Mechanism | Cross-Tab Shared? | Persists After Tab Close? | Scope | Mobile Camera Scanner Compatibility | XSS Exposure Risk |
|---|---|---|---|---|---|
| **`sessionStorage`** *(Phase 1 Proposal)* | ❌ **No** | ❌ **No** | Single tab context | ❌ **Fails Completely** | High (in-memory DOM) |
| **`localStorage`** | ✅ **Yes** | ✅ **Yes** | Same Origin (`protocol://host:port`) | ✅ **Works across camera-opened tabs** | High (accessible to malicious scripts) |
| **`IndexedDB`** | ✅ **Yes** | ✅ **Yes** | Same Origin | ✅ **Works across camera-opened tabs** | High |
| **HttpOnly, Secure SameSite Cookie** | ✅ **Yes** | ✅ **Configurable** | Domain & Path | ✅ **Automatically sent by browser on scan** | 🛡️ **Zero JavaScript XSS Access** |

### 2.3 Browser In-App WebView Partitioning
- If a visitor opens the link via third-party in-app browsers (e.g. WhatsApp, WeChat, Instagram, or Slack webview):
  - In-app webviews run in a sandbox completely partitioned from the system default browser (Safari/Chrome).
  - Check-in opened inside WhatsApp webview writes cookies/localStorage to WhatsApp's sandbox. Scanning Checkout QR later with the native camera opens Safari, which shares zero storage with WhatsApp.
- **Architectural Requirement:** The application must enforce launching in the system default browser, or implement a secondary secure recovery channel (Phone OTP / SMS Magic Link).

---

## 3. Investigation 2 — Secure Token Recovery Architecture

The Phase 1 proposal omitted any mechanism to handle lost, cleared, or expired tokens.

### 3.1 Failure Scenarios Requiring Recovery
1. **Private/Incognito Browsing Mode:** Visitor registers/checks in within Incognito mode; closing the tab wipes all storage.
2. **Device Hardware Failure / Battery Death:** Visitor's smartphone shuts down; visitor borrows a companion's device or visits security.
3. **Accidental Cache Deletion:** Visitor clears browsing data while on campus.
4. **Token Expiry:** An academic conference attendee or contractor remains on campus past the 12-hour validity window.

### 3.2 Insecure vs. Secure Recovery Patterns

```
❌ INSECURE RECOVERY (DO NOT PERMIT):
Visitor enters "Visitor ID" or "Full Name" on /checkout -> System checks them out.
CRITICAL FLAW: Allows anyone to view or check out any visitor whose name or ID they know!
```

```
🛡️ SECURE VISITOR SELF-RECOVERY (Phone OTP Re-Authentication):
1. Visitor navigates to /checkout and selects "Lost / Missing Credential?".
2. Visitor enters their registered 10-digit mobile number.
3. Backend checks if an active visit exists in status 'INSIDE' for that phone number.
4. Backend dispatches an SMS OTP to that registered phone.
5. Visitor enters the OTP.
6. Backend atomically ROTATES the checkout token:
   - Revokes existing token_hash in visitor_access_tokens.
   - Generates fresh 32-byte CSPRNG token.
   - Stores new token_hash.
   - Delivers fresh raw token to the visitor's current browser session.
7. Visitor confirms departure.
```

```
🛡️ SECURE STAFF IN-PERSON RECOVERY (Gate Guard Manual Departure):
1. Visitor approaches Gate Security Booth without a working device.
2. Officer inspects visitor's physical government ID and visual appearance.
3. Officer locates visitor on the authenticated Security Dashboard (src/pages/SecurityDashboardPage.tsx).
4. Officer executes manual departure via visitor_checkout(p_visit_id, p_staff_user_id).
5. Audit log records 'actor_role = GUARD' with officer notes.
```

---

## 4. Investigation 3 — Physical Check-In Security & Gate Barrier Integrity

The Phase 1 proposal stated: *"Visitor scans the Check-in QR using their own phone &rarr; Backend validates approved registration &rarr; Backend creates active Visit ID and generates private checkout token."*

### 4.1 The Static QR Photo Replay Attack (Remote Check-In)

```
ATTACK SCENARIO:
1. Visitor A registers for campus visit and receives Admin approval.
2. Visitor A does not travel to campus.
3. Accomplice B is already on campus, takes a photograph of the static Check-in QR placard.
4. Accomplice B messages the image to Visitor A at home.
5. Visitor A scans the image on their computer screen using their phone.
6. Backend marks Visitor A as 'INSIDE' campus and issues a checkout token.
RESULT: Ghost presence in institutional security logs; campus perimeter integrity compromised.
```

### 4.2 Is Admin Approval Alone Sufficient?
**NO.** Admin approval grants *authorization* to visit, but does not verify *physical presence*. Physical check-in must prove that the approved visitor is physically present at the barrier at that specific time.

### 4.3 Three Mitigations for Physical Presence Verification

1. **Option A: Dynamic Kiosk QR (Recommended for High Security):**
   - The entrance gate kiosk displays a dynamic QR code that rotates every 15–30 seconds.
   - Encodes: `gateId`, `timestamp`, and HMAC:
     $$\text{Signature} = \text{HMAC-SHA256}(\text{gateId} \parallel \text{timestamp} \parallel \text{nonce}, K_{\text{gate}})$$
   - When scanned, the backend verifies that the timestamp is within a 30-second window. A photograph taken previously is rejected as expired.
2. **Option B: Geofence Verification at Check-In:**
   - When the visitor scans the Check-in QR, the mobile browser must capture a GPS coordinate reading via `LocationService.requestCurrentPosition()`.
   - The check-in request payload must include `{ latitude, longitude, accuracy }`.
   - Backend evaluates:
     $$\text{distance}(\text{coords}, \text{campus\_center}) + \text{accuracy} \le R_{\text{campus}}$$
   - Requests from outside the physical perimeter are rejected.
3. **Option C: Guard Turnstile Scan (Physical Barrier Gate):**
   - Visitor presents their digital Visitor Pass QR code to an optical scanner mounted on the turnstile.
   - The turnstile hardware calls `check_in_visitor`. Physical turnstile arms unlock.

---

## 5. Investigation 4 — Checkout Security, Concurrency, and Atomicity

Inspection of [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql) and Edge Functions confirms the following cryptographic and transactional properties:

### 5.1 Token-to-Visit Uniqueness
- In `public.visitor_access_tokens`:
  ```sql
  token_hash TEXT NOT NULL UNIQUE,
  visit_id UUID NOT NULL REFERENCES public.visit_records(id) ON DELETE CASCADE
  ```
- Because `token_hash` has a `UNIQUE` B-Tree index ([`init_schema.sql#L237`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L237)), hashing a raw token can return at most **one** database row, linking to exactly **one** visit.

### 5.2 Browser Cannot Override Token Ownership
- In stored procedure `visitor_checkout` ([`init_schema.sql#L688-L693`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L688-L693)):
  ```sql
  SELECT * INTO v_token_record
  FROM public.visitor_access_tokens
  WHERE token_hash = v_token_hash
    AND visit_id = v_record.id
    AND is_revoked = false
    AND expires_at > now();
  ```
- Line 691 strictly enforces `AND visit_id = v_record.id`. Even if an attacker supplies a forged `visit_id` in the request body, the database rejects the call unless the token hash cryptographically belongs to that exact record.

### 5.3 Absence of Pre-Hashed Token Fallback
- Static inspection confirms that the insecure fallback (`OR token_hash = trim(p_token)`) was **completely eliminated** in S2.3.2.
- Line 685 strictly hashes the inbound plaintext token:
  ```sql
  v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');
  ```
- Passing a pre-hashed SHA-256 digest results in a double-hash mismatch:
  $$\text{SHA-256}(\text{SHA-256}(\text{token})) \neq \text{SHA-256}(\text{token})$$

### 5.4 Concurrency & Atomicity Under Load
- Line 640 executes:
  ```sql
  SELECT * INTO v_record FROM public.visit_records WHERE visit_id = p_visit_id FOR UPDATE;
  ```
- This acquires a row-level write lock on the target visit record.
- In rapid concurrent checkout requests (e.g. double-tapping "Confirm Exit" or distributed network replay):
  - Request 1 acquires the lock, changes status to `CHECKED_OUT`, sets `is_revoked = true`, and commits.
  - Request 2 unblocks, observes `v_record.status = 'CHECKED_OUT'` (Line 650), and immediately aborts with:
    `"Visitor has already checked out of campus."`

---

## 6. Investigation 5 — Group Visitors & Contingent Decoupling

The group delegation model in [`init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql) and [`register-group/index.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-group/index.ts) was audited for delegation leakages.

### 6.1 Individual Credential Isolation
- In [`register-group/index.ts#L124-L193`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/functions/register-group/index.ts#L124-L193), a distinct 32-byte CSPRNG token is minted for each individual member:
  $$\text{Token}_{\text{Member } i} \gets \text{CSPRNG}(32)$$
- Each token is bound exclusively to that member's `visit_records.id`.

### 6.2 Group Checkout Independence
- When Member 1 checks out at 11:00 AM, `visitor_checkout` locks and revokes only Member 1's visit and token.
- Members 2 and 3 remain in status `INSIDE` with active tokens.
- **Audited Rule:** Group checkout **never** cascades to all members. Each human must independently confirm departure.

---

## 7. Investigation 6 — Recheck of Previous Security Findings (S2.3.1)

Direct static inspection was conducted on [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql) to re-verify whether the staff RPC spoofing vulnerability has re-emerged:

```sql
-- Lines 664-670 of init_schema.sql:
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

### Verification Verdict: **SECURE & VERIFIED**
1. Unauthenticated or anonymous callers passing arbitrary `p_staff_user_id` trigger the impersonation guard (`ERRCODE = 42501`).
2. Authenticated `VISITOR` users passing their own UUID or another user's UUID trigger the role check (`role IN ('SECURITY', 'ADMIN')` fails, throwing permission denied).
3. Only verified `SECURITY` or `ADMIN` profiles, or server-side Edge Functions operating with `service_role`, can execute staff overrides.

---

## 8. Defect & Remediation Register

| Issue ID | Severity | Root Cause | Failure Mode | Mandatory Phase 2 Remediation |
|---|---|---|---|---|
| **ISSUE-01** | **CRITICAL (P0)** | `sessionStorage` specification in Phase 1 proposal | Camera QR scanner launches a new browser tab/webview; `sessionStorage` is empty; visitor is locked out at checkout. | Replace `sessionStorage` with scoped `localStorage` (`campuspass_checkout_cred_v1`) or HttpOnly SameSite cookie. |
| **ISSUE-02** | **CRITICAL (P0)** | Static Check-in QR placard | Photograph of QR code can be replayed remotely to check in off-campus visitors. | Implement Dynamic Rotating Kiosk QR (HMAC-timestamped) or require GPS boundary verification upon check-in. |
| **ISSUE-03** | **HIGH (P1)** | No token recovery protocol | Clearing browser storage or device battery death leaves visitor stranded. | Implement Phone OTP Re-authentication for self-recovery + Guard Console manual departure. |
| **ISSUE-04** | **HIGH (P1)** | `visitor_checkout` requires `p_visit_id` | Static shared Checkout QR cannot provide `p_visit_id` in URL. | Update `visitor_checkout` stored procedure to resolve `visit_id` directly from `token_hash` when `p_visit_id` is omitted. |
| **ISSUE-05** | **MEDIUM (P2)** | In-App browser storage partition | Scanning via WhatsApp/Instagram isolates storage from Safari/Chrome. | Add visual prompt advising visitor to open in system default browser. |

---

## 9. Conclusion & Implementation Blockers

The Phase 1 architecture is conceptually sound regarding one-way token hashing and transactional atomicity. However, **implementation cannot proceed until the following two blockers are resolved in the design:**

1. **Storage Mechanism Correction:** Transition from `sessionStorage` to persistent scoped `localStorage` with phone OTP recovery.
2. **Physical Check-In Hardening:** Protect check-in against static photo replays using dynamic rotating QR codes or client GPS geofence validation.

*End of Phase 1.1 Challenge Review Report. Ready for review and instruction.*

