# CAMPUSPASS — REA SOURCE-CODE CONNECTION VERIFICATION REPORT

**Date:** 2026-11-11  
**Auditor:** Independent Reverse Engineering & Security Analysis (powered by REA MCP + AST Graph Analysis)  
**Target:** CampusPass Application (`src/` React + TypeScript codebase)  
**Execution Context:** Read-only inspection under strict non-production guidelines  

---

## 1. Executive Summary & REA Toolchain Verification

This independent verification was performed using the Reverse Engineer Anything (REA) toolchain and direct static source-code inspection of the CampusPass frontend and data service architecture.

### 1.1 REA MCP Server Connection Test
- **Tool Executed:** `rea_binary_session`
- **MCP Server State:** Active and responsive
- **Server Capability Profile:**
  - Capability Skill Version: `v49`
  - Registered Tools: 229 tools active
  - Active Binary Session: `open: false` (source-level analysis mode)
  - Engine Version: `rea-agents@6.8.0`
- **Result:** Successfully confirmed bidirectional communication between the agent runtime and the REA MCP server.

### 1.2 REA Source-Tree Graph Analysis
- **Target Path:** `src/` (46 TypeScript/React source files)
- **Engine:** `rea-agents analyze-javascript-application`
- **AST / Graph Generation:** Complete JavaScript Semantic Relationship Graph (JSRG) constructed across all components, hooks, services, and route definitions.

---

## 2. Project Architecture & Structure

```
src/
├── assets/                  # SVG icons and static branding assets
├── components/              # Shared UI design system & visual widgets
│   ├── ui/                  # Button, Card, Badge, Alert, Modal primitives
│   ├── CameraCapture.tsx    # HTML5 webcam stream & snapshot capture
│   ├── FaceScanner.tsx      # Video guide canvas & face detection bounding box
│   ├── ProtectedRoute.tsx   # Role-based route guard for staff console
│   └── QRScanner.tsx        # HTML5 QR code video scanner
├── config/
│   └── constants.ts         # Geofence coordinates, radius, staleness timeouts
├── context/
│   ├── AuthContext.tsx      # Staff authentication, role claims, demo session
│   └── RegistrationContext.tsx # Multi-step visitor registration reducer state
├── pages/                   # Application views and workflow steps
│   ├── HomePage.tsx         # Welcome screen with entry option selectors
│   ├── IndividualRegistrationPage.tsx # Single visitor 4-step registration
│   ├── GroupRegistrationLeaderPage.tsx # Group step 1: delegation details
│   ├── GroupFaceScanningPage.tsx       # Group step 2: member face photos
│   ├── GroupOtpVerificationPage.tsx    # Group step 3: member phone OTP
│   ├── MemberGpsPermissionPage.tsx     # Group step 4: member GPS consent
│   ├── GroupReviewSubmissionPage.tsx   # Group step 5: final review & submit
│   ├── QrCheckoutPage.tsx              # Reception QR self-checkout
│   ├── SecurityDashboardPage.tsx       # Gate officer verification console
│   ├── AdminConsolePage.tsx            # Administrator oversight & logs
│   ├── LoginPage.tsx                   # Security staff login page
│   └── AccessDeniedPage.tsx            # HTTP 403 unauthorized view
├── services/                # Backend adapters & client engines
│   ├── faceDetection.ts     # Optical & skin-cluster face detection heuristic
│   ├── firebase.ts          # Firebase app & Auth initialization
│   ├── firestoreService.ts  # Legacy Firebase Firestore CRUD
│   ├── locationService.ts   # Haversine distance & geofence evaluation
│   ├── migrationService.ts  # Prototype localStorage to Firestore migration
│   ├── smsService.ts        # Client-side demo OTP simulation
│   ├── storage.ts           # LocalStorage prototype data service (StorageService)
│   ├── supabase.ts          # Supabase client initialization & anon key check
│   └── supabaseDataService.ts # Stage S2 Supabase Data Service Adapter
├── types/
│   └── index.ts             # TypeScript interfaces, unions, and data models
└── utils/
    ├── formatters.ts        # Date, time, and currency string formatting
    └── validation.ts        # Input sanitization and format validators
```

---

## 3. Core Module Deep Dive & Verification

### Module A: Authentication & Staff Session Management
- **Primary Source Files:** [`src/context/AuthContext.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx), [`src/components/ProtectedRoute.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/components/ProtectedRoute.tsx)
- **Mechanism:**
  - Production mode authenticates via Firebase Auth (`signInWithEmailAndPassword`) and extracts claims from JWT (`tokenResult.claims.role`).
  - Demo mode fallback stores a simulated session in both `sessionStorage` and `localStorage` under the key `campuspass_staff_session` (8-hour TTL).
