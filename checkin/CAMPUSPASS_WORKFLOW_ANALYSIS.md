# CampusPass: Comprehensive Workflow & State Transition Analysis
**Document:** `CAMPUSPASS_WORKFLOW_ANALYSIS.md`  
**Project:** CampusPass — QR-Based Group Visitor Registration and Face Verification System  
**Methodology:** Reverse Engineer Anything (REA) — Phase 3 Workflow & Exception Analysis  
**Date:** November 2026  
**Status:** Completed Analysis

---

## 1. Workflow Overview & Role Taxonomy

The CampusPass platform orchestrates the complete visitor access lifecycle within schools, colleges, and university campuses. Unlike generic commercial check-in tools that treat visitor registration as a single form submission, CampusPass establishes a **multi-stage, distributed identity and gate authorization workflow**.

### 1.1. User Role Taxonomy

| Role | Client Device | Primary Operational Scope | Security Privileges |
| :--- | :--- | :--- | :--- |
| **Individual Visitor** | Personal Smartphone (Mobile Browser) | Self-registration, front camera face capture, phone OTP verification, browser GPS permission, self-checkout. | Read/Write own draft session; no approval rights. |
| **Team Leader (Group)**| Coordinator Smartphone (Mobile Browser) | Group setup, dynamic roster entry, sequential optical face scanning of all members using one camera, group audit. | Creates group draft and member drafts; cannot verify member OTPs or grant member GPS. |
| **Group Member** | Personal Smartphone (Mobile Browser) | Receives SMS OTP, verifies personal phone number, opens private link, grants browser GPS permission, self-checkout. | Validates own token session; no visibility into other members' private tokens. |
| **Security Guard** | Gatehouse Terminal / Tablet (Web App) | Live queue inspection, visual face match, individual entry approval (`approved_inside`), manual exit recording (`exited`), manual photo-ID override. | Full gatehouse verification; writes timestamps to `visitRecords`; overrides failed automated checks. |
| **Campus Administrator**| Office Workstation / PC (Web App) | Role assignments, geofence radius definition, audit log inspection, 7-day automated data purge scheduling, compliance reporting. | Full administrative read/write; manages security staff accounts; exports CSV compliance logs. |

---

## 2. Individual Visitor Workflow

This workflow governs solo guests (e.g., parents, admissions applicants, guest lecturers, contractors, vendors, delivery personnel) from initial arrival to final departure.

### 2.1. End-to-End Step Breakdown

```
[Arrival at Gate] ──► [Scan Gate QR] ──► [Fill Details] ──► [Face Capture] ──► [Verify Phone OTP]
                                                                                     │
[Badge Issued] ◄── [Security Approves Entry] ◄── [Security Inspects] ◄── [Grant Location]
       │
[Attends Meeting on Campus]
       │
[Returns to Gate] ──► [Scan SAME Gate QR] ──► [Verify Identity] ──► [Select "CHECK OUT"]
                                                                             │
[Logged as Exited] ◄── [Server Records Exit Timestamp] ◄── [Confirm Checkout]
```

#### Detailed Phase Breakdown:

##### Step 1: Campus QR Code Scanning
* **User Action:** Visitor arrives at the campus entrance and points their smartphone camera at the physical gate signboard QR code.
* **System Response:** The device opens the secure HTTPS URL: `https://campuspass.institution.edu/`. The landing screen renders institutional branding, the gatehouse checkpoint tag (`Checkpoint #01 - Main Gate`), and options for *Individual Visitor* and *Group Visitor*.
* **Database Change:** None (stateless client session initialized).

##### Step 2: Personal Details & Host Registration
* **User Action:** Visitor selects **Individual Visitor** and fills in:
  - Full Name (`fullName`)
  - Mobile Phone Number (`phone`)
  - Company/Organization (`companyName`, optional)
  - Purpose of Visit (`purpose`, dropdown selection)
  - Person or Department to Meet (`hostName`)
  - Minor Checkbox (`isMinor`), which conditionally requires parental/institutional consent confirmation.
  - General Consent Checkbox (`consentGiven`), consenting to photo capture, temporary visit logging, and 7-day automatic data purge. Visitor clicks **Proceed to Face Scan**.
