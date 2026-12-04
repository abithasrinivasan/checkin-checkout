# CampusPass — Intelligent Visitor Management System

**CampusPass** is a responsive visitor management web application engineered for colleges, universities, and institutions.

It features a **leader-assisted group check-in flow**: the team leader uses their own smartphone camera to scan each group member's face. Each member then receives an independent SMS OTP and individual registration link to verify their phone number and grant location access on their personal device.

---

## Key Features

1. **Welcome & QR Registration (Page 1)**
   - Campus gate sign QR code simulator.
   - Distinct choices: **Individual Visitor** vs. **Group Visitor (Leader Flow)**.
   - One-click **"Load 3-Member Test Scenario"** button.

2. **Individual Visitor Registration (Page 2)**
   - Visitor details: name, phone, optional company, purpose, host/department to meet.
   - Live camera face scan and optical detector.
   - Minor consent rule: affirmative institutional/parental authorization for visitors under 18.
   - Instant digital visitor badge with secure QR token.

3. **Group Registration — Team Leader (Page 3)**
   - Organisation/company name, leader name, leader phone, host, and purpose.
   - Dynamic member roster editor with automatic Group ID (`GRP-XXXX-EDU`).
   - Generates individual Visitor IDs for every member.

4. **Live Face Scanning — Main Feature (Page 4)**
   - Team leader operates their phone's camera to scan each group member sequentially.
   - Visual oval scanning guide frame with corner markers and glowing scan beam.
   - Single-face constraint: detects if multiple people are inside the frame.
   - Duplicate face detection: compares perceptual image hashes to prevent assigning the same face to multiple members.
   - Manual security verification bypass for visitors with religious/medical head coverings.
   - Transparent label: *"Face scan demo — identity not verified"*.

5. **Individual Phone OTP Verification (Page 5)**
   - Zero-trust security: the team leader cannot verify on behalf of members.
   - Each member receives their own SMS verification code.
   - Masked phone numbers (`+91 98*** **210`) for privacy.
   - Test OTP preview, copy code, auto-fill demo button, and resend OTP countdown.

6. **Individual GPS Permission Links (Page 6)**
   - Secure, individual one-time links for each member's personal smartphone.
   - Location permission request with live GPS coordinates display (latitude, longitude, accuracy).
   - Clear architectural disclaimer: Web browsers grant active-tab location; continuous background geofencing requires the **CampusPass Companion Android App**.

7. **Group Review & Submission (Page 7)**
   - Comprehensive summary: Group ID, company, leader, total members, face scan status, OTP status, GPS permission status.
   - Member edit, remove, and rescan options.
   - Clear notice: Submitting registration does **not** mark members as inside campus until physical security staff approve entry.

8. **Security Command Center Dashboard (Page 8)**
   - 5 Real-time metrics cards: Total Registered, Currently Inside, Exited, Pending Verification, Active Groups.
   - Live search by name, phone number, or Visitor ID.
   - Filter by group and entry status.
   - Individual security approval button (*"Approve Entry"*).
   - Manual exit recording (*"Record Exit"*).
   - Detailed visitor dossier with GPS coordinates and manual verification bypass.
   - CSV export for security audits.

---

## Technology Stack

- **React 18** with **TypeScript**
- **Vite**
- **Tailwind CSS** (Clean white and dark navy college aesthetic)
- **Browser MediaDevices & Canvas API** for real-time camera scanning and optical face clustering
- **Browser Geolocation API** (`navigator.geolocation`)
- **QRCode.react** for gate checkpoint QR generation
- **Local Storage State Engine** (Pluggable with Firebase Phone Auth & Firestore)

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Development Server
```bash
npm run dev
```

The application will be live at `http://localhost:5173`.

### 3. Production Build
```bash
npm run build
npm run preview
```

---

## 3-Member Test Scenario

You can test the 3-member group flow in two ways:
1. **Interactive Manual Flow**:
   - Click **"Group Visitor Registration"** on the Welcome screen.
   - Complete the roster with 1 leader + 2 members.
   - Step through camera scanning with your webcam/phone camera.
   - Verify OTPs and grant GPS permissions.
2. **1-Click Quick Demo**:
   - Click the **"Load 3-Member Test Scenario"** banner at the top of the page.
   - Automatically seeds 1 team leader (`Dr. Sarah Jenkins`) and 2 members (`Marcus Vance`, `Ananya Sharma`) with separate Visitor IDs (`CPV-2026-LDR01`, `CPV-2026-MBR02`, `CPV-2026-MBR03`), independent OTPs, and GPS permissions.

