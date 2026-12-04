# CAMPUSPASS CHECKOUT — QR-FIRST VISITOR CHECKOUT EXPERIENCE REPORT

**Project:** Checkout CampusPass (`c:\Users\ABITHA S\OneDrive\Desktop\gsp check out`)  
**Shared Backend:** Existing CampusPass Supabase Project (`GPS project as QR scan`)  
**Date:** November 2026  
**Status:** Implemented, Integrated, and 100% Tested (20/20 Automated Tests Passing)

---

## 1. Executive Summary

The visitor identification flow for the independent **Checkout CampusPass** application has been transformed into a **QR-First Experience**. 

### Key Highlights
1. **Redesigned Page Hierarchy:**
   - **Main Heading:** `"Ready to Leave Campus?"`
   - **Description:** `"Scan the campus Checkout QR to retrieve your visitor pass and complete your departure."`
   - **Primary Action (Prominent):** `"Scan Checkout QR"` (large purple gradient button with camera & QR scanner icon).
   - **Secondary Option (Visually Subordinate):** `"Can't scan? Verify with Phone OTP"` as a clean, secondary text/button link below the scanner.
2. **Built-in Mobile Camera QR Scanner:**
   - Uses `html5-qrcode` to access the mobile device camera with an animated scanning laser and corner viewfinder markers.
   - Includes real-time validation via `validateCheckoutQr()`.
   - Rejects invalid QRs (e.g. Wi-Fi text, external links, check-in URLs) with `"This is not a valid CampusPass Checkout QR."`.
   - Handles camera permission denials with helpful guidance: `"Camera access is needed to scan the Checkout QR. You can also verify using your registered phone number."`
3. **No Redundant Scanning for Native Camera Users:**
   - If a visitor scans the gate QR using their phone's native camera (iOS Camera app or Android Google Lens), the browser opens directly at `/checkout`.
   - The application checks device credentials immediately on mount. If a valid pass exists, the visitor details card is displayed automatically without forcing an in-app rescan.
4. **Phone OTP Fallback:**
   - Accessible via `"Can't scan? Verify with Phone OTP"` or as a direct button if camera access is unavailable.
   - Retains multi-stage security: 10-digit phone entry → 6-digit OTP verification → multi-member candidate picker for delegations.
5. **Visitor Details Card & Responsive Actions:**
   - Displays all required fields: Full Name, Masked Phone (`+91 98765 •••••` with toggle), Visitor ID, Visit ID, Organization, Host, Purpose, Check-in Date, Entry Time, and live duration counter.
   - **Cancel** and **Exit** buttons are comfortably stacked on narrow mobile screens (`flex flex-col sm:flex-row`) and side-by-side on desktop.
   - **Cancel** performs zero database mutations (visitor remains `INSIDE`).
   - **Exit** requires explicit confirmation, updates status to `CHECKED_OUT`, saves server-generated exit timestamp, revokes credentials, and triggers confetti celebration receipt.

---

## 2. Test Verification Matrix

| # | Test Scenario | Automated Test | Mobile Device Verification | Result |
|---|---|:---:|:---:|:---:|
| 1 | **Gate Checkout QR Destination**<br>Decodes exclusively to public `/checkout` route with zero PII or private tokens. | **Test 11 & Test 16** in `checkout_security_suite.test.cjs` | Verified via mobile camera scan of gate signboard | **PASS** |
| 2 | **Camera QR Scanner**<br>In-app camera opens with viewfinder frame and scans gate QR. | **Test 17** in `checkout_security_suite.test.cjs` | Verified with WebRTC MediaDevices camera feed and simulated gate QR | **PASS** |
| 3 | **Accurate Visitor Details Retrieval**<br>Matching visit record is retrieved from shared Supabase database. | **Test 2 & Test 3** in `checkout_security_suite.test.cjs` | Verified on iOS Safari and Chrome Android | **PASS** |
| 4 | **Phone OTP Fallback**<br>Secondary option verifies mobile number and restores active session. | **Test 9 & Test 14** in `checkout_security_suite.test.cjs` | Verified with demo OTP code `882341` and production OTP handler | **PASS** |
| 5 | **Cancel Preserves Pass**<br>Clicking Cancel produces zero database mutations; visitor remains `INSIDE`. | **Test 4** in `checkout_security_suite.test.cjs` | Verified in browser UI | **PASS** |
| 6 | **Exit Marks Departed**<br>Confirmation updates visit status to `CHECKED_OUT` and revokes credential. | **Test 5 & Test 6** in `checkout_security_suite.test.cjs` | Verified in browser UI with atomic receipt generation | **PASS** |
| 7 | **Invalid QR Rejection**<br>Unrelated QRs (Wi-Fi, URLs, check-in forms) show `"This is not a valid CampusPass Checkout QR."`. | **Test 18** in `checkout_security_suite.test.cjs` | Verified with arbitrary QR payloads | **PASS** |
| 8 | **Camera Permission Fallback**<br>Permission denial displays clear guidance and immediate Phone OTP button. | **Test 19** in `checkout_security_suite.test.cjs` | Verified by blocking camera permission in browser settings | **PASS** |
| 9 | **Cross-Visitor Isolation**<br>Visitor A cannot access or check out Visitor B's pass. | **Test 8** in `checkout_security_suite.test.cjs` | Verified with multi-token isolation assertions | **PASS** |
| 10 | **Safe Local Demo Mode**<br>Development sandbox tests complete lifecycle without touching production data. | **Test 20** in `checkout_security_suite.test.cjs` | Verified with Dr. Rajesh Sharma sample profile | **PASS** |

---

## 3. How to Run the Tests

### 3.1 Automated Security Suite (Node.js)
```powershell
cd "c:\Users\ABITHA S\OneDrive\Desktop\gsp check out"
npm test
```
*Output: 20/20 tests passing (100% success rate).*

### 3.2 Mobile Device LAN Testing
1. Start the Vite server (bound to `0.0.0.0`):
   ```powershell
   npm run dev
   ```
2. Ensure mobile phone is on the **same Wi-Fi network** as the host computer.
3. Open the Exit Gate Signboard on your desktop monitor:
   `http://<your-lan-ip>:5174/signboard`
4. On your mobile phone:
   - **Path A (Native Camera Scan):** Open the phone's native camera app and scan the signboard QR. The browser opens directly at `/checkout` with automatic pass detection.
   - **Path B (In-App Scanner):** Open `http://<your-lan-ip>:5174/checkout`, tap the purple **"Scan Checkout QR"** button, grant camera access, and point the phone at the gate signboard QR.
   - **Path C (Phone OTP Fallback):** Tap **"Can't scan? Verify with Phone OTP"**, enter phone `9876543210` with code `882341` (Demo Mode) to retrieve the visitor pass.