* **System Response:** Validates inputs via regex (phone $\ge 10$ digits, mandatory consent checked). Generates provisional Visitor ID: `CPV-2026-IND-XXXX`. Advances UI to Step 2.
* **Database Change:**
  - Creates document in `visitors/{visitorId}`:
    ```json
    {
      "visitorId": "CPV-2026-IND-4821",
      "fullName": "Robert Chen",
      "phone": "+919876543210",
      "companyName": "BioTech Solutions",
      "purpose": "Faculty / Professor Meeting",
      "hostName": "Dr. Aris Thorne",
      "faceVerificationStatus": "pending",
      "otpVerificationStatus": "pending",
      "gpsPermissionStatus": "not_requested",
      "consentGiven": true,
      "isMinor": false,
      "createdAt": "SERVER_TIMESTAMP"
    }
    ```

##### Step 3: Live Face Capture
* **User Action:** Visitor permits browser camera access (`getUserMedia`), centers their face inside the oval reticle, and clicks **Scan Face Now**.
* **System Response:** 
  1. Offscreen canvas evaluates optical skin-clustering and edge contrast to ensure exactly one face is framed (`faceCount === 1`).
  2. Plays an 880 Hz confirmation audio tone.
  3. Crops and compresses a 480x480 JPEG snapshot ($<60\text{ KB}$).
  4. Associates photo with visitor record and automatically triggers SMS OTP dispatch to visitor's phone. Advances UI to Step 3.
* **Database Change:**
  - Updates `visitors/{visitorId}`:
    ```json
    {
      "faceImagePath": "gs://campuspass/faces/IND-4821.jpg",
      "faceVerificationStatus": "verified",
      "faceConfidence": 0.94,
      "faceScanTimestamp": "SERVER_TIMESTAMP"
    }
    ```

##### Step 4: Phone OTP Verification
* **User Action:** Visitor receives a 6-digit SMS code on their phone, types the code into the verification input, and clicks **Verify Phone**.
* **System Response:** Verifies the submitted code against the hashed OTP in memory/telephony gateway. If valid, marks phone verified and advances UI to Step 4.
* **Database Change:**
  - Updates `visitors/{visitorId}`:
    ```json
    {
      "otpVerificationStatus": "verified",
      "otpVerifiedAt": "SERVER_TIMESTAMP"
    }
    ```

##### Step 5: Campus GPS Location Permission
* **User Action:** Visitor views the campus geofence notice, reads the companion app disclaimer, and clicks **Allow Browser Location Access**.
* **System Response:** Calls `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true })`. Calculates distance to campus center using the Haversine formula. If within permitted radius (e.g., $\le 300\text{m}$), records coordinates.
* **Database Change:**
  - Updates `visitors/{visitorId}`:
    ```json
    {
      "gpsPermissionStatus": "granted",
      "gpsCoordinates": {
        "latitude": 12.971642,
        "longitude": 77.594615,
        "accuracy": 8,
        "timestamp": "SERVER_TIMESTAMP"
      }
    }
    ```
  - Creates provisional visit record in `visitRecords/{visitId}`:
    ```json
    {
      "visitId": "VISIT-IND-4821-A1",
      "visitorId": "CPV-2026-IND-4821",
      "entryStatus": "registered",
      "exitStatus": "not_entered",
      "createdAt": "SERVER_TIMESTAMP"
    }
    ```

##### Step 6: Security Verification at Gate
* **User Action:** Visitor presents their digital badge on their smartphone to the gate security officer.
* **System Response:** The security guard searches the visitor name or scans the badge QR code on the **Security Command Dashboard**. The guard inspects the visitor's live face against the captured badge photo.

##### Step 7: Security Approval & Entry Time Recording
* **User Action:** Security guard clicks **Approve Entry**.
* **System Response:** System verifies all three prerequisites (`faceVerificationStatus == 'verified'`, `otpVerificationStatus == 'verified'`, `gpsPermissionStatus == 'granted'`). Sets official entry timestamp using trusted server time. The visitor badge status updates to **Approved Inside**.
* **Database Change:**
  - Updates `visitRecords/{visitId}`:
    ```json
    {
      "entryTime": "SERVER_TIMESTAMP",
      "entryStatus": "approved_inside",
      "exitStatus": "active",
      "securityOfficerId": "GUARD-STATION-01",
      "securityNotes": "Physical ID inspected and verified at Main Gate."
    }
    ```

##### Step 8: Visitor Attends Meeting
* Visitor enters campus, attends meeting with host, and conducts authorized business.

##### Step 9: Visitor Returns to Reception / Gate
* Visitor completes meeting and returns to the gate for departure.

