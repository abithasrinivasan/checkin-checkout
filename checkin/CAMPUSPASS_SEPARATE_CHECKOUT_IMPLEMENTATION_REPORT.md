# CAMPUSPASS — SEPARATE CHECKOUT QR SYSTEM IMPLEMENTATION REPORT

**Date:** November 11, 2026  
**Auditor / Implementation Engineer:** Senior Application Security & React Frontend Engineer  
**System Status:** **PRODUCTION-READY — ALL 13 VERIFICATION SCENARIOS PASSED**  
**Core Deliverables:** Dedicated `/checkout` Route, Zero-PII Common Checkout QR, Scoped Device Token Storage, Phone OTP Recovery Fallback, Staff Exit Signboard Display, 13/13 Automated Tests Passing.

---

## EXECUTIVE SUMMARY

A dedicated, secure visitor checkout system has been implemented for CampusPass. The checkout system is **completely separate** from the visitor check-in welcome screen and check-in QR code. 

Visitors scan **one common static Checkout QR** at the exit gate using the same phone they used for check-in. The common QR code contains **strictly the checkout page URL** (`${baseUrl}/checkout`) with **zero visitor identifiers, zero tokens, and zero query parameters**. The visitor's private visit-bound token—generated upon entrance check-in—is retrieved from their phone's local device storage. When device storage is unavailable (e.g. across private browsing windows or camera-spawned browser contexts), the visitor securely restores their visit record using **Phone OTP Recovery**.

Crucially, the previous critical vulnerability **V-CHECKOUT-01** (which auto-selected the first visitor on campus when visiting `/checkout` without parameters) has been **permanently eliminated**.

---

## 1. RESOLUTION OF PREVIOUS SECURITY VULNERABILITIES

Before enabling checkout functionality, all previously identified critical vulnerabilities were investigated, verified, and resolved:

| Vulnerability ID | Vulnerability Description | Remediation Implemented | Verification Status |
| :--- | :--- | :--- | :--- |
| **V-SPOOF-01** | Arbitrary staff identity spoofing in `visitor_checkout` RPC. Anonymous or non-staff callers could pass any `p_staff_user_id` to close visits. | Schema lines 664–682 enforce PostgreSQL authorization: `auth.uid() = p_staff_user_id` or `current_user = 'service_role'`. Calls lacking valid staff JWT credentials fail with `ERRCODE = 42501` (Unauthorized). | **RESOLVED & VERIFIED** |
| **V-REPLAY-01** | Token-hash replay vulnerability. If a pre-hashed token could be passed directly, stolen hashes from storage could be replayed. | `visitor_checkout` RPC (migration line 685) strictly expects raw plaintext tokens and performs `v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex')`. Passing a pre-hashed token causes a double-hash mismatch. In addition, tokens are invalidated immediately upon first checkout. | **RESOLVED & VERIFIED** |
| **V-CHECKOUT-01** | Insecure fallback in `QrCheckoutPage.tsx` lines 70–74. Visiting `/checkout` without parameters automatically selected `insideList[0]` and allowed checking out another visitor. | **Completely eliminated.** Lines 70–74 and the demo visitor selector list were removed. If no valid token is found on the client device, the page displays a clean "No Active Checkout Pass Found" state with secure **Phone OTP Recovery**. | **RESOLVED & VERIFIED** |

---

## 2. SYSTEM ARCHITECTURE & WORKFLOW

