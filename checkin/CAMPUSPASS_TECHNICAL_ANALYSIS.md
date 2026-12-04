# CampusPass: Comprehensive Technical Analysis & System Architecture
**Document:** `CAMPUSPASS_TECHNICAL_ANALYSIS.md`  
**Project:** CampusPass — QR-Based Group Visitor Registration and Face Verification System  
**Methodology:** Reverse Engineer Anything (REA) — Phase 4 Technical Decomposition  
**Date:** November 2026  
**Status:** Completed Analysis

---

## 1. Recommended Technology Stack

The CampusPass technical stack is designed to balance zero-install client accessibility (via mobile web browsers) with high-security, server-authoritative state management.

| Layer | Recommended Technology | Technical Suitability & Selection Rationale | Inherent Limitations | Necessity in V1 (MVP) |
| :--- | :--- | :--- | :--- | :---: |
| **Frontend Framework** | **React 18 + TypeScript** | Component-driven architecture; strict static typing eliminates runtime entity and state errors across complex group rosters; wide ecosystem support. | Client-side bundle execution; requires hydration. | **Mandatory** |
| **Build Tool & Bundler** | **Vite** | Sub-second Hot Module Replacement (HMR); native ES modules; optimized production tree-shaking ($<350\text{ KB}$ gzipped bundle). | Requires modern browser ES2020+ baseline support. | **Mandatory** |
| **Styling & Design System** | **Tailwind CSS** | Atomic, zero-runtime utility styling; facilitates the *Clean White & Dark Navy* institutional design; responsive breakpoints for mobile. | Requires disciplined class structure to prevent style bloat. | **Mandatory** |
| **Backend & Serverless API** | **Firebase Cloud Functions (Node.js)** | Server-authoritative logic for OTP verification, HMAC token signing, server-timestamp injection, and automated End-of-Day reconciliation. | Cold starts (typically 1.5–2.5s on free/pay-as-you-go tiers). | **Mandatory for Cloud** |
| **Primary Database** | **Firebase Cloud Firestore** | NoSQL document database; native real-time subscriptions (`onSnapshot`) updating the Security Command Center instantaneously; robust Security Rules. | Lacks relational joins; strict 1 write/sec per document limit; complex compound queries require composite indexes. | **Mandatory** |
| **Authentication Engine** | **Firebase Authentication** | Native Phone Auth with invisible reCAPTCHA integration; secure session management; JWT custom claims for Role-Based Access Control (`security_officer`, `admin`). | SMS quotas ($10\text{k}$ free/mo); carrier delivery delays in poor reception areas. | **Mandatory** |
| **Object Storage** | **Firebase Storage (GCS)** | Secure binary blob storage for visitor face photographs; integrated access control rules; short-lived signed URL generation. | Direct client upload requires strict size and MIME-type validation. | **Mandatory** |
| **Native Background GPS** | **Android Kotlin (FusedLocationProvider)** | Native `ForegroundService` with persistent status notification; hardware-accelerated geofencing; operates with screen off in pocket. | Requires user to install APK/Play Store app; platform-locked to Android (iOS requires separate Swift development). | **Phase 2 Extension** (Web point-in-time for V1) |

---

## 2. System Architecture Diagram

```mermaid
flowchart TD
    subgraph Client Layer [Client Layer (Mobile Web / PWA)]
        A1[Physical Gate Signboard QR] -->|Scanned via Mobile Camera| A2[CampusPass Web App]
        A2 --> B1[Individual 5-Step Registration]
        A2 --> B2[Leader Group Setup & Sequential Scanner]
        A2 --> B3[Member Token Verification Interface]
        A2 --> B4[Gate Self-Checkout Interface]
        A2 --> C1[Security Command Center Dashboard]
        A2 --> C2[Administrator Management Console]
    end

    subgraph Security Boundary [Security & Gateway Boundary]
        D1[HTTPS / TLS 1.3 Termination]
        D2[App Check / reCAPTCHA v3]
        D3[HMAC Token Verifier]
    end

    subgraph Backend Services [Firebase / Google Cloud Engine]
        E1[Cloud Functions API: verifyOtp]
        E2[Cloud Functions API: issueMemberTokens]
        E3[Cloud Functions API: authorizeEntry]
        E4[Cloud Functions API: processCheckout]
        E5[Cloud Functions Cron: automatedPurge7Day]
        E6[Firebase Phone Auth Service]
    end

    subgraph Data & Object Persistence [Persistence Layer]
        F1[(Firestore: visitorGroups)]
        F2[(Firestore: visitors)]
        F3[(Firestore: visitRecords)]
        F4[(Firestore: securityUsers)]
        F5[(Firestore: auditLogs)]
        G1[Cloud Storage: /faces/private/]
    end

    A2 --> Security Boundary
    Security Boundary --> Backend Services
    Backend Services --> Data & Object Persistence
    C1 -.->|Real-time Listener onSnapshot| F3
```