##### Step 10: Visitor Scans the SAME Campus QR Code Again
* **User Action:** Visitor opens their smartphone camera and scans the identical physical entrance/reception signboard QR code.
* **System Response:** System opens `https://campuspass.institution.edu/`. Instead of prompting for fresh registration, the client retrieves the active local session or prompts the visitor to enter their phone number or scan their digital badge.

##### Step 11: Active Visit Identification via Secure Identity Verification
* **System Response:** System queries `visitRecords` where `visitorId == visitor.visitorId` and `entryStatus == 'approved_inside'` and `exitStatus == 'active'`. It identifies the active visit `VISIT-IND-4821-A1`.

##### Step 12: Display Checkout Choice
* **System Response:** The screen displays an active checkout dialog:
  - Header: *"Active Campus Visit Detected"*
  - Details: Visitor Name, Visitor ID, Entry Time, Time Elapsed on Campus.
  - Two Action Buttons:
    1. **CHECK OUT** (Green / Red button)
    2. **CANCEL** (Neutral button)

##### Step 13: Confirmation Dialog
* **User Action:** Visitor clicks **CHECK OUT**.
* **System Response:** A modal prompt appears: *"Confirm Departure? You will be officially checked out of the campus and your digital gate pass will be deactivated."* Visitor clicks **Confirm Checkout**.

##### Step 14: Server Timestamp Recording & Status Update
* **System Response:** Calls server checkout endpoint. The server writes the immutable `exitTime` using atomic server time, marks `entryStatus = 'exited'`, and `exitStatus = 'exited_normal'`.
* **Database Change:**
  - Updates `visitRecords/{visitId}`:
    ```json
    {
      "exitTime": "SERVER_TIMESTAMP",
      "entryStatus": "exited",
      "exitStatus": "exited_normal"
    }
    ```

##### Step 15: Checkout Success Screen
* **System Response:** Renders a departure confirmation screen:
  - Green checkmark icon.
  - Summary: Total duration on campus (e.g., *1 hour 42 minutes*).
  - Notice: *"Your exit has been recorded with Main Gate Security. Safe travels!"*
  - Digital badge QR code is invalidated.

##### Step 16: Cancel Option Behavior
* **User Action (Alternative):** If the visitor accidentally scanned the QR code while moving between campus buildings and clicks **CANCEL**:
* **System Response:** Modal closes. Active visit remains completely untouched (`entryStatus` remains `approved_inside`, `exitStatus` remains `active`).

---

## 3. Group Visitor Workflow

This workflow addresses the high-volume bottleneck where school delegations, athletic teams, or conference cohorts arrive at the gate.

```
[Team Leader Scans Gate QR] ──► [Enters Group & Member Roster]
                                          │
[Leader Sequentially Scans Member Faces (One Camera, 1 to N)]
                                          │
                 ┌────────────────────────┴────────────────────────┐
                 ▼                                                 ▼
[Independent OTP Dispatched to Member 1]         [Independent OTP Dispatched to Member N]
                 │                                                 │
[Member 1 Verifies OTP on Own Phone]             [Member N Verifies OTP on Own Phone]
                 │                                                 │
[Member 1 Opens Private Link & Grants GPS]       [Member N Opens Private Link & Grants GPS]
                 │                                                 │
                 └────────────────────────┬────────────────────────┘
                                          │
                           [Leader Submits Group Roster]
                                          │
                 [Security Approves Each Member INDIVIDUALLY at Gate]
                                          │
                      [Individual Visit Records Created (1:1)]
                                          │
                      [Members Attend Meeting / Activities]
                                          │
                 ┌────────────────────────┴────────────────────────┐
                 ▼                                                 ▼
[Member 1 Scans QR & Checks Out Independently]   [Member N Remains Inside Active]
```

### 3.1. Detailed Step Breakdown

1. **Leader Initiates Group Registration:** Team leader scans gate QR code, selects **Group Visitor**, and enters Organization Name, Leader Name, Leader Phone, Purpose, and Host Department.
2. **Dynamic Member Roster Entry:** Leader inputs member full names and phone numbers. The system assigns provisional individual IDs:
   - Leader: `CPV-2026-LDR-701`
   - Member 2: `CPV-2026-MBR-702`
   - Member 3: `CPV-2026-MBR-703`
   - Group ID: `GRP-9941-EDU`
