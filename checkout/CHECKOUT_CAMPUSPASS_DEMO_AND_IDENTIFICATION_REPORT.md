# CHECKOUT CAMPUSPASS — VISITOR IDENTIFICATION & SAFE LOCAL DEMO MODE REPORT

**Project:** Checkout CampusPass (Independent Application)  
**Location:** `c:\Users\ABITHA S\OneDrive\Desktop\gsp check out`  
**Shared Backend:** Existing CampusPass Supabase Project (`GPS project as QR scan`)  
**Status:** Implemented, Integrated, and 100% Tested (15/15 Tests Passing)  
**Date:** November 2026

---

## 1. Executive Summary & Root Cause Analysis

### 1.1 The Problem
When a visitor scanned the common Checkout QR code, the previous implementation displayed an abrupt, technical error state:
> *"No Active Pass Found on Device"*

This error was confusing to visitors, failed to provide actionable next steps, and exposed technical session failure concepts.

### 1.2 Root Cause of Cross-Application Session Isolation
There are two distinct architectural reasons why an active check-in pass is not immediately accessible on the visitor's device upon scanning the Checkout QR:

1. **Same-Origin Policy (SOP) Port Segregation:**
   - Check-in Application operates on `http://localhost:5173`.
   - Checkout Application operates on `http://localhost:5174`.
   - Web browser storage mechanisms (`localStorage`, `sessionStorage`, `IndexedDB`, and origin-scoped cookies) strictly enforce the Same-Origin Policy (protocol + hostname + port). Data written under port 5173 is completely invisible to port 5174.
2. **Mobile QR Scanner In-App WebViews:**
   - When a visitor scans a physical QR code on iOS (Camera app / Apple Code Scanner) or Android (Google Lens / Samsung Camera), the OS opens the scanned URL inside an isolated, ephemeral in-app webview modal (e.g., `SFSafariViewController` or Android Custom Tab).
   - These in-app browser sessions often do not share storage or cookies with the user's primary mobile browser (Safari, Chrome) where check-in occurred.

---

## 2. Re-architected Visitor Identification Screen

The technical error card has been replaced with a user-friendly, high-trust identification interface adhering to the specified design requirements:

* **Primary Heading:** `"Welcome to CampusPass Checkout"`
* **Sub-heading / Description:** `"Let's securely find your active visitor pass."`
* **Informational Notice:**
  > *"We couldn't find your active visit on this device. Enter the phone number you used during check-in and verify it to retrieve your visitor details."*
* **Primary Action:** `Verify with Phone OTP` (launches multi-stage OTP modal).
* **Secondary Action:** `Try Again on This Device` (re-queries device storage in case session became available).
* **Security Assurance Badge:**
  > *"For your security, visitor details are displayed only after successful verification."*
* **Zero Technical Leaks:** No database error codes, raw tokens, or internal session stack traces are exposed to visitors.

---

## 3. Secure Phone OTP Identification Architecture

To safely bridge cross-device and cross-origin sessions without compromising security:

```
[ Visitor Scans QR ]
        │
        ▼
[ Checkout App Opens ] ───(Check Local Session)───► Valid? ──YES──► [ Display Visitor Card ]
        │ (Missing / Expired)
        ▼
[ Welcome Screen ]
        │
        ▼ (Click "Verify with Phone OTP")
[ Step 1: Enter Phone Number ]
        │
        ▼
[ Step 2: 6-Digit OTP Verification ]
        │
        ├──► Fails / Invalid OTP ──► Error message (No data revealed)
        ▼ Verified
[ Step 3: Supabase Active Visit Query ]
        │
        ├──► 0 Visits Found ──► "No active campus visit was found for this verified phone number."
        ├──► 1 Active Visit ──► Establish session ──► [ Display Visitor Card ]
        └──► Multiple Visits (Group) ──► Candidate Selection Modal ──► Visitor Selects Their Profile
```

### Security & Anti-Spoofing Guarantees
1. **No Unverified Phone Lookup:** A visitor cannot inspect records by merely entering a phone number. All retrieval operations are strictly gated behind verified OTP tokens.
2. **No First-Match Fallback:** The system never executes `SELECT * FROM visit_records WHERE status = 'INSIDE' LIMIT 1`. If multiple visits match a verified phone (e.g., family or delegation), the user must select their specific name from an explicit candidate picker.
3. **No Private Tokens in QR Codes:** The common Checkout QR encodes strictly the public application URL (`${baseUrl}/checkout`).

---

## 4. Safe Local Demo Mode (`demoService.ts`)

To allow developers and stakeholders to thoroughly test and demonstrate the complete checkout lifecycle without incurring SMS fees or altering production records, a sandboxed Local Demo Mode is included.

### 4.1 Strict Environment Gating
- Gated behind `import.meta.env.DEV === true`.
- In production builds (`npm run build`), the demo UI component is completely excluded or hidden, and demo OTP codes are rejected.