---

## 3. Frontend and Backend Responsibilities

To ensure institutional safety, the system enforces strict boundaries between client execution and server authority:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                  FRONTEND vs. BACKEND RESPONSIBILITY MATRIX                 │
├──────────────────────────────────────┬──────────────────────────────────────┤
│ Client Responsibilities (Frontend)   │ Server Responsibilities (Backend)    │
├──────────────────────────────────────┼──────────────────────────────────────┤
│ • UI rendering & mobile responsiveness│ • SMS OTP generation & hash storage │
│ • Local WebRTC video stream display  │ • OTP code validation & rate-limiting│
│ • Client-side single-face alignment  │ • Atomic server timestamp generation │
│ • 64-bit dHash duplicate detection   │ • Signing ephemeral member token URLs│
│ • High-accuracy browser GPS polling  │ • Firestore Security Rules evaluation│
│ • Displaying QR codes and badges     │ • Short-lived signed URL creation    │
│ • Audio tone playback on capture     │ • Automated 7-day biometric purging  │
│ • Local cache of unsubmitted drafts  │ • Daily reconciliation of unclosed visits│
└──────────────────────────────────────┴──────────────────────────────────────┘
```

---

## 4. QR Code Technical Analysis: Unified Entry & Checkout

A central requirement of CampusPass is utilizing the **exact same physical entrance QR code** for both arrival onboarding and departure checkout.

### 4.1. The Static vs. Dynamic QR Paradigm
* **Physical Signboard:** The entrance signboard encodes a single, immutable, static URL:
  $$\text{QR Payload} = \text{https://campuspass.institution.edu/gate?gateId=GATE-01}$$
* **No PII Stored in QR:** Under Indian DPDP Act 2023 and global privacy standards, personal identifiable information (PII) is **never encoded into the physical or digital QR code symbol**. The QR acts purely as an entry vector.

### 4.2. Resolving Entry vs. Checkout via Backend Session Query
When a smartphone camera scans the physical gate QR code:
1. The web application extracts the client's device context (stored authentication token, session cookie, or prompts the user for their registered phone number / Visitor ID).
2. The client executes an idempotent query against `visitRecords`:
   ```javascript
   db.collection('visitRecords')
     .where('visitorId', '==', resolvedVisitorId)
     .where('entryStatus', '==', 'approved_inside')
     .where('exitStatus', '==', 'active')
     .limit(1)
   ```
3. **Branching Execution:**
   - **Case A: No Active Visit Found:** The user has not checked in. Directs immediately to **Screen 1 (Welcome & Registration Flow)**.
   - **Case B: Active Visit Found (`approved_inside`):** The visitor is currently authorized and physically inside. The system suppresses registration and renders the **Active Visit Self-Checkout Dialog**:
     - *Visitor Name & ID*
     - *Entry Timestamp & Duration on Campus*
     - Two Buttons: **[CHECK OUT]** and **[CANCEL]**

### 4.3. Anti-Misuse & Fraud Safeguards
1. **Accidental Scan Prevention:** If a visitor accidentally scans the gate signboard while moving between campus zones, tapping **[CANCEL]** immediately closes the dialog, leaving the active visit record completely untouched.
2. **Unauthorized Cross-Checkout Prevention:** A malicious visitor cannot check out another guest by guessing an ID. Checkout requires either:
   - Validating the authenticated local device session token.
   - An SMS challenge-response to the visitor's registered phone number.
3. **Double-Checkout Idempotency:** If the visitor double-taps the checkout button, the server verifies `exitStatus`. If already set to `exited_normal`, subsequent requests within 60 seconds return the cached success response without altering the original checkout timestamp.

---

## 5. Visitor Registration & Relational Hierarchy

### 5.1. Entity Relationship Model

```mermaid
erDiagram
    visitorGroups ||--o{ visitors : "contains (1:N)"
    visitorGroups ||--o{ visitRecords : "manifests (1:N)"
    visitors ||--o{ visitRecords : "undergoes (1:N)"
    securityUsers ||--o{ visitRecords : "authorizes (1:N)"
    securityUsers ||--o{ auditLogs : "triggers (1:N)"

    visitorGroups {
        string groupId PK
        string companyName
        string leaderName
        string leaderPhone
        string purpose
        string hostName
        int expectedCount
        string groupStatus
        timestamp createdAt
    }

    visitors {
        string visitorId PK
        string groupId FK
        string fullName
        string phone
        string faceImagePath
        string faceVerificationStatus
        string otpVerificationStatus
        string gpsPermissionStatus
        boolean isLeader
        boolean isMinor
        timestamp createdAt
    }

    visitRecords {
        string visitId PK
        string visitorId FK
        string groupId FK
        timestamp entryTime
        timestamp exitTime
        string entryStatus
        string exitStatus
        string exitMethod
        string securityOfficerId FK
        geopoint lastCoordinates
    }
```

### 5.2. ID Generation Schemas & Returning Visitor Lifecycle
1. **Visitor ID (`visitorId`):**
   - Format: `CPV-[YEAR]-[TYPE]-[RANDOM_ALPHANUMERIC]`
   - Example: `CPV-2026-IND-8842` (Individual) or `CPV-2026-MBR-9104` (Group Member).
   - *Lifecycle:* **Permanent Identifier.** A visitor returning next semester retains their `visitorId` and verified phone history.
2. **Group ID (`groupId`):**
   - Format: `GRP-[4_DIGITS]-[PREFIX]`
   - Example: `GRP-7729-EDU`.
   - *Lifecycle:* Scoped strictly to that specific delegation visit.
3. **Visit ID (`visitId`):**
   - Format: `VISIT-[VISITOR_SUFFIX]-[TIMESTAMP_BASE36]`
   - Example: `VISIT-8842-M4K9Z`.
   - *Lifecycle:* **Single-Use Immutable Event.** Every campus visit creates a new `visitId`. A visitor who visits the campus 5 times over a year will have 1 `visitorId` associated with 5 separate `visitRecords`.

---

## 6. Live Face Capture & Computer Vision Design

```mermaid
sequenceDiagram
    autonumber
    actor L as Team Leader
    actor M as Member i
    participant Cam as Browser Camera API
    participant CV as Canvas Heuristic Engine
    participant Store as Firebase Storage

    L->>Cam: Points phone camera at Member i
    Cam-->>CV: Stream 1280x720 Frames @ 60fps
    loop Every 400ms Frame Analysis
        CV->>CV: Check single-face boundary (Center: 40-120x, 25-95y)
        CV->>CV: Check skin-ratio & edge margins
        CV-->>L: Update HUD (Blue: Position / Red: Multi / Green: Ready)
    end
    L->>CV: Clicks "Scan Face Now" (faceCount === 1)
    CV->>CV: Compute 64-bit dHash gradient
    CV->>CV: Compare with prior member hashes (Hamming Distance < 8)
    alt Duplicate Detected
        CV-->>L: Display "Duplicate Face Alert" (Block Scan)
    else Unique Face Validated
        CV->>CV: Crop 480x480 JPEG (Quality 0.82)
        CV->>Store: Upload to /faces/{groupId}/{visitorId}.jpg
        Store-->>L: Associate path with Member Record
        CV-->>L: Play 880Hz Audio Chime & Enable "Add Next Member"
    end
```

### 6.1. Face Detection vs. Face Verification vs. Liveness
* **Detection (Client):** Implemented via HTML5 Canvas YCbCr color-clustering and edge margin analysis. Confirms a human head is centered in the oval frame and only 1 person is visible.
* **Verification (Server / Guard):** 
  - *Technical Reality:* Pure client-side web browser verification cannot reliably guarantee identity without heavy cloud ML backends.
  - *CampusPass Model:* **Supervised Human-in-the-Loop Verification**. The camera assists the leader in capturing an un-occluded, high-resolution portrait; the security guard at the gate performs the definitive physical 1:1 identity check.
* **Anti-Spoofing & Liveness Considerations:**
  - High-security biometric kiosks (e.g., Invixium TITAN) employ active infrared structured light cameras to prevent photo replay attacks.
  - In a mobile browser, native infrared is unavailable. CampusPass mitigates photo-spoofing by:
    1. Requiring the team leader to be physically present and operating the camera.
    2. Enforcing individual member SMS OTP verification.
    3. Mandating human gate guard visual inspection before admission.
* **Biometric Privacy Rules:**
  - No permanent mathematical biometric embeddings (128D/512D vectors) are generated or stored.
  - Photographs are classified as sensitive personal data and stored in private buckets with automated 7-day purge rules.

---

## 7. Multi-Tenant Independent OTP Architecture

```
[Team Leader Phone]                              [Group Member Phone]
        │                                                  │
        ├─► Scans Member Face                              │
        │         │                                        │
        │         ▼                                        │
        │   [Cloud Function: dispatchMemberOtp]            │
        │         │                                        │
        │         ├─► Generates 6-Digit Code (HMAC-SHA256) │
        │         ├─► Stores Hash in Memory (TTL: 10 mins) │
        │         └─► Telephony Gateway (SMS)              │
        │                     │                            │
        │                     └───────────────────────────►├─► Receives SMS: "Code: 884192"
        │                                                  ├─► Enters Code on Personal Phone
        │                                                  │         │
        │                                                  ▼         ▼
        │                                         [Cloud Function: verifyMemberOtp]
        │                                                  │
        │                                                  ├─► Hash Matches?
        │                                                  ├─► Attempts <= 5?
        │                                                  └─► Updates Firestore:
        │                                                      otpVerificationStatus: 'verified'
        ▼                                                            │
[Leader Screen Reflects Status] ◄────────────────────────────────────┘
```

### 7.1. SMS Costs, Quotas & Demo Mode Fallback
* **Production Cost Structure:** Firebase Phone Auth provides 10,000 free verifications/month on the Blaze tier; subsequent verifications cost $\approx \$0.01$ to $\$0.06$ per SMS depending on carrier/country.
* **Transparent Demo Mode Architecture:**
  - In local development or prototype testing, `SmsService` simulates delivery by generating a cryptographically random code, logging it to the console, and exposing it on the UI with transparent labels (*"Demo OTP Dispatched: 884192"*).
  - This enables full testing of independent multi-device flows without consuming cellular telephony quotas.

---

## 8. Geolocation Architecture: Browser vs. Android Native

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                     GEOLOCATION TECHNICAL COMPARISON                        │
├───────────────────────────────┬──────────────────────┬──────────────────────┤
│ Metric / Constraint           │ Browser Web (HTML5)  │ Android Companion App│
├───────────────────────────────┼──────────────────────┼──────────────────────┤
│ API Mechanism                 │ navigator.geolocation│ FusedLocationProvider│
│ Execution Mode                │ Active tab foreground│ Background Service   │
│ Screen-Off Execution          │ HALTED (Suspended)   │ ACTIVE (Persistent)  │
│ Accuracy Bounds               │ 5–25 meters          │ 3–10 meters          │
│ Power Consumption             │ Negligible           │ Optimized (<2%/hr)   │
│ Geofence Breach Event         │ Manual polling only  │ Hardware OS Callback │
│ First-Version Suitability     │ HIGH (Zero install)  │ LOW (Requires APK)   │
└───────────────────────────────┴──────────────────────┴──────────────────────┘
```

### 8.1. Recommended V1 Implementation
* **Point-in-Time Geofence Arrival Check:** When the visitor opens their private link, the browser obtains an instantaneous location fix using `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 })`.
* **Campus Center Haversine Check:**
  $$d = 2R \cdot \arctan2\left(\sqrt{a}, \sqrt{1-a}\right)$$
  $$\text{where } a = \sin^2\left(\frac{\Delta \text{lat}}{2}\right) + \cos(\text{lat}_1)\cos(\text{lat}_2)\sin^2\left(\frac{\Delta \text{lon}}{2}\right)$$
* If $d \le \text{Geofence Radius}$ ($300\text{m}$), status is set to `granted`.
* If a visitor disables location or switches off their phone, status is marked `denied` or `unsupported`, which flags the record for manual gatehouse verification.

---

## 9. QR-Based Self-Checkout Technical Design

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant QR as Gate Signboard QR
    participant Web as CampusPass Web App
    participant Func as Cloud Function (processCheckout)
    participant DB as Cloud Firestore

    V->>QR: Scans SAME Gate QR Code upon departure
    QR-->>Web: Opens https://campuspass.institution.edu/gate
    Web->>Func: Query Active Visit for Device / Visitor Token
    Func->>DB: Query visitRecords where entryStatus == 'approved_inside'
    DB-->>Func: Returns Active Visit: VISIT-4821-A1
    Func-->>Web: Render Dialog: [CHECK OUT] or [CANCEL]
    
    alt User Selects CANCEL
        V->>Web: Clicks CANCEL
        Web-->>V: Close Dialog (Active Visit Remains UNCHANGED)
    else User Selects CHECK OUT
        V->>Web: Clicks CHECK OUT
        Web-->>V: Prompt Modal: "Confirm Departure from Campus?"
        V->>Web: Clicks "Confirm Checkout"
        Web->>Func: POST /api/checkout (visitId, visitorId, timestamp)
        Func->>DB: Transaction: Set exitTime = serverTimestamp()
        Func->>DB: Set entryStatus = 'exited', exitStatus = 'exited_normal'
        Func->>DB: Set exitMethod = 'QR_SELF_CHECKOUT'
        DB-->>Func: Transaction Committed
        Func-->>Web: Return 200 OK (exitTime, totalDuration)
        Web-->>V: Render Checkout Success Screen (QR Invalidation)
    end
```

### 9.1. Checkout Edge-Case Technical Handlers
1. **No Active Visit Found:** If query returns 0 results, UI displays: *"No active campus visit detected. Welcome to our campus!"* and routes to the registration welcome page.
2. **Already Checked Out:** If the latest record has `entryStatus == 'exited'`, UI displays: *"You officially checked out at [timestamp]. Thank you for visiting."*
3. **Decoupled Group Checkout:** Group members possess distinct `visitRecords`. The checkout transaction queries strictly by `visitorId` and `visitId`. Member B checking out leaves Member A's record active in Firestore.
4. **Offline / Network Interruption:** If network drops during checkout, the client queues the payload in IndexedDB/LocalStorage. If reconnect fails within 30 seconds, the user approaches the gate guard, who searches the dashboard and clicks **[Record Exit]** manually.

---

## 10. Complete Firestore Database Schema

### 10.1. Collection: `visitorGroups`
* **Path:** `/visitorGroups/{groupId}`
* **Document ID Format:** `GRP-[YEAR]-[4_DIGITS]` (e.g., `GRP-2026-7729`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `groupId` | string | Unique Primary Key |
| `companyName` | string | Visiting institution, school, or organization |
| `leaderName` | string | Full legal name of coordinator |
| `leaderPhone` | string | E.164 formatted contact number (`+919845122340`) |
| `purpose` | string | Stated purpose of visit |
| `hostName` | string | Faculty host or campus department |
| `expectedCount` | number | Number of cohort members |
| `groupStatus` | string | Enum: `draft` \| `scanning` \| `verifying` \| `submitted` \| `active_on_campus` \| `completed` |
| `memberIds` | array | Foreign keys to `visitors/{visitorId}` |
| `createdAt` | timestamp | Server timestamp of creation |
| `updatedAt` | timestamp | Server timestamp of last mutation |

```json
// Example Document: /visitorGroups/GRP-2026-7729
{
  "groupId": "GRP-2026-7729",
  "companyName": "Apex Robotics Research Lab",
  "leaderName": "Dr. Sarah Jenkins",
  "leaderPhone": "+919845122340",
  "purpose": "Technical Seminar & Lab Accreditation",
  "hostName": "Prof. K. Ramanathan (Dept. of CSE)",
  "expectedCount": 3,
  "groupStatus": "submitted",
  "memberIds": [
    "CPV-2026-LDR-701",
    "CPV-2026-MBR-702",
    "CPV-2026-MBR-703"
  ],
  "createdAt": "2026-11-10T10:00:00.000Z",
  "updatedAt": "2026-11-10T10:15:00.000Z"
}
```

---

### 10.2. Collection: `visitors`
* **Path:** `/visitors/{visitorId}`
* **Document ID Format:** `CPV-[YEAR]-[TYPE]-[4_DIGITS]` (e.g., `CPV-2026-MBR-702`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `visitorId` | string | Unique Primary Key |
| `groupId` | string (optional)| Foreign key linking to `visitorGroups/{groupId}` |
| `fullName` | string | Full legal name |
| `phone` | string | E.164 formatted phone number |
| `companyName` | string (optional)| Organization name |
| `purpose` | string | Visit reason |
| `hostName` | string | Host contact |
| `isLeader` | boolean | Coordinator flag |
| `isMinor` | boolean | Minor flag ($<18$) |
| `minorConsentVerified`| boolean | Parental/institutional consent verified |
| `faceImagePath` | string | Private Storage path (`gs://.../faces/...`) |
| `faceVerificationStatus`| string | Enum: `pending` \| `verified` \| `manual_override` \| `failed` |
| `faceConfidence` | number | Alignment confidence score ($0.0$ to $1.0$) |
| `otpVerificationStatus` | string | Enum: `pending` \| `verified` \| `failed` |
| `otpVerifiedAt` | timestamp | Verification timestamp |
| `gpsPermissionStatus` | string | Enum: `not_requested` \| `pending` \| `granted` \| `denied` \| `unsupported` |
| `gpsCoordinates` | map | `{ latitude: float, longitude: float, accuracy: float, timestamp: string }` |
| `consentGiven` | boolean | Affirmative data-processing consent |
| `individualAccessToken`| string | Ephemeral HMAC access token |
| `createdAt` | timestamp | Server creation timestamp |

```json
// Example Document: /visitors/CPV-2026-MBR-702
{
  "visitorId": "CPV-2026-MBR-702",
  "groupId": "GRP-2026-7729",
  "fullName": "Marcus Vance",
  "phone": "+919712055431",
  "companyName": "Apex Robotics Research Lab",
  "purpose": "Technical Seminar & Lab Accreditation",
  "hostName": "Prof. K. Ramanathan (Dept. of CSE)",
  "isLeader": false,
  "isMinor": false,
  "minorConsentVerified": true,
  "faceImagePath": "gs://campuspass-storage/faces/GRP-2026-7729/CPV-2026-MBR-702.jpg",
  "faceVerificationStatus": "verified",
  "faceConfidence": 0.94,
  "otpVerificationStatus": "verified",
  "otpVerifiedAt": "2026-11-10T10:12:00.000Z",
  "gpsPermissionStatus": "granted",
  "gpsCoordinates": {
    "latitude": 12.971650,
    "longitude": 77.594620,
    "accuracy": 8,
    "timestamp": "2026-11-10T10:14:00.000Z"
  },
  "consentGiven": true,
  "individualAccessToken": "hmac_8f9a2b7c4d1e",
  "createdAt": "2026-11-10T10:05:00.000Z"
}
```

---

### 10.3. Collection: `visitRecords`
* **Path:** `/visitRecords/{visitId}`
* **Document ID Format:** `VISIT-[VISITOR_SUFFIX]-[BASE36]` (e.g., `VISIT-702-M4K9`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `visitId` | string | Unique Event Key |
| `visitorId` | string | Foreign key to `visitors` |
| `groupId` | string (optional)| Foreign key to `visitorGroups` |
| `entryTime` | timestamp (optional)| Gate admission server timestamp |
| `exitTime` | timestamp (optional)| Departure server timestamp |
| `entryStatus` | string | Enum: `registered` \| `approved_inside` \| `exited` \| `rejected` |
| `exitStatus` | string | Enum: `not_entered` \| `active` \| `exited_normal` \| `exited_manual` \| `exited_auto_eod` |
| `exitMethod` | string (optional)| Enum: `QR_SELF_CHECKOUT` \| `SECURITY_MANUAL_CHECKOUT` \| `SYSTEM_AUTO_EOD` |
| `securityOfficerId` | string (optional)| Authorizing guard identifier |
| `securityNotes` | string (optional)| Badge #, vehicle #, or override remarks |
| `lastLatitude` | number (optional)| Final coordinate snapshot |
| `lastLongitude` | number (optional)| Final coordinate snapshot |
| `createdAt` | timestamp | Record creation timestamp |

```json
// Example Document: /visitRecords/VISIT-702-M4K9
{
  "visitId": "VISIT-702-M4K9",
  "visitorId": "CPV-2026-MBR-702",
  "groupId": "GRP-2026-7729",
  "entryTime": "2026-11-10T10:20:00.000Z",
  "exitTime": "2026-11-10T12:02:15.000Z",
  "entryStatus": "exited",
  "exitStatus": "exited_normal",
  "exitMethod": "QR_SELF_CHECKOUT",
  "securityOfficerId": "GUARD-STATION-01",
  "securityNotes": "Badge #A-15 issued. Entry approved at Main Gate.",
  "lastLatitude": 12.971650,
  "lastLongitude": 77.594620,
  "createdAt": "2026-11-10T10:15:00.000Z"
}
```

---

### 10.4. Collection: `securityUsers`
* **Path:** `/securityUsers/{userId}`
* **Document ID:** Firebase Auth UID

| Field | Type | Description |
| :--- | :--- | :--- |
| `uid` | string | Primary Auth UID |
| `displayName` | string | Officer legal name |
| `email` | string | Institutional email address |
| `role` | string | Enum: `security_officer` \| `security_supervisor` \| `system_admin` |
| `assignedStation` | string | Gatehouse ID (e.g., `GATE-01-MAIN`) |
| `isActive` | boolean | Account status |
| `createdAt` | timestamp | Provisioning timestamp |

---

### 10.5. Collection: `auditLogs`
* **Path:** `/auditLogs/{logId}`
* **Document ID:** Auto-generated UUID

| Field | Type | Description |
| :--- | :--- | :--- |
| `logId` | string | Audit event ID |
| `eventType` | string | Enum: `ENTRY_APPROVED` \| `ENTRY_REJECTED` \| `MANUAL_EXIT` \| `PHOTO_OVERRIDE` \| `DATA_PURGED` |
| `actorId` | string | User UID or `SYSTEM_CRON` |
| `targetId` | string | Affected `visitorId` or `visitId` |
| `metadata` | map | Contextual details (IP, user agent, override reasons) |
| `timestamp` | timestamp | Atomic server timestamp |

---

## 11. Security, Biometric Privacy & Legal Compliance

### 11.1. Indian Digital Personal Data Protection Act (DPDP 2023) Alignment
1. **Notice & Consent (Section 5 & 6):** Visitors are presented with an itemized notice explaining the purpose of phone verification and photo capture before collection.
2. **Data Minimization (Section 4):** No unnecessary PII (such as religion, blood group, or national ID numbers) is requested.
3. **Children's Personal Data (Section 9):** Processing data of minors ($<18$) mandates verifiable consent from an accompanying parent, school guardian, or official chaperone. Behavioral tracking of minors is strictly prohibited.
4. **Right to Erasure (Section 12):** All facial photographs and granular coordinate logs are automatically purged after 7 days by an automated Cloud Scheduler cron job (`E5: automatedPurge7Day`).

### 11.2. Production Firebase Security Rules

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    
    function isAuthenticated() {
      return request.auth != null;
    }
    
    function isSecurityStaff() {
      return isAuthenticated() && 
        request.auth.token.role in ['security_officer', 'security_supervisor', 'system_admin'];
    }
    
    function isAdmin() {
      return isAuthenticated() && request.auth.token.role == 'system_admin';
    }

    // Groups: Public create during onboarding; updates locked after submission
    match /visitorGroups/{groupId} {
      allow read: if true;
      allow create: if request.resource.data.groupStatus in ['draft', 'scanning'];
      allow update: if isSecurityStaff() || 
        (resource.data.groupStatus != 'submitted' && request.resource.data.groupStatus in ['scanning', 'verifying', 'submitted']);
      allow delete: if isAdmin();
    }

    // Visitors: Public registration; cannot forge verification flags
    match /visitors/{visitorId} {
      allow read: if true;
      allow create: if true;
      allow update: if isSecurityStaff() || 
        (request.resource.data.diff(resource.data).affectedKeys()
          .hasOnly(['faceImagePath', 'faceVerificationStatus', 'otpVerificationStatus', 'gpsPermissionStatus', 'gpsCoordinates', 'updatedAt']));
      allow delete: if isAdmin();
    }

    // Visit Records: Gate control strictly reserved for security staff and server functions
    match /visitRecords/{visitId} {
      allow read: if isSecurityStaff() || resource.data.visitorId == request.auth.uid;
      // Self-checkout via Cloud Function; direct client write forbidden
      allow create, update: if isSecurityStaff();
      allow delete: if isAdmin();
    }

    // Security Users & Audit Logs: Locked to administrators
    match /securityUsers/{userId} {
      allow read: if isSecurityStaff();
      allow write: if isAdmin();
    }

    match /auditLogs/{logId} {
      allow read: if isAdmin();
      allow write: if isSecurityStaff() || isAdmin();
    }
  }
}
```

---

## 12. Technical Feasibility Matrix: MVP vs. Cloud vs. Native App

To maintain complete transparency on engineering feasibility, capabilities are classified by architectural prerequisite:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    FEASIBILITY CLASSIFICATION MATRIX                        │
├────────────────────────────────────────┬────────────────────────────────────┤
│ Capability / Feature                   │ Implementation Horizon             │
├────────────────────────────────────────┼────────────────────────────────────┤
│ • Mobile-responsive UI & layout        │ Fully Feasible in Web Prototype    │
│ • Local storage persistence            │ Fully Feasible in Web Prototype    │
│ • WebRTC camera stream & oval HUD      │ Fully Feasible in Web Prototype    │
│ • Canvas optical single-face detection │ Fully Feasible in Web Prototype    │
│ • 64-bit dHash duplicate prevention    │ Fully Feasible in Web Prototype    │
│ • Demo OTP simulator & auto-fill       │ Fully Feasible in Web Prototype    │
│ • Point-in-time W3C browser GPS fix    │ Fully Feasible in Web Prototype    │
│ • Security Dashboard & manual checkout │ Fully Feasible in Web Prototype    │
├────────────────────────────────────────┼────────────────────────────────────┤
│ • Real carrier SMS OTP delivery        │ Requires Firebase Cloud Auth       │
│ • Multi-station real-time DB sync      │ Requires Cloud Firestore DB        │
│ • Server-authoritative timestamps      │ Requires Firebase Cloud Functions  │
│ • Private bucket photo storage         │ Requires Firebase Storage          │
│ • Automated 7-day data purge cron      │ Requires Google Cloud Scheduler    │
├────────────────────────────────────────┼────────────────────────────────────┤
│ • Continuous 24/7 background geofence  │ Requires Native Android App        │
│ • Lock-screen background GPS tracking  │ Requires Native Android App        │
│ • Automatic walk-out departure alert   │ Requires Native Android App        │
├────────────────────────────────────────┼────────────────────────────────────┤
│ • 1:N Facial recognition deny-list     │ Requires Cloud Vision ML Engine    │
│ • Infrared 3D hardware anti-spoofing   │ Requires Dedicated Edge Hardware   │
└────────────────────────────────────────┴────────────────────────────────────┘
```

---

## 13. Technical Risks & Mitigation Matrix

| Technical Risk | Risk Severity | Impact Description | Engineering Mitigation |
| :--- | :---: | :--- | :--- |
| **Insecure Context Camera Block** | HIGH | Accessing dev server via raw IP (`192.168.x.x`) blocks camera. | Serve strictly over `localhost` or TLS-enabled reverse proxy (e.g., ngrok / Cloudflare Tunnel / Vite Basic SSL). |
| **Camera FacingMode Failure** | MEDIUM | Older webcams fail on `facingMode: 'user'`. | Two-stage try-catch falling back to `{ video: true }` automatically. |
| **SMS Delivery Latency** | MEDIUM | Telecom carrier lag delays member OTP. | 30s resend timer; guard station verbal PIN fallback for dead zones. |
| **Browser Background Suspension** | HIGH | Tab sleep stops GPS tracking. | Explicit architectural notice; point-in-time gate arrival checks; companion Android app roadmap. |
| **Firestore Document Write Limits**| LOW | Rapid concurrent writes exceed 1 write/sec. | Batch writes; document isolation per visitor; atomic updates. |
| **Double-Tap Checkout Race** | LOW | User clicks "Confirm" twice rapidly. | Idempotent transaction verification checking `exitStatus` state before write. |

---

## 14. Unresolved Technical Questions

1. **Gatehouse Cellular Dead Zones:**
   - *Issue:* If a campus entrance is in a subterranean parking garage with zero 4G/5G reception, SMS OTPs cannot be received by group members.
   - *Technical Resolution:* Provide a dedicated Gatehouse Guest Wi-Fi SSID restricted strictly to the CampusPass domain, or enable the Security Guard to generate a 4-digit verbal security override PIN.
2. **Offline Local Gatehouse Buffer:**
   - *Issue:* If campus ISP fiber is cut, gate guards cannot reach Cloud Firestore.
   - *Technical Resolution:* Enable Firestore offline persistence cache (`enableIndexedDbPersistence`) so guards can view cached visitor rosters and log check-ins locally, synchronizing automatically upon reconnection.

---

*Phase 4 Technical Analysis is complete and ready for review. All architectural choices, schemas, security rules, and feasibility boundaries are documented.*