3. **Sequential Leader Camera Face Scanning (Core Feature):**
   - The team leader's smartphone acts as the optical scanning station for all members. Group members do not take their own selfies.
   - For Member 1, leader points camera at member's face. System verifies single face, checks perceptual hash against prior scans, and captures photo.
   - Leader clicks **Add Next Member** and repeats until Member $N$ is scanned.
4. **Independent SMS OTP Dispatch:**
   - As each member's face is registered, an **independent SMS OTP** is dispatched directly to that member's personal phone number.
   - *Rule:* The team leader cannot verify on behalf of members. The leader's screen displays a monitoring status (*Member 2: OTP Pending* vs. *Verified*).
5. **Member Self-Verification of Phone:**
   - Each member opens the SMS on their own smartphone and verifies their own 6-digit OTP code.
6. **Private Expiring Registration Link Dispatch:**
   - Upon OTP verification, each member receives a private secure link: `https://campuspass.institution.edu/?token=[HMAC]&visitorId=[VisitorId]`.
7. **Individual GPS Permission on Member's Own Smartphone:**
   - Each member opens their private link on their own device.
   - The member's browser requests location access (`navigator.geolocation.getCurrentPosition`).
   - High-accuracy GPS coordinates are captured and linked directly to that member's `visitorId`.
   - *Rule:* The leader's phone cannot grant GPS permission for members; each member must grant it on their own physical device.
8. **Group Review & Submission:**
   - Team leader audits the group manifest. Verifies that all members have triple-green status: *Face Scanned*, *OTP Verified*, *GPS Granted*.
   - Leader clicks **Submit Group Registration**.
   - *Rule:* Submitting registration does **not** mark members as inside the campus. Roster is queued as `registered`.
9. **Individual Security Gate Approval:**
   - Security guards inspect arriving members.
   - **Crucial Rule:** Security staff must approve each member **individually**. If 2 members of a 10-person group are delayed, the guard approves the 8 present members. The 2 delayed members remain in `registered` status until they physically arrive.
   - Every approved member receives a distinct, unique `visitId` (e.g., `VISIT-701-A`, `VISIT-702-A`).
10. **Independent Individual Exit Tracking:**
    - When an individual member leaves (even if the leader and other members stay on campus), that departing member returns to the gate, scans the reception QR code, clicks **CHECK OUT**, and confirms.
    - **Crucial Rule:** One member checking out **must not check out the whole group**. The departing member's `visitRecord` is marked `exited`, while the remaining members remain `approved_inside`.

---

## 4. Security Guard Workflow

The gatehouse security officer operates the **Security Command Center Dashboard** to maintain physical control over campus perimeter access.

```mermaid
flowchart TD
    A[Guard Logs into Gate Terminal] --> B[Views Live Visitor Table]
    B --> C{Filter Mode}
    C -->|Search Name / Phone| D[Locates Visitor Dossier]
    C -->|Scan Visitor Pass QR| D
    D --> E[Inspects Scanned Face Photo vs. Live Person]
    E --> F{Identity Confirmed?}
    F -->|No / Suspicious| G[Clicks 'Reject Entry' / Alerts Supervisor]
    F -->|Yes| H{Medical / Religious Coverings?}
    H -->|Yes| I[Inspects Physical Photo ID -> Clicks 'Manual Security Override']
    H -->|No| J[Checks OTP=Verified & GPS=Granted]
    I --> K[Clicks 'Approve Entry']
    J --> K
    K --> L[Server Records entryTime & Issues Active VisitRecord]
    L --> M[Guard Issues Physical Badge / Lifts Barrier]
    M --> N[Monitors Active Visitors Inside]
    N --> O{Visitor Departs Gate}
    O -->|Visitor Uses Self-Checkout QR| P[Record Auto-Updates to 'Exited']
    O -->|Visitor Cannot Use Smartphone| Q[Guard Clicks 'Record Exit' Manually]
```

### 4.1. Detailed Operational Capabilities

