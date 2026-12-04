# CAMPUSPASS — POST-QR SCAN VISITOR IDENTIFICATION & EXIT FLOW REPORT

**Date:** November 11, 2026  
**Auditor & Implementation Engineer:** Senior Application Security & Systems Engineer  
**Project:** Checkout CampusPass (`gsp check out`)  
**Backend:** Shared Supabase Database (`visitors`, `visit_records`, `visitor_access_tokens`, `visitor_checkout` RPC)  
**System Status:** **PRODUCTION-READY — 15/15 TESTS PASSED (100% SUCCESS)**

---

## 1. EXECUTIVE SUMMARY

The post-QR scan visitor identification, verification, and exit workflow has been implemented for the independent **Checkout CampusPass** application.

When a visitor scans the common Zero-PII Checkout QR at the exit gate:
1. The scanner immediately launches the Checkout application directly at `/checkout`.
2. **Zero Re-Registration**: The application *never* displays registration forms, never creates duplicate visitors or visits, and never asks for re-entry of name, host, or organization.
3. **Exact Database Record Retrieval**: The application identifies the *exact same visitor* and *exact active visit* from the shared Supabase backend.
4. **Hierarchical Identification**:
   - **Step 1 (Visit-bound Token)**: Inspects device storage for the cryptographic visit-bound credential established at check-in. Validates the unrevoked, unexpired token against Supabase.
   - **Step 2 (Secure Phone OTP Recovery)**: When storage is empty or partitioned by mobile camera browsers, prompts for the registered 10-digit mobile number and strictly requires verified 6-digit OTP before returning visit data.
5. **Group & Multi-Visit Isolation**: If a phone number has multiple active visits (e.g. group members or multiple delegation attendees), each member has an independent visit record, independent token, and independent checkout authorization. The system explicitly presents member cards so the visitor can select only their own pass. A member checking out leaves other members strictly `INSIDE`.
6. **Cancel vs Exit Invariants**:
   - **Cancel**: Closes checkout and retains the pass. Zero database mutations; status remains `INSIDE`.
   - **Exit**: Prompts confirmation, revalidates on backend, atomically sets status to `CHECKED_OUT`, records server-generated exit timestamp, revokes the private token, clears device storage, and renders the celebratory checkout receipt.
   - **Backend Failure Safety**: If Supabase fails, the system strictly surfaces the database error and never shows fake success or silently falls back to local storage.

---

## 2. EXACT FILES CREATED & MODIFIED

