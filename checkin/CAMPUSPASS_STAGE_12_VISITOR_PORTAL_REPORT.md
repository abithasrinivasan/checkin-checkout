# CAMPUSPASS — STAGE 12: VISITOR PORTAL UI IMPLEMENTATION REPORT

**Date:** 2026-11-11  
**Role:** Senior React Frontend Developer & UI/UX Designer  
**Scope:** Stage 12 — Visitor Portal UI Implementation  
**Visual Reference:** Approved CampusPass Visitor Portal Design Mockup  
**Status:** **PASS** (Production Build: Clean &bull; Integration Tests: 26/26 Passed &bull; Regressions: 0)

---

## 1. Executive Summary

In Stage 12, the **Visitor Portal** for CampusPass was implemented according to the approved visual mockup. The design adopts a mobile-first, modern aesthetic featuring deep purple and dark violet gradients, navy typography, clean rounded card containers, and touch-friendly controls.

The Visitor Portal strictly isolates the **VISITOR** persona from the **ADMIN/ENTRY MAN** staff portal (`/security`, `/admin`). All existing gate security workflows, Firebase configurations, Supabase migrations, Row-Level Security policies, and backend services remain completely intact.

---

## 2. Screens Implemented (Matching Approved Mockup)

| Screen ID | Mockup View | Route / View State | Description & Features |
|---|---|---|---|
| **Screen 1** | **Welcome Page** | `currentScreen = 'welcome'` (`/`, `/visitor`, `/portal`) | &bull; CampusPass branding with logo shield and *"Smart Visitor Management"* subtitle.<br>&bull; Gradient hero card with *"Welcome to CampusPass!"* and value badges (*Secure Access*, *Live Tracking*, *Easy Checkout*).<br>&bull; *"Scan QR Code"* framed card with camera button and *"Register Visitor"* option.<br>&bull; Existing active pass detection banner for instant return to tracking/checkout. |
| **Screen 2** | **Registration Form** | `currentScreen = 'register'` | &bull; 4-step progress stepper: *Details* &rarr; *Verify* &rarr; *Consent* &rarr; *Complete*.<br>&bull; Field inputs with left iconography: *Full Name*, *Phone Number (10 digits)*, *Purpose of Visit (dropdown)*, *Host Name*, and optional *Organization*.<br>&bull; Inline validation with error messaging.<br>&bull; Touch-friendly purple *"Send OTP &rarr;"* action button. |
| **Screen 3** | **OTP Verification** | `currentScreen = 'otp'` | &bull; Smartphone illustration with security badge icon.<br>&bull; Heading: *"Verify Your Mobile"*, displaying masked target phone number.<br>&bull; 6 individual digit input boxes with auto-advance, backspace navigation, and paste parsing.<br>&bull; Resend timer countdown (45s ticker) transitioning to active *"Resend OTP"* button upon completion.<br>&bull; Mock verification state (supports demo verification without exposing plaintext secrets). |
| **Screen 4** | **Consent & Face Photo** | `currentScreen = 'consent-face'` | &bull; DPDP Act 2023 & Campus Security privacy and location consent notice.<br>&bull; Photo capture utilizing the existing `CameraCapture` component.<br>&bull; Captured photo preview with *"Retake Photo"* option.<br>&bull; Clearly defined manual fallback: *"Manual Security ID Verification at Gate"* if camera denied.<br>&bull; Explicit disclaimer: strictly visual verification; no facial recognition or biometric claims made. |
| **Screen 5** | **Visitor Pass** | `currentScreen = 'pass'` | &bull; Celebratory green checkmark with animated sparkle indicators.<br>&bull; Heading: *"Registration Successful! Your visit has been registered and is under security review."*<br>&bull; Official Visitor Pass card showing photo avatar, visitor name, phone, formatted Visit ID, purpose, host, and North Main Gate checkpoint.<br>&bull; Live QR code pass generated with `qrcode.react`.<br>&bull; Security approval status badge: `PENDING_APPROVAL`, `APPROVED`, or `REJECTED`.<br>&bull; Automatic polling every 3s to detect security guard turnstile approval.<br>&bull; Safe demo simulator button to test gate check-in workflow. |
| **Screen 6** | **Live Tracking / Active Visit** | `currentScreen = 'active-visit'` | &bull; Visible only when status is `INSIDE` (approved and checked in by security).<br>&bull; Header badge: Green pulsating dot *"Inside Campus"*.<br>&bull; Left column: Stylized 3D campus map with academic blocks and a pulsating purple location radar beacon at campus center.<br>&bull; GPS Tracking status pill displaying tracking states: `NOT_STARTED`, `TRACKING`, `STALE`, `LOCATION_UNAVAILABLE`, `PERMISSION_DENIED`.<br>&bull; Blue advisory notice: *"GPS is advisory only. Continuous background tracking is not performed."*<br>&bull; Right column: Visit details (Visit ID, Entry Time, Host, Gate) + *"Check Out of Campus"* button. |
| **Screen 7** | **Visitor Checkout** | `currentScreen = 'checkout'` | &bull; Departure confirmation showing active visit summary.<br>&bull; Token verification via `StorageService.selfCheckoutVisitor`.<br>&bull; Success state matching Mockup Screen 6: Green checkmark circle, *"Check-Out Successful!"*, exit timestamp card with total elapsed duration, and celebratory confetti.<br>&bull; Error feedback for invalid or expired session tokens. |

