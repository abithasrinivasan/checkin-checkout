# CAMPUSPASS — CHECKOUT PHONE IDENTIFICATION (NO OTP) REPORT

**Project:** Checkout CampusPass (`c:\Users\ABITHA S\OneDrive\Desktop\gsp check out`)  
**Shared Backend:** Existing CampusPass Supabase Project (`GPS project as QR scan`)  
**Date:** November 2026  
**Status:** Implemented, Integrated, and 100% Tested (23/23 Automated Tests Passing)

---

## 1. Why the QR was Opening the Front Page

### 1.1 Previous Behavior & Root Cause
In the previous implementation, the common QR code on the exit gate signboard pointed to `/checkout`. However, navigating to `/checkout` loaded a landing screen displaying:
> *"Ready to Leave Campus? Scan the campus Checkout QR to retrieve your visitor pass..."*  
> with a prominent button: `[ SCAN CHECKOUT QR ]`

This created a confusing recursive loop:
1. The visitor used their physical smartphone camera to scan the physical QR code on the exit gate signboard.
2. The browser opened the checkout page.
3. Instead of continuing directly to visitor identification, the web page prompted them to open an *in-app* camera scanner to scan the gate QR a second time.

### 1.2 The Fix
The application entry point at `/checkout` (and `/`) now renders directly to the **Phone Number Identification Screen**:
- **Heading:** `"Find Your Visitor Details"`
- **Description:** `"Enter the same mobile number you used during campus check-in."`
- **Input:** `"Registered Mobile Number"` with placeholder `"e.g. 98765 43210"`
- **Primary Action:** `"Find My Visitor Details"`

Scanning the physical QR code at the campus gate now seamlessly transitions the visitor straight into entering their registered mobile number with zero intermediate scanning prompts and zero OTP friction.

---

## 2. How Phone Identification Works (NO OTP)

```
[ Visitor Scans Gate QR with Phone Camera ]
                   │
                   ▼
       [ Lands on /checkout ]
   Screen: "Find Your Visitor Details"
                   │
                   ▼ (Visitor enters 10-digit Mobile Number)
        [ Normalization Layer ]
   Extracts digits -> Extracts 10-digit national suffix
                   │
                   ▼
     [ Query Shared Supabase / Shared Storage ]
   1. SELECT FROM visitors WHERE phone ILIKE '%<suffix>%'
   2. SELECT FROM visit_records WHERE visitor_id IN (matched) AND status = 'INSIDE'
                   │
         ┌─────────┴─────────┐
         ▼                   ▼
    [ Not Found ]       [ 1 or More Matches ]
  "No active campus            │
  visit was found..."    ┌─────┴─────┐
                         ▼           ▼
                   [ 1 Match ]  [ Multiple Matches ]
                         │      (Delegation / Group)
                         │           │
                         │           ▼
                         │      [ Candidate Selection Modal ]
                         │      "Select Your Visitor Pass"
                         │           │
                         └─────┬─────┘
                               ▼
                 [ Display Visitor Details Card ]
                 - Full Name
                 - Masked Phone (+91 98765 •••••)
                 - Visitor ID & Visit ID
                 - Organization, Purpose, Host
                 - Check-in Date & Entry Time
                 - Status: INSIDE (Live on-campus counter)
                               │
                      ┌────────┴────────┐
                      ▼                 ▼
                 [ CANCEL ]          [ EXIT ]
               Returns to search;  Confirmation: "Are you sure you want to exit the campus?"
               Zero mutations;          │ (Confirmed)
               Status stays INSIDE.     ▼
                                   [ Atomic Checkout ]
                                   - Status -> CHECKED_OUT
                                   - Server Exit Timestamp saved
                                   - Access Token revoked
                                   - Confetti Digital Receipt
```

---

## 3. How Existing Visitor Records are Retrieved

1. **Phone Number Normalization:**
   The visitor input is stripped of whitespace, dashes, country prefixes (`+91`, `91`, `0`), and isolated to the last 10 national digits.
2. **Database Querying (Shared Supabase Backend):**
   - **Step 1:** Queries `public.visitors` matching `%<10digits>%`.
   - **Step 2:** Queries `public.visit_records` referencing those visitor database IDs.
   - **Step 3:** Filters records strictly where `status = 'INSIDE'`.
3. **Preventing Selection of Wrong / Arbitrary Records:**
   - **Zero First-Match Fallback:** If multiple records are returned (such as two members of a visiting committee registered with the department contact number), the system displays the candidate selection picker (`"Select Your Visitor Pass"`), requiring explicit selection.
   - **Already Checked-Out Detection:** If visit records exist for that phone but all are in `CHECKED_OUT` status, the system informs the user: `"This visitor has already completed departure and checked out."`
4. **Local / Demo Storage Fallback:**
   For local testing without Supabase Cloud credentials, `StorageService` reads both `campuspass_visitors_v1` / `campuspass_visitors` and `campuspass_visit_records_v1` / `campuspass_visits`.

---

## 4. How Checkout Authorization Works Without OTP

When the visitor clicks **"Exit Campus"**:
1. An explicit confirmation dialog appears:
   > *"Are you sure you want to exit the campus?"*