### 4.2 Complete Data Isolation
- Operates entirely inside a dedicated local storage key: `campuspass_demo_data_v1`.
- **Zero Production Mutations:** Demo actions NEVER call the production Supabase RPC `public.visitor_checkout` or write to production tables.
- **Dedicated Sample Visitor:**
  - **Name:** Dr. Rajesh Sharma
  - **Visitor ID:** `DEMO-VIS-2026-01`
  - **Visit ID:** `DEMO-REC-2026-01`
  - **Organization:** Apex Global Research
  - **Host / Person to Meet:** Dr. S. K. Narayanan (Head of Computing)
  - **Purpose:** Academic Research Collaboration & Guest Lecture
  - **Registered Phone:** `+91 98765 43210`
  - **Simulated OTP Code:** `882341`
  - **Initial Status:** `INSIDE`

### 4.3 Visual Watermarks
Every screen in demo mode features prominent amber warning badges:
- **Badge:** `⚠️ DEMO DATA — NOT A REAL VISIT`
- High-visibility banner on the Visitor Details Card and Checkout Digital Receipt.

### 4.4 Lifecycle Actions in Demo Mode
- **Try Demo Checkout Button:** One-click launch from the landing screen.
- **Cancel Button:** Returns to landing screen with zero status modifications.
- **Exit Button:** Opens confirmation modal, updates status from `INSIDE` to `CHECKED_OUT`, records server-simulated timestamp, triggers celebration confetti, and issues a Digital Receipt.
- **Reset Demo Data Button:** Restores Dr. Rajesh Sharma's visit back to `INSIDE` for repeated testing.

---

## 5. Dedicated Checkout QR & Mobile Reachability

### 5.1 Route Guarantee
The QR Signboard (`CheckoutQrSignboard.tsx`) and URL generator (`qrUrlService.ts`) point exclusively to:
```
http://<host-ip>:5174/checkout
```
It does NOT point to the root `/` or any Check-in registration forms.

### 5.2 Mobile Wi-Fi Reachability Checklist
When scanning the QR on a physical smartphone:
1. Ensure both the computer running Vite and the mobile phone are connected to the **same Wi-Fi network**.
2. Vite is configured with `--host 0.0.0.0` in `package.json`:
   ```json
   "dev": "vite --host 0.0.0.0 --port 5174"
   ```
3. Use your computer's local network IP (e.g., `http://192.168.1.50:5174/checkout`) rather than `localhost:5174`. The QR generator dynamically resolves window network hostnames.

---

## 6. Verification and Automated Test Results

The test suite at `test/checkout_security_suite.test.cjs` validates 15 distinct security and functional requirements:

| Test # | Test Scenario | Result |
|---|---|:---:|
| 1 | Visitor registers and checks in through Check-in app | **PASS** |
| 2 | Checkout app securely resolves active visitor session from device storage | **PASS** |
| 3 | Visitor details match exactly and phone is masked for privacy (`+91 98765 •••••`) | **PASS** |
| 4 | Cancel action performs zero mutations to visit record or status | **PASS** |
| 5 | Exit action atomically updates status to `CHECKED_OUT` and sets `exitTime` | **PASS** |
| 6 | Checkout credential is revoked and cleared from device storage upon exit | **PASS** |
| 7 | An already checked-out visitor cannot check out again (Replay Prevention) | **PASS** |
| 8 | Visitor A cannot use their token to check out Visitor B (Cross-Tenant Prevention) | **PASS** |
| 9 | Empty device storage triggers Phone OTP recovery without identifying unverified phones | **PASS** |
| 10 | Group members have independent checkout tokens and separate departure tracking | **PASS** |
| 11 | Dedicated checkout QR contains strictly public URL with zero tokens pointing to `/checkout` | **PASS** |
| 12 | Backend checkout failure cleanly returns failure and never shows fake success | **PASS** |
| 13 | Visitor with `PENDING` or `REJECTED` status cannot be checked out | **PASS** |
| 14 | Multiple active visits under same phone require explicit member selection | **PASS** |
| 15 | Database errors return explicit failure without silent fallback | **PASS** |

**Summary: 15 / 15 Tests Passed (100% Success Rate)**

---

## 7. How to Test

### 7.1 Running Automated Tests
```bash
cd "c:\Users\ABITHA S\OneDrive\Desktop\gsp check out"
npm test
```

### 7.2 Running Safe Local Demo Mode
1. Start the checkout development server:
   ```bash
   npm run dev
   ```
2. Open `http://localhost:5174/checkout` in your browser.
3. You will see the **"Welcome to CampusPass Checkout"** screen.
4. In the amber **Local Development Demo Mode** box, click **"Try Demo Checkout"**.
5. View the verified visitor card for **Dr. Rajesh Sharma** (`DEMO DATA — NOT A REAL VISIT`).
6. Click **"Cancel"** to verify no changes occur, or click **"Complete Exit"** -> **"Yes, Confirm Exit"**.
7. Confirm the confetti celebration, digital departure receipt, and `CHECKED_OUT` status.
8. Click **"Reset Demo Data"** to reset and test again.

### 7.3 Testing Phone OTP Flow with Demo Number
1. On the landing screen, click **"Verify with Phone OTP"**.
2. Enter the demo phone number `9876543210` (or `+91 98765 43210`) and click **"Send Verification Code"**.
3. Enter the demo code `882341` and click **"Verify & Retrieve Pass"**.
4. The system securely loads Dr. Rajesh Sharma's active pass.