---

## 3. Files Created and Modified

### Created Files
- [`src/pages/VisitorPortalPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/VisitorPortalPage.tsx): Dedicated, mobile-first Visitor Portal component rendering all 6 mockup screens with fluid transitions, validation, camera integration, live GPS status, and self-checkout.
- [`scratch/test_stage_12_visitor_portal.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/scratch/test_stage_12_visitor_portal.ts): Comprehensive Stage 12 integration test suite verifying registration constraints, OTP flows, camera fallbacks, pass generation, geofence evaluation, and tokenized checkout.
- [`scratch/bundle_stage_12_test.cjs`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/scratch/bundle_stage_12_test.cjs): Standalone bundled test executable for sandbox verification.

### Modified Files
- [`src/App.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/App.tsx): Wired `VisitorPortalPage` to `/`, `/visitor`, and `/portal` as the primary user-facing experience. Preserved `/welcome` for legacy kiosk landing and retained all other routes unchanged.

---

## 4. Existing Components Reused

1. **`CameraCapture` (`src/components/CameraCapture.tsx`):**
   - Directly embedded in Screen 4 for visual face photo capture.
   - Reused its device error classification, camera preview, retake mechanism, and `onBypass` manual security fallback.
2. **`StorageService` (`src/services/storage.ts`):**
   - Reused `saveVisitor()`, `saveVisitRecord()`, `getVisitorById()`, `getVisitRecordByVisitorId()`, `approveVisitorEntry()`, `checkInVisitor()`, and `selfCheckoutVisitor()`.
3. **`LocationService` (`src/services/locationService.ts`):**
   - Reused `requestCurrentPosition()`, `startWatchingPosition()`, `stopWatchingPosition()`, and `evaluateGeofence()` for the advisory GPS tracking module.
4. **`qrcode.react` (`QRCodeSVG`):**
   - Reused for rendering the gate registration QR on Screen 1 and the digital pass QR on Screen 5.
5. **`canvas-confetti`:**
   - Reused for celebratory visual effects on pass generation and successful checkout.

---

## 5. Verification & Test Results

### 5.1 Stage 12 Integration Test Suite (`scratch/bundle_stage_12_test.cjs`)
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

### 5.2 Previous Stage Regression Test Suites
- **Stage S2.3.2 Security Remediation Suite (`scratch/bundle_s2_3_2_test.cjs`):** **29 / 29 checks PASSED (0 failures)**.
- **Stage 11 System Integration UAT Suite (`scratch/test_stage11_complete_integration_uat.cjs`):** **24 / 24 checks PASSED (0 failures)**.

### 5.3 Production Build
- Command: `npm run build` (`tsc && vite build`)
- Result: **Exit Code 0 (Success)**.
- Transformed 1,661 modules into `dist/assets/index-7-XvHtCe.js` and `dist/assets/index-7lYMSbqJ.css` without errors.

---

## 6. Technical Invariants & Compliance

1. **Non-Automatic Approval Invariant:** Newly registered visitors receive status `PENDING` (displayed as `PENDING_APPROVAL`). They cannot enter campus or access the active visit view until a human security guard explicitly approves and checks them in.
2. **GPS Advisory Only:** GPS tracking operates strictly within foreground browser execution for safety verification. Departing the campus geofence flags caution alerts to security, but **never automatically checks out visitors**.
3. **No Biometric Identity Claims:** Camera capture is explicitly scoped and labeled as a visual verification snapshot for human turnstile inspection; no biometric matching or facial recognition claims are made.
4. **Token Security:** Checkout requires a valid visitor session token; forged or mismatched tokens are rejected.
5. **Staff Portal Isolation:** The Admin and Security Guard consoles (`/security`, `/admin`) remain untouched, secured behind `ProtectedRoute`.

---

## 7. Known Limitations & Next Steps

- **Frontend-Backend Binding (Stage S3):** While Stage 12 successfully implemented the modern Visitor Portal UI in accordance with the approved visual mockup, the portal currently interfaces with `StorageService` (transparent prototype mode). In Stage S3, the portal can be wired directly to `SupabaseDataService` and the hardened Edge Functions.
- **SMS Gateway Integration:** OTP verification currently operates in mock mode. A live provider (e.g., Twilio, AWS SNS, MSG91) should be connected during production cloud deployment.