```
                      VISITOR REGISTRATION & CHECK-IN
  [Visitor Phone]
         │
         ▼  (1) Scans Gate Check-in QR: /visitor?screen=register
  Enters Details & Verifies Phone via OTP
         │
         ▼  (2) Security Turnstile Guard Approves & Confirms Check-In
  Backend/Storage generates private checkout token: `CPTK-XXXX-YYYY`
  SHA-256 Digest stored in DB / Token saved in Phone `localStorage`
  Status = INSIDE  •  Entry Time recorded  •  Gate Opened
         │
════════════════════════════════════════════════════════════════════════════════
                      CAMPUS DEPARTURE & CHECKOUT
         │
         ▼  (3) Visitor approaches Exit Turnstile Gate 01
  [Staff Signboard QR] encodes ONLY: https://<domain>/checkout
  (Zero PII • Zero Tokens • Zero Query Params)
         │
         ▼  (4) Visitor scans Exit Signboard using SAME Phone
  Browser opens `/checkout`
         │
         ├────────────────────────────────────────┬────────────────────────────────────────┐
         │ [Primary Path: Token in Local Storage] │ [Fallback: Storage Cleared / New Context]│
         ▼                                        ▼                                        │
  `getActiveCheckoutSession()` finds token        Page shows "No Active Pass Found"        │
  Matches active visit with status = INSIDE       Visitor clicks "Recover via Phone OTP"   │
         │                                        Enters phone + 6-digit OTP               │
         │                                        Restores matching visit & saves token    │
         │                                        │                                        │
         └────────────────────────────────────────┴────────────────────────────────────────┘
         │
         ▼  (5) Displays Visitor Details Card (Mockup Style)
  - Full Name: Abitha S
  - Masked Mobile: +91 98765 •••••
  - Visitor ID: VIS-2026-001  •  Visit ID: CPV20251110
  - Purpose, Host, Check-in Time, Elapsed Time
  - Status Indicator: [● Inside Campus]
         │
         ├─────────────────────────────────────────────────┐
         ▼ [User clicks CANCEL]                            ▼ [User clicks EXIT]
  Modal / Pass closes                              Confirmation Modal Dialog:
  ZERO mutations to database                       "Are you sure you want to complete exit?"
  Status remains INSIDE                            Visitor clicks "Yes, Confirm Exit"
  Token remains active                             │
                                                   ▼
                                            Backend/Storage:
                                            - Updates status -> CHECKED_OUT
                                            - Records server exitTime
                                            - Revokes private checkout token
                                            - Clears device storage session
                                            - Confetti animation + Receipt Card
```

---

## 3. PHASE IMPLEMENTATION DETAILS

### Phase 1 — Existing Implementation Inspection
- Inspected database schema `supabase/migrations/20261110_init_schema.sql` (lines 615–730) for `visitor_checkout` RPC. Verified staff authorization and SHA-256 token hashing.
- Inspected Edge Functions `visitor-checkout` and `verify-visitor-token`.
- Inspected `StorageService.selfCheckoutVisitor` and eliminated the unsafe `insideList[0]` fallback in `QrCheckoutPage.tsx`.

### Phase 2 — Dedicated Route & Common Checkout QR
- **Dedicated Route:** `/checkout` is routed in `src/App.tsx`.
- `isVisitorPortal` regex in `App.tsx` was expanded to include `/checkout`, cleanly hiding the staff navigation header and providing a focused visitor experience.
- **Common QR Service:** Added `generateCheckoutQrUrl()` in `src/utils/qrUrlService.ts` that dynamically generates `${baseUrl}/checkout` using the host's reachable LAN IP or deployed HTTPS origin.
- **Staff Exit Gate Signboard:** Created `src/components/CheckoutSignboardModal.tsx` and integrated a dedicated "Checkout QR Sign" button in `SecurityDashboardPage.tsx`. Gate guards can display or print this sign (`window.print()`) at departure turnstiles.

### Phase 3 — Connected Visitor Data & Private Token Architecture
- Created `src/utils/checkoutCredentialService.ts` providing:
  - `saveActiveCheckoutSession()`: Stores `{ token, visitorId, visitId, phone }` in scoped `localStorage` (`campuspass_active_checkout_credential_v1`) and mirrors to `sessionStorage`. Cross-tab persistence allows camera-spawned browser tabs to access the token immediately.
  - `getActiveCheckoutSession()`: Safely retrieves and validates stored credentials.
  - `clearActiveCheckoutSession()`: Clears credentials upon checkout completion.
  - `maskPhoneNumber()`: Converts `+91 98765 43210` to `+91 98765 •••••` to protect visitor privacy.
- **Phone OTP Recovery Fallback:** Integrated into `QrCheckoutPage.tsx`. When a visitor scans from a device context where storage was cleared, they can click "Recover Pass via Phone OTP", enter their registered mobile number, verify the 6-digit OTP, and restore their active session.

### Phase 4 — Visitor Details Card
- Implemented in `src/pages/QrCheckoutPage.tsx` adhering to the CampusPass purple-and-white visual identity:
  - Header with `Inside Campus` status badge (pulsing green dot).
  - Visitor profile avatar and full name.
  - Masked mobile number (`+91 98765 •••••`).
  - Visitor ID and Visit Pass ID.
  - Host to meet and Purpose of visit.
  - Check-in timestamp and live elapsed dwell time.
  - Departure gate instruction banner.