1. **Pending Queue Inspection:** Real-time visibility into all individual and group visitors who have completed mobile registration and are approaching the gate.
2. **Human-in-the-Loop Face Verification:** The guard visually compares the visitor standing at the turnstile with the high-resolution face snapshot captured during registration.
3. **Individual Entry Approval:** The guard clicks **Approve Entry** on each visitor row. The system enforces atomic server timestamps for `entryTime`.
4. **Manual Security Override:** For visitors with religious head coverings, facial bandages, or camera hardware failures, the guard inspects an official government/institutional photo ID (e.g., Aadhaar, Driver's License, Student Card) and logs a formal manual override with their officer ID.
5. **Active Headcount Monitoring:** Real-time KPI counter (*Currently Inside*) tracking exact on-campus occupancy.
6. **Manual Exit Fallback:** If a visitor's phone battery dies, or if a guest forgets to scan the QR code before walking out through the vehicle gate, the guard searches the visitor's name or vehicle registration and clicks **Record Exit**, timestamping their departure.

---

## 5. Administrator Workflow

Campus safety directors, school principals, and administrative heads oversee institutional security policy through the **Administrator Console**.

```mermaid
flowchart TD
    A[Admin Authenticates via Enterprise SSO] --> B[Admin Console Overview]
    B --> C[Manage Security Staff Accounts & Gate Stations]
    B --> D[Configure Campus Geofence Perimeter & Radius]
    B --> E[Monitor Real-Time Occupancy & Active Groups]
    B --> F[Conduct Minor Safety & Parental Consent Audits]
    B --> G[Generate Institutional Attendance & Regulatory Reports]
    B --> H[Configure Automated 7-Day Data Purge Cron]
```

### 5.1. Core Administrative Responsibilities

1. **Security Staff Credentialing:** Provisioning and revoking gatekeeper accounts, assigning specific gatehouses (e.g., *Gate 1 - North Main*, *Gate 4 - Delivery Dock*).
2. **Geofence Policy Management:** Setting the central GPS coordinates and acceptable radius buffer ($100\text{m}$ to $500\text{m}$) according to campus boundaries.
3. **Child Protection & Minor Auditing:** Under COPPA, FERPA, and institutional safety regulations, administrators can filter records where `isMinor === true` to verify that parental or chaperone consent documentation is intact.
4. **Emergency Roll Call & Evacuation Manifest:** In the event of a fire, earthquake, or campus lockdown, the administrator generates a live, 1-click **Evacuation Roll Call Manifest** listing every individual visitor currently marked `approved_inside` alongside their host faculty and phone number.
5. **Data Retention & Automated Purge:** Configures automated scheduled jobs to permanently delete facial image binaries and location telemetry after 7 days, ensuring full compliance with privacy legislation while retaining anonymized counts.

---

## 6. Comprehensive Exception Handling Matrix

| Exception Scenario | Root Cause | System Behavior & Technical Safe Fallback |
| :--- | :--- | :--- |
| **1. OTP Not Received** | Carrier SMS network delay or incorrect phone number entered. | System enforces a 30-second countdown before enabling the **Resend OTP** button. Displays an inline prompt allowing the visitor/leader to correct any typo in the phone number. In demo mode, a transparent test OTP code is displayed for immediate testing. |
| **2. Invalid OTP Entered** | User mistypes 6-digit numeric code. | System highlights input in red, increments the failure attempt counter, and displays remaining attempts (max 5). If 5 incorrect attempts occur, the session is locked for 15 minutes to prevent brute-force attacks. |
| **3. Face Scan Failure** | Low ambient lighting, camera obstruction, or movement blur. | System detects low contrast or missing face landmarks and displays specific guidance: *"Ensure good lighting and hold phone steady"*. If camera hardware is unsupported, visitor can use the **Demo Face Simulator** or request the gate guard's **Manual Security Override**. |
| **4. GPS Permission Denied** | User taps "Block" on browser location permission dialog. | UI renders step-by-step instructions with browser-specific screenshots showing how to tap the address bar lock icon (🔒) to switch Location to "Allow". Provides a fallback **"Simulate Location (Demo)"** button for testing. |
| **5. Visitor Forgets to Check Out** | Visitor departs without scanning the exit QR code. | At midnight (23:59), an automated background job queries all `visitRecords` with `entryStatus == 'approved_inside'`. It updates their status to `exited` with `exitStatus = 'exited_auto_eod'` and flags them in the admin dashboard for security follow-up. |
| **6. Visitor Scans QR Without Active Visit** | Fresh visitor or returning visitor without an in-progress visit scans the gate QR. | System detects no active visit record with `approved_inside`. It automatically directs the visitor to the **Welcome Screen** to initiate a new registration. |
| **7. Visitor Already Checked Out** | Visitor scans the QR code after their visit has already been officially closed. | System detects that the latest visit record has `entryStatus == 'exited'`. It displays a friendly screen: *"Your visit was already completed at [timestamp]. Would you like to start a new visit?"* |
| **8. Incorrect Visitor ID Entered** | Visitor mistypes their alphanumeric ID during manual lookup. | System checks format against regex (`CPV-YYYY-XXX-NNNN`). If not found in database, displays: *"Visitor ID not recognized. Please verify your ID or search by registered phone number."* |
| **9. Group Member Leaves Early** | One student or delegate departs before the rest of the cohort. | The departing member scans the gate QR code on their own smartphone and checks out. **Only that member's `visitRecord` is closed.** The team leader and remaining group members remain marked as `approved_inside`. |
| **10. Visitor Returns on Another Day** | A previously registered guest returns for a new meeting next week. | System recognizes their registered phone number and retains their permanent `visitorId`. However, it generates an entirely new `visitId` for the new day's visit, maintaining distinct historical logs. |
| **11. Network Fails During Checkout** | Intermittent 4G/5G mobile connectivity at the physical gate. | The client queues the checkout request in local storage and attempts an immediate retry. If offline, the visitor informs the gate security officer, who records the exit manually on the local gatehouse dashboard. |
| **12. Duplicate Checkout Requests** | User double-taps the "Confirm Checkout" button rapidly. | The checkout API enforces **idempotency**. If a visit record is already marked `exited`, subsequent requests within 60 seconds return the successful checkout confirmation without modifying the original server timestamp. |

---

## 7. Workflow Diagrams (Mermaid)

### 7.1. Individual Visitor Registration & Entry Flow
```mermaid
flowchart TD
    Start([Visitor Arrives at Gate]) --> ScanQR[Scan Gate Signboard QR]
    ScanQR --> SelectIndiv[Select Individual Visitor]
    SelectIndiv --> FillForm[Fill Name, Phone, Host & Consents]
    FillForm --> FaceCapture[Center Face in Oval Camera Guide]
    FaceCapture --> SnapFace{Single Face Detected?}
    SnapFace -->|No| FaceCapture
    SnapFace -->|Yes| PlayBeep[Capture Photo & Play Beep]
    PlayBeep --> SendOTP[System Dispatches SMS OTP]
    SendOTP --> EnterOTP[Enter 6-Digit Code]
    EnterOTP --> VerifyOTP{Code Valid?}
    VerifyOTP -->|No| ResendOTP[Retry / Resend OTP]
    ResendOTP --> EnterOTP
    VerifyOTP -->|Yes| PromptGPS[Request Browser Location Access]
    PromptGPS --> AllowGPS{GPS Granted?}
    AllowGPS -->|Denied| HelpGPS[Show Permission Unblock Guide]
    HelpGPS --> PromptGPS
    AllowGPS -->|Granted| GenBadge[Generate Digital Pass Badge]
    GenBadge --> QueueGate[Queue as 'Registered']
    QueueGate --> GuardReview[Security Officer Inspects Badge & Live Face]
    GuardReview --> ApproveEntry{Approve Entry?}
    ApproveEntry -->|Rejected| Deny[Mark Rejected & Deny Access]
    ApproveEntry -->|Approved| IssueVisit[Server Timestamps entryTime]
    IssueVisit --> Inside([Visitor Admitted - Status: Approved Inside])
```

---

### 7.2. Group Visitor Registration & Leader Scanning Flow
```mermaid
flowchart TD
    LeaderStart([Leader Arrives at Gate]) --> LeaderScan[Scan Gate Signboard QR]
    LeaderScan --> SelectGroup[Select Group Visitor Registration]
    SelectGroup --> GroupInfo[Enter Company, Leader Phone, Host & Purpose]
    GroupInfo --> BuildRoster[Build Member Roster: Names & Phones]
    BuildRoster --> StartCam[Initialize Leader Smartphone Camera]
    
    subgraph Sequential Scan [Sequential Leader Camera Scanning]
        Member1[Leader Points Camera at Member i]
        Member1 --> DetectFace{1 Face & No Duplicate?}
        DetectFace -->|Fail| Member1
        DetectFace -->|Pass| CapturePhoto[Click 'Scan Face Now' & Associate Photo]
        CapturePhoto --> NextCheck{More Members to Scan?}
        NextCheck -->|Yes| IncMember[Click 'Add Next Member'] --> Member1
        NextCheck -->|No| FinishScan[All Member Faces Scanned]
    end
    
    StartCam --> Member1
    FinishScan --> DispatchMulti[System Dispatches Independent SMS OTPs]
    
    subgraph MultiMember Verification [Independent Member Actions on Own Phones]
        M1[Member 1 Verifies OTP] --> Link1[Opens Private Link & Grants GPS]
        M2[Member 2 Verifies OTP] --> Link2[Opens Private Link & Grants GPS]
        Mn[Member n Verifies OTP] --> Link3[Opens Private Link & Grants GPS]
    end
    
    DispatchMulti --> MultiMember
    MultiMember --> LeaderAudit[Leader Audits Manifest on Own Phone]
    LeaderAudit --> SubmitGroup[Leader Clicks 'Submit Group Registration']
    SubmitGroup --> GuardQueue[Group Manifest Appears on Guard Dashboard]
```

---

### 7.3. Security Approval Flow
```mermaid
flowchart TD
    GuardQueue[Visitor / Group Waiting at Gate] --> OpenDossier[Guard Opens Visitor Record on Dashboard]
    OpenDossier --> ComparePhoto[Guard Visually Compares Face Photo with Person]
    ComparePhoto --> CheckPrereqs{Face, OTP & GPS All Verified?}
    CheckPrereqs -->|Incomplete| CheckOverride{Valid Reason & Physical ID?}
    CheckOverride -->|No| Reject[Click 'Reject Entry']
    CheckOverride -->|Yes| ManualPass[Click 'Confirm Physical ID Override']
    CheckPrereqs -->|Complete| ClickApprove[Click 'Approve Entry']
    ManualPass --> ClickApprove
    ClickApprove --> RecordEntry[Server Writes Atomic entryTime Timestamp]
    RecordEntry --> UpdateStatus[Status Updates to 'approved_inside']
    UpdateStatus --> IssueHardBadge[Optional: Print Visitor Sticker Badge]
    IssueHardBadge --> LiftBarrier([Allow Physical Admission through Turnstile])
```

---

### 7.4. QR-Based Self-Checkout Flow
```mermaid
flowchart TD
    Leave([Visitor Prepares to Leave Campus]) --> ReturnGate[Returns to Gate Reception Signboard]
    ReturnGate --> ScanSameQR[Scans the EXACT SAME Entrance QR Code]
    ScanSameQR --> QueryActive[System Searches for Active Visit with Status: approved_inside]
    QueryActive --> ActiveFound{Active Visit Found?}
    ActiveFound -->|No Active Visit| DirectRegister[Directs to New Registration Welcome Page]
    ActiveFound -->|Active Visit Found| ShowDialog[Renders Checkout Options Dialog]
    
    ShowDialog --> UserChoice{User Selection}
    UserChoice -->|CANCEL| CancelExit[Close Modal - Active Visit Remains UNCHANGED]
    UserChoice -->|CHECK OUT| ConfirmModal[Prompt: 'Confirm Departure from Campus?']
    
    ConfirmModal --> ConfirmChoice{Confirmed?}
    ConfirmChoice -->|No| CancelExit
    ConfirmChoice -->|Yes| WriteServerTime[Server Records Current Atomic exitTime]
    
    WriteServerTime --> SetExited[Update entryStatus='exited' & exitStatus='exited_normal']
    SetExited --> DeactivateQR[Invalidate Visitor Pass QR Token]
    DeactivateQR --> ShowSuccess[Display Checkout Success & Duration Screen]
    ShowSuccess --> Complete([Visitor Departs Campus Safely])
```

---

### 7.5. Manual Security Checkout Fallback Flow
```mermaid
flowchart TD
    FailSelf[Visitor Cannot Self-Checkout: Dead Battery / No Phone / Rush] --> ApproachGuard[Visitor Informs Gate Security Guard]
    ApproachGuard --> SearchRecord[Guard Searches Visitor Name / Phone / Vehicle #]
    SearchRecord --> VerifyVisit{Record Status is 'approved_inside'?}
    VerifyVisit -->|No| InformAlready[Inform Guard: Already Marked Exited]
    VerifyVisit -->|Yes| GuardAction[Guard Clicks 'Record Exit' Button on Row]
    GuardAction --> StampExit[Server Records exitTime & exitStatus='exited_manual']
    StampExit --> DecrementCount[Decrement 'Currently Inside' Dashboard Counter]
    DecrementCount --> Done([Guard Bids Farewell & Logs Manual Checkout])
```

---

### 7.6. Administrator Management Flow
```mermaid
flowchart TD
    AdminLogin[Admin Logs into Campus Console] --> SelectModule{Select Administration Task}
    
    SelectModule --> ConfigGeofence[Configure Campus Center Lat/Long & Geofence Radius]
    SelectModule --> ManageStaff[Provision / Deactivate Security Guard Accounts]
    SelectModule --> MinorAudit[Filter & Inspect Minor Visitors for Parental Consent Logs]
    SelectModule --> EmergencyRollCall[Trigger Live Evacuation Manifest Roll Call]
    SelectModule --> ExportReports[Generate Date-Wise CSV Compliance Reports]
    SelectModule --> PurgePolicy[Review 7-Day Automatic Biometric Data Purge Logs]
```

---

## 8. Security & Data Integrity Considerations

1. **Immutable Server Timestamps:**
   - Under no circumstances does the client device supply `entryTime` or `exitTime`. All timestamps are stamped atomically by backend server time (e.g., Firestore `serverTimestamp()`) to prevent tampering or time-spoofing by malicious users.
2. **Decoupled Verification vs. Autonomous Entry:**
   - Scanning a QR code or completing a face scan *never* grants automatic entrance. Physical gate admission requires explicit human officer approval.
3. **Independent Member Isolation:**
   - Group check-in preserves strict foreign key isolation: every group member receives an individual `visitorId` and an independent `visitId`. One member checking out or canceling departure has zero side-effects on peer members.
4. **Anti-Replay QR Tokens:**
   - Visitor digital pass QR codes encode an ephemeral cryptographic hash of `visitorId + visitId + createdAt`. Once checked out, the token is permanently invalidated in the security registry.
5. **Biometric Data Minimization:**
   - No persistent facial embedding vectors are stored on client browsers. Photographs are stored in private cloud buckets with access restricted to authenticated gate officers, scheduled for automatic deletion after 7 days.

---

## 9. Confirmed Reference Features vs. Proposed CampusPass Workflow

| Feature Dimension | Confirmed Reference Implementations | Proposed CampusPass Workflow |
| :--- | :--- | :--- |
| **Entrance QR Code** | Static signboards (Honeywell Sine, Envoy) open self-registration web forms. | **Confirmed Pattern Adopted:** Static gate signboards initiate registration on arrival. |
| **Returning Visitor Exit** | Sine requires native app; Technopark requires kiosk scan; Swagatam requires guard barcode scan. | **Original Innovation:** Scanning the **SAME entrance QR code** identifies active visit and prompts `[CHECK OUT]` or `[CANCEL]`. |
| **Group Registration** | Administrative bulk spreadsheet pre-upload (Proxyclick, Envoy, Zoho). | **Original Innovation:** Dynamic walk-up roster builder operated by coordinator on mobile. |
| **Face Scanning** | Fixed hardware terminals (Invixium, AIKYA) or individual selfie (Zoho). | **Original Innovation:** Team leader operates single smartphone camera to scan members sequentially. |
| **Member Verification** | Email pre-invitation sent days in advance (Sine, Envoy). | **Original Innovation:** Instant SMS OTP + private link dispatched immediately upon leader face scan. |
| **Member Checkout** | Group checked out en masse by coordinator or receptionist. | **Original Innovation:** Fully decoupled individual checkout; members depart independently. |
| **Gate Authorization** | Guard module marks check-in/out (NIC Swagatam). | **Confirmed Pattern Adopted:** Guard Dashboard with individual approval and manual override. |

---

## 10. Unresolved Questions & Implementation Pre-Requisites

1. **SMS Gateway Deliverability in Low-Signal Basements:**
   - *Question:* What happens if a campus gatehouse has poor cellular reception, delaying member SMS OTP delivery?
   - *Proposed Solution:* CampusPass will support an on-screen gate fallback where the guard station generates a local 4-digit verbal PIN for immediate verification.
2. **Visitor Leaving Without Any Notification:**
   - *Question:* If a visitor walks out through an open vehicular gate or unmonitored turnstile without scanning the exit QR or informing the guard?
   - *Proposed Solution:* Automatic End-of-Day (23:59) reconciliation script that sweeps unclosed visits, flags them as `exited_auto_eod`, and alerts the facility manager.

---

*Phase 3 Workflow Analysis is complete and ready for review. All workflows, exception paths, and lifecycle models are thoroughly documented.*