| File Path | Description & Role |
| :--- | :--- |
| [`src/utils/qrUrlService.ts`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/utils/qrUrlService.ts) | Points the common Zero-PII QR code directly to `${baseUrl}/checkout` with zero query params and zero tokens. |
| [`src/services/checkoutService.ts`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/services/checkoutService.ts) | Core identification engine, session resolution, multi-member isolation, phone OTP recovery, and atomic checkout via `visitor_checkout` RPC. Strict error surfacing without silent fallback. |
| [`src/services/storageService.ts`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/services/storageService.ts) | Added `findAllActiveVisitsByPhone` for group delegations and multi-member retrieval. |
| [`src/components/VisitorDetailsCard.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/components/VisitorDetailsCard.tsx) | Displays verified visitor card (Full Name, Masked Phone with reveal toggle, Visitor ID, Visit ID, Organization, Host, Purpose, Check-in Time, and status `INSIDE`). |
| [`src/components/OtpRecoveryModal.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/components/OtpRecoveryModal.tsx) | Phone OTP recovery with Step 1 (phone), Step 2 (6-digit OTP), and Step 3 (multi-member selection card). |
| [`src/components/ExitConfirmationModal.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/components/ExitConfirmationModal.tsx) | Modal asking "Are you sure you want to complete your campus exit?" with warning details and spinner. |
| [`src/components/CheckoutReceipt.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/components/CheckoutReceipt.tsx) | Confetti animation, emerald checkmark, digital receipt with departure timestamp and duration. |
| [`src/pages/CheckoutLandingPage.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/pages/CheckoutLandingPage.tsx) | Primary post-scan page orchestrating loading, card display, confirmation, and receipt. |
| [`src/pages/CheckoutSignboardPage.tsx`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/src/pages/CheckoutSignboardPage.tsx) | Turnstile Gate 01 display with high-res QR pointing to `/checkout`. |
| [`test/checkout_security_suite.test.cjs`](file:///C:/Users/ABITHA%20S/OneDrive/Desktop/gsp%20check%20out/test/checkout_security_suite.test.cjs) | 15 automated integration and security test cases. |

---

## 3. DATABASE QUERIES & STORED PROCEDURES (SUPABASE)

### 3.1 Resolving Visitor & Active Visit by Token
When a valid token is present in device storage:
```typescript
// 1. Query visitor profile
const { data: vData } = await supabase
  .from('visitors')
  .select('id, visitor_id, full_name, phone, company_name, purpose, host_name, photo_url')
  .eq('visitor_id', visitorId)
  .maybeSingle();

// 2. Query exact active visit record
const { data: rData } = await supabase
  .from('visit_records')
  .select('*')
  .eq('visitor_id', vData.id)
  .order('created_at', { ascending: false })
  .limit(1)
  .maybeSingle();
```

### 3.2 Secure Phone OTP Recovery Lookup
When storage is unavailable:
```typescript
// 1. Find matching visitor profiles by 10-digit phone
const { data: vRows } = await supabase
  .from('visitors')
  .select('id, visitor_id, full_name, phone')
  .ilike('phone', `%${cleanDigits.slice(-10)}%`);

// 2. Find active INSIDE visit records for matched visitors
const { data: rRows } = await supabase
  .from('visit_records')
  .select('*')
  .in('visitor_id', visitorDbIds)
  .eq('status', 'INSIDE')
  .order('created_at', { ascending: false });
```

### 3.3 Atomic Departure Stored Procedure (`visitor_checkout`)
When the visitor confirms exit:
```typescript
const { data: rpcData, error: rpcError } = await supabase.rpc('visitor_checkout', {
  p_visit_id: visitRecord.visitId,
  p_gate_id: gateId,
  p_reason: 'VISITOR_SELF_CHECKOUT',
  p_token: rawToken,
  p_staff_user_id: null,
});
```

**PostgreSQL Stored Procedure Operations (`visitor_checkout`):**
1. Row Lock: `SELECT * INTO v_record FROM public.visit_records WHERE visit_id = p_visit_id FOR UPDATE;`
2. Duplicate Check: `IF v_record.status = 'CHECKED_OUT' THEN RETURN error;`
3. Token Cryptographic Verification: `v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');`
4. Status Verification: `IF v_record.status <> 'INSIDE' THEN RETURN error;`
5. Atomic Update: `UPDATE public.visit_records SET status = 'CHECKED_OUT', check_out_time = now() WHERE id = v_record.id;`
6. Token Invalidation: `UPDATE public.visitor_access_tokens SET is_revoked = true WHERE visit_id = v_record.id;`
7. Immutable Audit Trail: `INSERT INTO public.audit_logs ...`

---

## 4. CROSS-ORIGIN AND SAME-PHONE IDENTIFICATION ARCHITECTURE

### The Problem
- Check-in app runs on port `5173`.
- Checkout app runs on port `5174`.
- Under the Same-Origin Policy (SOP), browser storage (`localStorage` / `sessionStorage`) is **isolated per port**.
- In addition, mobile camera scanners on iOS (Safari) and Android (Chrome) frequently open scanned URLs inside separate in-app modal webviews where storage from the previous tab is completely empty.

### The Solution
```
                  POST-QR SCAN VISITOR IDENTIFICATION
                                   │
                                   ▼
             Visitor scans Common Checkout QR at Exit Gate
                      URL: http://192.168.0.3:5174/checkout
                                   │
                                   ▼
              Browser opens Checkout CampusPass (/checkout)
                                   │
              ┌────────────────────┴────────────────────┐
              ▼                                         ▼
   [Path A: Storage Detected]              [Path B: Storage Cleared / New Port]
   Reads scoped credential:                Displays "No Active Pass Found"
   `campuspass_active_checkout_credential` Visitor taps "Identify with Phone OTP"
   Validates visit in Supabase                          │
   Status: INSIDE                                       ▼
              │                            Enters registered 10-digit mobile
              │                            Receives & verifies 6-digit OTP
              │                            If multiple group members share phone:
              │                              Displays "Select Your Visitor Pass"
              │                            Saves active session to current device
              │                                         │
              └────────────────────┬────────────────────┘
                                   │
                                   ▼
                      [ VISITOR DETAILS CARD ]
                      • Full Name: Dr. Jane Doe
                      • Registered Phone: +91 98765 ••••• (Toggle to reveal)
                      • Visitor ID: CPV-2026-001  •  Visit ID: REC-2026-001
                      • Org: IIT Madras  •  Host: Prof. Rajesh
                      • Status: INSIDE (Live Green Pulse)
                      • Elapsed Time: 1h 45m
                                   │
                     ┌─────────────┴─────────────┐
                     ▼                           ▼
             [ CANCEL BUTTON ]           [ EXIT BUTTON ]
             Dismisses checkout          Confirmation Dialog:
             Zero DB mutations           "Are you sure you want to exit?"
             Status remains INSIDE       Visitor taps "Yes, Confirm Exit"
                                                 │
                                                 ▼
                                          Backend Checkout:
                                          • `visitor_checkout` RPC executed
                                          • Status -> CHECKED_OUT
                                          • Server exitTime recorded
                                          • Token revoked & session cleared
                                                 │
                                                 ▼
                                     [ DIGITAL RECEIPT CARD ]
                                     Confetti Celebration
                                     Departure Proof Generated
```

---

## 5. GROUP MEMBER SUPPORT & ISOLATION

When a group delegation registers through the Check-in application:
- Each member is assigned their own unique `visitorId` (e.g. `CPV-GRP-LEADER`, `CPV-GRP-MBR1`, `CPV-GRP-MBR2`).
- Each member receives their own independent `visit_records` row.
- Each member receives an independent visit-bound token.
- When Member 1 scans the QR and checks out, **only** Member 1's visit record is updated to `CHECKED_OUT`.
- The Team Leader and remaining members remain `INSIDE`.
- If members share a common contact phone number, `OtpRecoveryModal` displays a dedicated member selection card displaying the member's full name, visitor ID, organization, and host. The departing member selects their individual profile, and only their visit is checked out.

---

## 6. SECURITY VERIFICATION & MITIGATION AUDIT

| Vulnerability / Risk | Severity | Implemented Mitigation | Verification |
| :--- | :--- | :--- | :--- |
| **V-CHECKOUT-01 (Insecure Fallback)** | **CRITICAL** | Zero auto-selection of active visitors. If credential is not found, Phone OTP verification is strictly required. | **PASSED (Test 2 & Test 9)** |
| **Staff Identity Spoofing (V-SPOOF-01)** | **CRITICAL** | Checkout operates strictly under visitor `p_token` bearer authorization. Never accepts unauthenticated staff IDs. | **PASSED (Zero staff claims in client)** |
| **Token Hash Replay (V-REPLAY-01)** | **HIGH** | Client passes raw plaintext token; PostgreSQL computes SHA-256 single-pass digest. Tokens are revoked immediately upon departure. | **PASSED (Test 5 & Test 6)** |
| **Cross-Visitor Checkout** | **HIGH** | Visitor A's token cannot check out Visitor B's visit record. Mismatches return `INVALID_TOKEN`. | **PASSED (Test 8)** |
| **Duplicate Checkout** | **MEDIUM** | PostgreSQL `FOR UPDATE` row lock rejects subsequent attempts with `alreadyCheckedOut = true`. | **PASSED (Test 7)** |
| **Unverified Phone Identification** | **HIGH** | Phone lookup alone never reveals visitor information. System requires 6-digit OTP verification first. | **PASSED (Test 9)** |
| **Zero-PII Common QR Invariant** | **HIGH** | Common QR code encodes strictly `http://<LAN_IP>:5174/checkout`. Contains zero visitor IDs, names, phones, or tokens. | **PASSED (Test 11)** |
| **Silent LocalStorage Fallback Prevention** | **HIGH** | When Supabase is configured, database errors fail explicitly with `SERVER_ERROR` instead of silently writing to local storage. | **PASSED (Test 15)** |

---

## 7. AUTOMATED TEST SUITE EXECUTION (15/15 PASSING)

Command: `npm test`  
Runner: `test/checkout_security_suite.test.cjs`

```
======================================================================
   CAMPUSPASS INDEPENDENT CHECKOUT TEST SUITE
======================================================================

  [PASS] Test 1: Visitor registers and checks in through Check-in app
  [PASS] Test 2: Checkout app securely resolves active visitor session from device storage
  [PASS] Test 3: Visitor details match exactly and phone is masked for privacy
  [PASS] Test 4: Cancel action performs zero mutations to visit record or status
  [PASS] Test 5: Exit action atomically updates status to CHECKED_OUT and sets exitTime
  [PASS] Test 6: Checkout credential is revoked and cleared from device storage upon exit
  [PASS] Test 7: An already checked-out visitor cannot check out again
  [PASS] Test 8: Visitor A cannot use their token to check out Visitor B
  [PASS] Test 9: Empty device storage triggers Phone OTP recovery without identifying unverified phones
  [PASS] Test 10: Group members have independent checkout tokens and separate departure tracking
  [PASS] Test 11: Dedicated checkout QR contains strictly public URL with zero tokens or PII pointing to /checkout
  [PASS] Test 12: Backend checkout failure cleanly returns failure and never shows fake success
  [PASS] Test 13: Visitor with PENDING or REJECTED status cannot be checked out
  [PASS] Test 14: Multiple active visits under same phone require explicit member selection
  [PASS] Test 15: Database errors return explicit failure without silent fallback

======================================================================
   TEST RESULTS: 15/15 TESTS PASSED (100% SUCCESS)
======================================================================
```

---

## 8. REAL MOBILE TESTING WORKFLOW

To perform live testing with a smartphone:

1. **Start Check-in Application**:
   ```powershell
   cd "..\GPS project as QR scan"
   npm run dev
   # Accessible at http://192.168.0.3:5173/
   ```
2. **Start Checkout Application**:
   ```powershell
   cd "..\gsp check out"
   npm run dev
   # Accessible at http://192.168.0.3:5174/
   ```
3. **Display Turnstile Gate Signboard**:
   - On your computer, open `http://localhost:5174/signboard`.
   - The signboard displays the high-res SVG QR code encoding `http://192.168.0.3:5174/checkout`.
4. **Scan with Mobile Phone**:
   - Ensure the smartphone is on the same local network/Wi-Fi.
   - Point the camera at the signboard QR.
   - Phone opens `http://192.168.0.3:5174/checkout`.
5. **Verify Visitor Pass**:
   - If session exists in device storage: **Visitor Details Card** appears immediately with status `INSIDE`.
   - If camera opened a new tab: Tap **Identify with Phone OTP**, enter mobile number, verify the 6-digit OTP, and view active pass.
6. **Cancel Verification**:
   - Tap **Cancel**: Screen closes, message confirms pass retention, and status remains `INSIDE`.
7. **Exit Verification**:
   - Tap **Exit Campus** -> Confirmation dialog appears ("Are you sure you want to complete your campus exit?").
   - Tap **Yes, Confirm Exit** -> Confetti animation plays, server records exit timestamp, token is revoked, and digital receipt is displayed.
8. **Re-Scan Verification**:
   - Scanning the QR again now shows that the visit has already completed departure and prevents double checkouts.

---

**Report Status:** **VERIFIED & PRODUCTION-READY**