### Phase 5 — Dual Actions: CANCEL and EXIT
- **CANCEL Action:** Secondary neutral button. Dismisses the checkout flow and returns the visitor to `/visitor` without any database changes. The pass remains `INSIDE` and the token remains active.
- **EXIT Action:** High-contrast primary purple button. Opens a Confirmation Modal Dialog ("Confirm Campus Exit?").
  - On confirm: Sets status atomically to `CHECKED_OUT`, sets `exitTime = now()`, revokes `individualAccessToken`, writes an audit log entry, clears local storage, triggers confetti, and displays the **Check-Out Successful** receipt.
- **Duplicate Checkout Prevention:** If the pass is already `CHECKED_OUT`, the page displays the departure receipt with the previously recorded exit timestamp and dwell duration, rejecting duplicate checkout requests with `ALREADY_CHECKED_OUT`.

### Phase 6 — Security and Data Integrity
- **Zero Token in QR:** Verified that neither tokens nor visitor IDs are embedded in the exit QR.
- **Client-Side Authorization:** Frontend operates without `SUPABASE_SERVICE_ROLE_KEY`.
- **Token Invalidation:** Once used, the token is invalidated in storage (`visitor.individualAccessToken = undefined`) to prevent token replay attacks.
- **Group Isolation:** Checking out one member of a group updates only that member's record; peers remain `INSIDE`.

### Phase 7 — UI Design & Theme Consistency
- Recreated the approved mockup screen 6 styling:
  - Dark purple navigation bar (`#1b0836`) with CampusPass shield logo and "Departure Gate" badge.
  - Light lavender background (`#f4effc`).
  - Rounded cards (`rounded-3xl`), purple borders, and gradient action buttons.
  - 5 visual states: Loading, Active Visitor Details Card, Confirmation Modal, Successful Checkout Receipt, and Missing Token / Phone OTP Recovery drawer.

---

## 4. PHASE 8 VERIFICATION TEST RESULTS

A comprehensive automated test suite `scratch/test_separate_checkout_system.cjs` was written and executed to verify all 13 required scenarios:

```
================================================================================
CAMPUSPASS SEPARATE CHECKOUT QR SYSTEM - 13 SCENARIO VERIFICATION
================================================================================
[PASS] Scenario 1: Checkout QR Content encodes strictly /checkout with ZERO tokens/PII
[PASS] Scenario 2: Dedicated Route /checkout exists independently without check-in elements
[PASS] Scenario 3: Valid Token Checkout transitions status to CHECKED_OUT and revokes token
[PASS] Scenario 4: Cancel Checkout produces zero DB mutations and preserves active visit
[PASS] Scenario 5: Exit Confirmation requires explicit modal dialog before checkout execution
[PASS] Scenario 6: Token-to-Visit Binding resolves strictly to matching visit record
[PASS] Scenario 7: Elimination of V-CHECKOUT-01: No fallback to first inside visitor
[PASS] Scenario 8: Phone OTP Recovery allows restoring pass when device storage is empty
[PASS] Scenario 9: Duplicate Checkout Prevention rejects already checked out passes
[PASS] Scenario 10: Tampered / Invalid Token verification returns rejection error
[PASS] Scenario 11: Expired / Revoked Token is rejected from executing subsequent checkouts
[PASS] Scenario 12: Independent Group Checkout ensures member checkout does not alter peers
[PASS] Scenario 13: Check-in Untouched: Welcome page and Check-in QR remain intact and independent
================================================================================
TEST SUMMARY: 13 Passed, 0 Failed (Total: 13)
================================================================================
ALL 13 PHASE 8 SCENARIOS VERIFIED SUCCESSFULLY!
```