2. Upon confirmation, the application calls `CheckoutService.executeCheckout()`:
   - In Supabase Mode: Invokes the `public.visitor_checkout` SECURITY DEFINER stored procedure passing the exact `visitId`, gate identifier (`gate-01`), and reason (`VISITOR_SELF_CHECKOUT`).
   - In Shared Storage Mode: Atomically modifies the visit record, setting `status = 'CHECKED_OUT'`, `entryStatus = 'exited'`, and `exitTime = new Date().toISOString()`.
3. The checkout credential stored in device storage is permanently cleared via `clearActiveCheckoutSession()`.
4. Subsequent attempts to check out using the same phone or Visit ID are rejected with `ALREADY_CHECKED_OUT`.

---

## 5. Security Analysis & Limitations (Section 5 Requirement)

> [!WARNING] Security Trade-off Notice
> Phone number entry alone without OTP verification means anyone who knows or guesses an on-campus visitor's mobile number could look up their active visit and trigger a turnstile exit.

### Secure Mitigations Implemented:
1. **Device-Bound Credential Verification (`getActiveCheckoutSession`):**
   - When a visitor completes check-in on their phone in CampusPass, a cryptographic visit-bound private token is saved to the device's scoped storage (`campuspass_active_checkout_credential_v1`).
   - When the visitor subsequently opens checkout, the application checks whether this device holds that private token. If present, it validates the token against the backend to verify device authenticity.
2. **PII Masking by Default:**
   - The phone number is masked on the details card (`+91 98765 •••••`).
   - Private tokens and visitor credentials are never exposed in the UI or in URLs.
3. **No Common QR Token Leakage:**
   - The common gate QR contains strictly the public URL `${baseUrl}/checkout`.
4. **Replay & Concurrency Locks:**
   - Visits marked `CHECKED_OUT` cannot be checked out again.
   - Stored procedures enforce database row locks during checkout.

---

## 6. Verification and Test Results

The automated security and regression suite (`test/checkout_security_suite.test.cjs`) executes **23 automated tests**:

| Test # | Test Description | Result |
|---|---|:---:|
| 1 | Visitor registers and checks in through Check-in app | **PASS** |
| 2 | Checkout app securely resolves active visitor session from device storage | **PASS** |
| 3 | Visitor details match exactly and phone is masked for privacy (`+91 98765 •••••`) | **PASS** |
| 4 | Cancel action performs zero mutations to visit record or status | **PASS** |
| 5 | Exit action atomically updates status to `CHECKED_OUT` and sets `exitTime` | **PASS** |
| 6 | Checkout credential is revoked and cleared from device storage upon exit | **PASS** |
| 7 | An already checked-out visitor cannot check out again (Replay Prevention) | **PASS** |
| 8 | Visitor A cannot use their token to check out Visitor B (Cross-Tenant Isolation) | **PASS** |
| 9 | Empty device storage triggers recovery without identifying unverified phones | **PASS** |
| 10 | Group members have independent checkout tokens and separate departure tracking | **PASS** |
| 11 | Dedicated checkout QR contains strictly public URL with zero tokens pointing to `/checkout` | **PASS** |
| 12 | Backend checkout failure cleanly returns failure and never shows fake success | **PASS** |
| 13 | Visitor with `PENDING` or `REJECTED` status cannot be checked out | **PASS** |
| 14 | Multiple active visits under same phone require explicit member selection | **PASS** |
| 15 | Database errors return explicit failure without silent fallback | **PASS** |
| 16 | Gate Checkout QR resolves exclusively to the `/checkout` endpoint | **PASS** |
| 17 | Camera scanner validates genuine CampusPass Checkout QR URLs | **PASS** |
| 18 | Invalid QR codes are rejected with specific error message | **PASS** |
| 19 | Camera access denial gives clear fallback guidance | **PASS** |
| 20 | Safe Local Demo Mode completes full lifecycle without touching real records | **PASS** |
| 21 | **Full Sequence:** Check-in -> Phone Input (NO OTP) -> Details -> Cancel (INSIDE) -> Exit (CHECKED_OUT) | **PASS** |
| 22 | **Invalid Phone:** Input `9111111111` returns `"No active campus visit was found for this mobile number."` | **PASS** |
| 23 | **Multi-Visit Handling:** Multiple visits under same phone list all candidates without arbitrary selection | **PASS** |

**Summary: 23 / 23 Tests Passed (100% Success Rate).**

---

## 7. How to Test End-to-End

### Running the Test Suite
```powershell
cd "c:\Users\ABITHA S\OneDrive\Desktop\gsp check out"
npm test
```

### Running the Live Application
```powershell
npm run dev
```
1. Open the Exit Gate Signboard: [`http://localhost:5174/signboard`](http://localhost:5174/signboard)
2. Scan the QR code or navigate directly to: [`http://localhost:5174/checkout`](http://localhost:5174/checkout)
3. The page displays **"Find Your Visitor Details"**.
4. Enter the visitor's registered mobile number (e.g., `9876543210`) and click **"Find My Visitor Details"**.
5. The details card displays Full Name, Masked Phone, Visitor ID, Visit ID, Purpose, Host, and `INSIDE` status.
6. Click **"Cancel"** → returns to search screen, visit status remains `INSIDE`.
7. Re-enter number, click **"Exit Campus"** → confirm dialog → visit status becomes `CHECKED_OUT`, exit receipt with confetti appears.