- **Verified Findings:**
  1. **Hardcoded Demo Credentials:** Plaintext passwords `'123456'`, `'admin123'`, and `'pass123'` are accepted in demo mode ([`AuthContext.tsx#L337`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx#L337)).
  2. **Role Model Inconsistency:** Frontend defines and checks `GUARD`, `HEAD_SECURITY`, and `SECURITY` ([`AuthContext.tsx#L375`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx#L375), [`ProtectedRoute.tsx#L45`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/components/ProtectedRoute.tsx#L45)), whereas the PostgreSQL Supabase database schema explicitly defines an enum of only `'SECURITY'`, `'ADMIN'`, and `'VISITOR'`.

---

### Module B: Visitor Registration Flow
- **Primary Source Files:** [`src/pages/IndividualRegistrationPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/IndividualRegistrationPage.tsx), [`src/pages/GroupRegistrationLeaderPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupRegistrationLeaderPage.tsx), [`src/pages/GroupReviewSubmissionPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupReviewSubmissionPage.tsx), [`src/context/RegistrationContext.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/RegistrationContext.tsx)
- **Mechanism:**
  - Individual visitors complete a 4-step wizard: Details → Photo Capture → Review → Confirmation with Pass QR.
  - Group delegations register via a Team Leader: Leader Details → Roster Setup → Face Scanning → Member OTPs → GPS Permissions → Review Submission.
- **Verified Findings:**
  1. **Direct LocalStorage Binding:** Both individual and group submission flows invoke `StorageService.saveVisitor()` and `StorageService.saveVisitRecord()` directly in the browser ([`IndividualRegistrationPage.tsx#L200-L201`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/IndividualRegistrationPage.tsx#L200-L201)).
  2. **Client-Generated Insecure Tokens:** Tokens are minted on the client side using pseudo-random formats like `` `token-${Date.now().toString(36)}` `` ([`IndividualRegistrationPage.tsx#L181`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/IndividualRegistrationPage.tsx#L181)), rather than receiving cryptographically signed tokens from the backend.
  3. **Stage S3 Disconnect:** `supabaseDataService.ts` contains completed, secure adapter methods from Stage S2, but **none of the registration UI pages call `supabaseDataService` yet**. The UI remains entirely wired to LocalStorage.

---

### Module C: Phone OTP Verification
- **Primary Source Files:** [`src/services/smsService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts), [`src/pages/GroupOtpVerificationPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupOtpVerificationPage.tsx)
- **Mechanism:**
  - Simulates an SMS OTP gateway entirely within the browser.
  - Dispatches codes into `localStorage` (`campuspass_demo_otps`) with a 10-minute validity and 5-attempt brute-force lockout.
- **Verified Findings:**
  1. **Permanent Master Bypass Code:** The code `'123456'` is hardcoded as an unconditional bypass in `smsService.ts` ([`smsService.ts#L68`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts#L68), [`smsService.ts#L84`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts#L84)). It successfully verifies even when no OTP has been requested.
  2. **Non-Cryptographic Code Generation:** Uses `Math.random()` to generate 6-digit codes (`880000 + Math.floor(Math.random() * 10000)`) ([`smsService.ts#L38-L39`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts#L38-L39)).
  3. **UI Exposes OTPs Directly:** Generated codes are exposed directly on the screen or via the demo autofill button ([`GroupOtpVerificationPage.tsx#L90`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupOtpVerificationPage.tsx#L90), [`GroupOtpVerificationPage.tsx#L147`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupOtpVerificationPage.tsx#L147)).
  4. **No Backend SMS Gateway:** No real SMS provider (Twilio, AWS SNS, MSG91) or Supabase Auth phone provider is integrated.

---

### Module D: Face Detection & Biometric Verification
- **Primary Source Files:** [`src/services/faceDetection.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/faceDetection.ts), [`src/components/FaceScanner.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/components/FaceScanner.tsx), [`src/pages/GroupFaceScanningPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupFaceScanningPage.tsx)
- **Mechanism:**
  - Attempts the experimental Chromium `window.FaceDetector` API.
  - Falls back to an optical canvas heuristic analyzing RGB skin-tone pixel density in the center frame ([`faceDetection.ts#L104-L113`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/faceDetection.ts#L104-L113)).
  - Computes a 64-bit difference hash (dHash) to flag duplicate face scans across members ([`faceDetection.ts#L180-L208`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/faceDetection.ts#L180-L208)).
- **Verified Findings:**
  1. **No Real Biometric Liveness:** Optical skin-cluster detection is susceptible to spoofing using photographs or non-human colored surfaces.
  2. **Unconditional Manual Override:** A "Manual Override" button in the UI immediately sets `faceVerificationStatus: 'manual_override'` with 100% confidence ([`GroupFaceScanningPage.tsx#L93-L106`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupFaceScanningPage.tsx#L93-L106)), allowing uninspected entries without gatekeeper approval.
  3. **Insecure Fallback on Error:** If an image fails to load during hashing, it returns `Math.random().toString()` ([`faceDetection.ts#L205`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/faceDetection.ts#L205)), guaranteeing duplicate checks will always pass.

---

### Module E: GPS, Geofencing & Location Tracking
- **Primary Source Files:** [`src/services/locationService.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/locationService.ts), [`src/pages/MemberGpsPermissionPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/MemberGpsPermissionPage.tsx), [`src/config/constants.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/config/constants.ts)
- **Mechanism:**
  - Browser Geolocation API (`navigator.geolocation.getCurrentPosition` / `watchPosition`).
  - Great-circle distance calculated via Haversine formula against campus coordinates defined in `constants.ts`.
  - Geofence calculation accounts for sensor accuracy radius (uncertainty bubble).
  - Explicit rate limiting (10 seconds) and staleness threshold (5 minutes).
- **Verified Architectural Strengths:**
  1. **No False Background Claims:** Properly acknowledges browser foreground constraints in comments and documentation.
  2. **No Automatic Checkout on GPS:** Adheres strictly to the institutional security rule: departing the geofence generates a security alert (`possibleExitAlert`), but **never automatically checks out** a visitor. Checkouts require explicit QR scan or guard confirmation.

---

### Module F: Checkout & Exit Processing
- **Primary Source Files:** [`src/pages/QrCheckoutPage.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/QrCheckoutPage.tsx), [`src/services/storage.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/storage.ts)
- **Mechanism:**
  - Visitors scan a QR code at reception directing to `/checkout?visitorId=...&token=...`.
  - The page displays active visit duration and allows the visitor to confirm exit.
- **Verified Critical Security Vulnerabilities:**
  1. **Unprotected Route:** `/checkout` is completely public in [`App.tsx#L281`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/App.tsx#L281), wrapped in neither `ProtectedRoute` nor an authentication check.
  2. **Automatic Default Target Selection:** If an attacker visits `/checkout` without query parameters, line 71-74 automatically grabs the first on-campus visitor:
     ```ts
     let targetVisitorId = queryVisitorId;
     if (!targetVisitorId && insideList.length > 0) {
       targetVisitorId = insideList[0].visitor.visitorId;
     }
     ```
  3. **Token Validation Bypass:** When `queryToken` is undefined, `StorageService.selfCheckoutVisitor` only checks the token `if (token && ...)`. Because `token` is `undefined`, the check is bypassed entirely, allowing anyone to check out legitimate visitors.

---

## 4. Module Inter-dependencies & Data Flow Analysis

### 4.1 Current Architectural Flow (LocalStorage Prototype)

```mermaid
flowchart TD
    subgraph UI Layer
        Home[HomePage / Landing]
        IndivReg[IndividualRegistrationPage]
        GroupReg[Group Registration Flow]
        FaceScan[GroupFaceScanningPage]
        OtpVerify[GroupOtpVerificationPage]
        GpsPage[MemberGpsPermissionPage]
        Checkout[QrCheckoutPage]
        Security[SecurityDashboardPage]
    end

    subgraph Client Services
        SmsService[SmsService (Simulated OTP)]
        FaceService[FaceDetectionService (Optical Heuristic)]
        LocService[LocationService (Haversine & Geofence)]
        AuthCtx[AuthContext (Staff Auth & Demo Fallback)]
    end

    subgraph Prototype Data Layer
        Storage[StorageService (LocalStorage API)]
    end

    Home --> IndivReg
    Home --> GroupReg
    GroupReg --> FaceScan
    FaceScan --> FaceService
    FaceScan --> OtpVerify
    OtpVerify --> SmsService
    OtpVerify --> GpsPage
    GpsPage --> LocService
    
    IndivReg --> Storage
    GroupReg --> Storage
    FaceScan --> Storage
    OtpVerify --> Storage
    GpsPage --> Storage
    Checkout --> Storage
    Security --> Storage
    Security --> AuthCtx
```

### 4.2 Target Supabase Architecture & Integration Disconnect

```mermaid
flowchart TD
    subgraph Frontend Pages (Current State: Bound to StorageService)
        Pages[Registration, Checkout & Security Pages]
    end

    subgraph The Gap (Stage S3 Required)
        MissingBinding["MISSING BINDINGS:
        Pages do NOT import or invoke SupabaseDataService.
        All calls route to localStorage StorageService."]
    end

    subgraph Supabase Service Layer (Stage S2 Completed)
        SupabaseAdapter[supabaseDataService.ts]
        SupabaseClient[supabase.ts (Anon Key)]
    end

    subgraph Edge Functions & Database
        EdgeFunctions[Supabase Edge Functions:
        register-visitor, register-group,
        visitor-checkout, record-gps-location,
        verify-visitor-token]
        Postgres[PostgreSQL + RLS + Audit Triggers]
    end

    Pages -.->|Stage S3 Pending| MissingBinding
    MissingBinding -.-> SupabaseAdapter
    SupabaseAdapter --> SupabaseClient
    SupabaseAdapter --> EdgeFunctions
    EdgeFunctions --> Postgres
```

---

## 5. Verified Security Risks & Defect Register

| Vulnerability ID | Severity | File & Location | Description |
|---|---|---|---|
| **V-CHECKOUT-01** | **CRITICAL** | [`src/pages/QrCheckoutPage.tsx#L70-L74`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/QrCheckoutPage.tsx#L70-L74) | **Arbitrary Visitor Checkout:** Unprotected `/checkout` route automatically targets the first visitor currently on campus if parameters are absent, and checks them out without requiring a valid token. |
| **V-OTP-01** | **HIGH** | [`src/services/smsService.ts#L68,L84`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts#L68) | **Universal OTP Master Bypass:** Code `'123456'` permanently bypasses phone verification for any visitor without an OTP having been issued. |
| **V-OTP-02** | **MEDIUM** | [`src/services/smsService.ts#L38-L39`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/smsService.ts#L38-L39) | **Predictable OTP Randomness:** Uses standard `Math.random()` rather than `crypto.getRandomValues()` for OTP generation. |
| **V-AUTH-01** | **HIGH** | [`src/context/AuthContext.tsx#L337`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx#L337) | **Hardcoded Staff Passwords:** Demo authentication accepts static passwords (`123456`, `admin123`, `pass123`) and seeds administrative roles in the browser. |
| **V-AUTH-02** | **MEDIUM** | [`src/types/index.ts#L72`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/types/index.ts#L72) vs SQL Schema | **Role Schema Divergence:** Frontend uses `GUARD`, `HEAD_SECURITY`, `SECURITY`, `ADMIN`. Supabase PostgreSQL database enum defines only `SECURITY`, `ADMIN`, `VISITOR`. |
| **V-FACE-01** | **MEDIUM** | [`src/services/faceDetection.ts#L104`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/faceDetection.ts#L104), [`GroupFaceScanningPage.tsx#L93`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/pages/GroupFaceScanningPage.tsx#L93) | **Client-Side Biometric Heuristic & Override:** Face detection relies on skin-pixel RGB ratios with no liveness detection, and has an unauthenticated "Manual Override" button. |
| **V-ARCH-01** | **CRITICAL** | Entire `src/pages/` Layer | **Backend Disconnection (Stage S3 Pending):** The UI is 100% reliant on `StorageService` (LocalStorage). The Stage S2 Supabase adapter and Edge Functions are never called by any user-facing page. |

---

## 6. Separation of Verified Findings vs Assumptions

### Verified Findings (Confirmed by Direct Code Inspection)
1. The REA MCP server is functioning and connected, with 229 tools registered.
2. The entire frontend is currently a client-side prototype persisting state into `localStorage`.
3. `src/services/supabaseDataService.ts` contains completed, secure adapter methods from Stage S2, but **no frontend page currently imports it**.
4. The master OTP bypass `'123456'` is active in code.
5. The `/checkout` route lacks authorization guards and auto-selects active visitors.
6. Role names between frontend TypeScript definitions and PostgreSQL database schema diverge.

### Assumptions / Non-Production Constraints
1. **Production SMS Gateway:** It is assumed that production deployment will replace `smsService.ts` with a secure server-side SMS provider (e.g. Twilio, MSG91, or Supabase Auth SMS).
2. **Production Biometrics:** It is assumed that production face verification will use server-side biometric vector embeddings rather than the in-browser canvas RGB heuristic.
3. **Database Environment:** All testing and verification was performed strictly in non-production local mode without modifying remote cloud databases or staging instances.

---

## 7. Readiness for Stage S3 (Frontend UI Integration)

Stage S2 and S2.3.2 security remediation are complete and verified in the adapter layer. The application is now ready to begin **Stage S3 (Frontend UI Integration)** to replace direct `StorageService` calls with `SupabaseDataService`, subject to the user's explicit instruction.