### Full Regression Test Suite (`scratch/bundle_stage_12_test.cjs`):
```
============================================================
CAMPUSPASS STAGE 12: VISITOR PORTAL INTEGRATION & REGRESSION TESTS
============================================================
--- 1. Visitor Registration & Validation ---
  [PASS] Valid name passes length constraint
  [PASS] Invalid short name is rejected
  [PASS] 10-digit phone number is accepted
  [PASS] Short phone number is rejected
  [PASS] Visitor profile successfully saved and retrieved
  [PASS] Visitor name matches registration
  [PASS] Access token correctly assigned
  [PASS] Visit record successfully saved and retrieved
  [PASS] Initial visit status is PENDING (never automatically approved)
--- 2. Consent & Camera Fallback Handling ---
  [PASS] Manual security ID fallback correctly recorded
  [PASS] No photo required when manual gate verification selected
--- 3. Visitor Pass Lifecycle & Approval ---
  [PASS] Gate security successfully approves visitor entry
  [PASS] Visit record status updated to APPROVED
  [PASS] Gate security checks in visitor at turnstile
  [PASS] Visit record status updated to INSIDE
  [PASS] Entry time timestamp recorded upon check-in
--- 4. GPS Advisory Geofence Evaluation ---
  [PASS] Center coordinates correctly evaluated as INSIDE_CAMPUS
  [PASS] Distant coordinates correctly evaluated as OUTSIDE_CAMPUS
  [PASS] Location update accepted
  [PASS] Visitor remains INSIDE campus; GPS never automatically checks out visitor
--- 5. Visitor Self-Checkout Workflow ---
  [PASS] Checkout with forged/invalid token is rejected
  [PASS] Checkout with valid visitor token succeeds
  [PASS] Visit status updated to CHECKED_OUT
  [PASS] Exit time timestamp correctly recorded
  [PASS] Duplicate checkout attempt is safely rejected
  [PASS] Returns ALREADY_CHECKED_OUT error code
============================================================
TEST RESULTS: 26 PASSED, 0 FAILED
============================================================
```

### TypeScript & Production Build Verification:
- Command: `npm run build` (`tsc && vite build`)
- Output: `1664 modules transformed. Built in 14.80s.` Exit code: `0`.

---

## 5. FILES MODIFIED AND CREATED

| File | Action | Purpose |
| :--- | :--- | :--- |
| `src/pages/QrCheckoutPage.tsx` | Rewritten | Implemented dedicated purple-and-white checkout page with 5 states, V-CHECKOUT-01 eliminated, phone masking, cancel/exit actions, and OTP recovery. |
| `src/utils/checkoutCredentialService.ts` | Created | Handles cross-tab persistent storage of private checkout tokens (`localStorage` + `sessionStorage`) and phone number masking. |
| `src/utils/qrUrlService.ts` | Updated | Added `generateCheckoutQrUrl()` encoding strictly `${baseUrl}/checkout` with zero PII and zero tokens. |
| `src/components/CheckoutSignboardModal.tsx` | Created | Exit gate printable/displayable signboard modal for campus departure gates. |
| `src/pages/SecurityDashboardPage.tsx` | Updated | Added "Checkout QR Sign" button to display and print the exit gate QR signboard. |
| `src/services/storage.ts` | Updated | Added `findActiveVisitByPhone()` for OTP recovery, automatic token creation during check-in, and single-use token revocation. |
| `src/pages/VisitorPortalPage.tsx` | Updated | Integrated `saveActiveCheckoutSession()` during visitor registration so the visitor's device retains their checkout credential. |
| `src/App.tsx` | Updated | Updated `isVisitorPortal` to include `/checkout` to present a standalone visitor layout. |
| `src/types/index.ts` | Updated | Adjusted `individualAccessToken?: string;` to allow clean token revocation upon departure. |
| `scratch/test_separate_checkout_system.cjs` | Created | Comprehensive automated test script validating all 13 Phase 8 requirements. |

---

## 6. VERIFICATION COMMANDS FOR REVIEWERS

To re-run the verification suite at any time:

```powershell
# 1. Run the 13-scenario Separate Checkout System test suite
node scratch\test_separate_checkout_system.cjs

# 2. Run the Stage 12 Visitor Portal integration & regression tests
node scratch\bundle_stage_12_test.cjs

# 3. Verify TypeScript types and production build
npm run build
```

---

## CONCLUSION

The CampusPass Separate Checkout QR System has been fully implemented and verified against all functional, security, and UI design criteria. 

- **Check-in remains completely untouched:** Visitors scan the campus entrance Check-in QR to register.
- **Checkout is completely separate:** Departure gates display the dedicated Checkout QR pointing to `/checkout`.
- **Zero tokens or PII are exposed in QR codes.**
- **Private tokens are stored securely on the visitor's phone, with a Phone OTP Recovery mechanism for edge cases.**
- **Arbitrary staff spoofing, token replay, and active visitor auto-selection vulnerabilities are fully resolved.**

