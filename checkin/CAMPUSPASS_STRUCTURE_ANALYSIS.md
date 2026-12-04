# CampusPass: Comprehensive Screen & Structure Analysis
**Document:** `CAMPUSPASS_STRUCTURE_ANALYSIS.md`  
**Project:** CampusPass — QR-Based Group Visitor Registration and Face Verification System  
**Methodology:** Reverse Engineer Anything (REA) — Phase 2 Structure Analysis  
**Date:** November 2026  
**Status:** Completed Analysis

---

## 1. Selected Reference Systems

Based on the empirical findings of Phase 1 (`CAMPUSPASS_REFERENCE_RESEARCH.md`), three systems were selected for deep structural decomposition:

1. **NIC Swagatam (`swagatam.gov.in`)**:
   - *Selection Justification:* Provides the gold standard for **role-based security workflows**, physical gate officer validation, and tamper-evident QR digital pass generation.
2. **Technopark Visitor Management System (`technopark.in` / `vms.technopark.in`)**:
   - *Selection Justification:* Provides proven patterns for **mobile-first pass URL delivery**, SMS OTP tokenization, and self-service reception kiosk fallbacks in high-traffic campus environments.
3. **Zoho Creator Visitor Management (`zoho.com/creator/solutions/visitor-management.html`)**:
   - *Selection Justification:* Demonstrates modern **low-friction kiosk check-in layouts**, dynamic field forms, host notification messaging, and live audit KPI dashboards.

---

## 2. Page Hierarchy of Each Reference System

### 2.1. NIC Swagatam Hierarchy
```
swagatam.gov.in (Portal Root)
├── Home / Landing Page
│   ├── Ministry & Department Directory
│   ├── Circulars / Notifications
│   └── Guidelines & User Manuals (/assets/manual/)
├── Public / Citizen Module
│   ├── Citizen Registration (/register)
│   ├── Citizen Login (Mobile + OTP / Email + Password)
│   ├── Appointment Request Form (/new-request)
│   │   ├── Ministry/Department Select
│   │   ├── Officer Select
│   │   ├── Visit Purpose & Date/Slot Select
│   │   ├── Photo & Government ID Upload
│   │   └── Accompanying Persons (Manual List)
│   └── My Appointments Dashboard (/dashboard)
│       ├── Pending / Approved / Rejected Requests
│       └── Digital Pass View / Print Slip (QR Code Pass)
├── Officer / Employee Module (Parichay SSO)
│   ├── Pending Appointment Requests
│   ├── Action: Approve / Reject / Reschedule
│   └── Host-Initiated Visit Invitations
├── Reception / PRO Module
│   ├── Walk-In Citizen Pass Generation Form
│   ├── Web Camera Photo Capture
│   └── Visitor / Officer Query Tool
└── Gate Management (Security) Module
    ├── Gate Officer Login (Mobile OTP / Email)
    ├── Scan Mode ("Proceed to Scan" - Camera Barcode Reader)
    ├── Pending Appointments List ("Mark as IN")
    ├── Active Visitors Inside ("Mark as OUT")
    └── Mobile Number Search Override
```

---

### 2.2. Technopark VMS Hierarchy
```
vms.technopark.in / Technopark Visitor App
├── Splash / Welcome Screen
├── Mobile Number Registration (6-digit OTP verification)
├── Visitor Profile Management
│   ├── Full Name, Personal Email, Residential Address
│   ├── Photograph Upload
│   └── Identity Card Proof Upload (Aadhaar / Driving License / Passport)
├── Request Pass Workflow
│   ├── Select Campus Phase (Phase 1, Phase 2, Phase 3 / Kollam)
│   ├── Search & Select Tenant Company
│   ├── Host Employee Name & Contact
│   └── Purpose, Arrival Date & Estimated Time
├── Company Approval Gate (Internal Tenant Portal)
│   ├── Tenant HR / Admin Reviews Request
│   └── Action: Approve / Reject Pass
├── Pass Issuance & Delivery
│   ├── SMS / WhatsApp / Email with Web Pass Link
│   └── Pass Code Generation (5-digit numeric token)
├── Gate Verification (Physical Entrance)
│   ├── Soft Pass Display on Smartphone (Inspected by Gate Police/Security)
│   └── Reception Kiosk: 5-digit code entry -> Thermal paper pass printout
└── Gate Exit
    └── Barcode scan at boom barrier / security sign-out
```

---

### 2.3. Zoho Creator Visitor Management Hierarchy
```
zoho.com/creator/.../visitor-management
├── Reception Kiosk View (Tablet-optimized fullscreen)
│   ├── Action: "Check In"
│   │   ├── Step 1: Visitor Category (Guest, Contractor, Vendor, Interviewee)
│   │   ├── Step 2: Contact Form (Name, Phone, Email, Company)
│   │   ├── Step 3: Meeting Information (Host Employee Lookup, Purpose)
│   │   ├── Step 4: Camera Headshot Capture (Tablet front camera)
│   │   ├── Step 5: Legal Waiver / Digital NDA Signature Pad
│   │   └── Step 6: Instant OTP Verification (SMS/Email)
│   └── Action: "Check Out"
│       └── Scan Badge Barcode / Mobile Number Lookup
├── Host Employee Portal
│   ├── Real-time Arrival Alert (Zoho Cliq / Email / Push)
│   └── Action: Acknowledge & Authorize Badge
└── Security & Administrative Dashboard
    ├── KPI Metrics: Visitors On-Site, Expected, Checked Out, Blacklist Hits
    ├── Active Visitor Grid (Photo, Name, Host, Time-In, Badge #)
    ├── Watchlist / Deny-List Management
    └── Historical Audit Logs & Export (CSV / PDF)
```

---

## 3. Screen-by-Screen Analysis Across References

### Screen 1: Welcome / QR Landing Page
* **NIC Swagatam:** Desktop-heavy government portal with blue navigation banner, hero carousel, and login tiles. *Evidence: Swagatam.gov.in homepage.*
* **Technopark VMS:** Mobile app splash screen with logo and "Enter Mobile Number" prompt. *Evidence: Technopark Document 161.pdf.*
* **Zoho Creator:** Clean lobby tablet view with two primary buttons: `[Check In]` and `[Check Out]`. *Evidence: Zoho Creator Solution Gallery.*
* **CampusPass Synthesis:** Mobile-responsive landing screen triggered by scanning a physical gate signboard QR code. Features institutional logo, "Welcome to Our Campus", and two distinct paths: `[Individual Visitor]` and `[Group Visitor (Leader Flow)]`.

---

### Screen 2: Individual Visitor Registration
* **NIC Swagatam:** Extensive multi-field form requesting Ministry, Section, Officer, Citizen Name, Father's Name, Gender, DOB, ID Type, and ID Number. *Evidence: Swagatam Citizen Manual.*
* **Technopark VMS:** Personal details form with mandatory ID card image upload and selfie attachment. *Evidence: Technopark App User Guide.*
* **Zoho Creator:** 5-step wizard form capturing Name, Phone, Email, Host Employee, Purpose, and NDA signature. *Evidence: Zoho VMS Workflow Manual.*
* **CampusPass Synthesis:** Streamlined 5-step wizard: Full Name, Phone, optional Company, Purpose, Host/Department, Minor Authorization toggle, and general privacy consent.

---

### Screen 3: Group Visitor Registration
* **NIC Swagatam:** Does not exist as a self-service visitor feature. Receptions PROs can add accompanying visitors manually one by one. *Evidence: Swagatam PRO Manual.*
* **Technopark VMS:** Company hosts can create recurring passes, but visitors must apply individually. *Evidence: Technopark Document 161.pdf.*
* **Zoho Creator:** Administrative CSV bulk import for events/seminars. No walk-up group registration. *Evidence: Zoho Creator Help.*
* **CampusPass Synthesis:** Leader setup screen capturing Organization Name, Leader Name, Leader Phone, Host, Purpose, and a dynamic member roster builder (`[+ Add Member]`).

---

### Screen 4: Team Leader Member Management
* **NIC Swagatam:** Absent. (Unverified in public documentation).
* **Technopark VMS:** Absent. (Unverified in public documentation).
* **Zoho Creator:** Absent in visitor kiosk mode.
* **CampusPass Synthesis:** Dedicated coordinator roster interface allowing the leader to add, edit, or remove members before generating unique Visitor IDs and Group IDs.

---

### Screen 5: Live Camera Face Scanning
* **NIC Swagatam:** USB webcam capture operated exclusively by front-desk PRO staff. Purely photographic snapshot; no real-time face detection. *Evidence: Swagatam PRO Manual.*
* **Technopark VMS:** File upload of existing photo from mobile storage; no live browser camera scanning. *Evidence: Technopark App Guide.*
* **Zoho Creator:** Single selfie snapshot taken by visitor standing before lobby tablet. *Evidence: Zoho Kiosk Demo.*
* **CampusPass Synthesis (Core Differentiator):** Sequential live camera scanner operated by the team leader's phone. Features dark optical viewport, oval guide frame, single-face heuristic validator, perceptual difference hash (`dHash`) duplicate face blocker, audio chime, and a `[+ Add Next Member]` queue progression. Includes a "Demo Face Simulator" and "Manual Security Override" fallback.

---

### Screen 6: OTP Verification
* **NIC Swagatam:** 6-digit OTP sent to citizen applicant during login and pass creation. Single-user scope. *Evidence: Swagatam Citizen Manual.*
* **Technopark VMS:** 6-digit OTP sent upon entering phone number in mobile app. *Evidence: Technopark Document 161.pdf.*
* **Zoho Creator:** Automated OTP SMS sent to visitor mobile phone before badge printing. *Evidence: Zoho Creator Help.*
* **CampusPass Synthesis:** Multi-tenant zero-trust OTP architecture. When the leader finishes scanning, independent SMS OTPs are dispatched to every member's registered phone. The leader cannot verify on behalf of members; each member verifies independently.

---

### Screen 7: Individual GPS Permission
* **NIC Swagatam:** Absent. *Confirmed Evidence: Swagatam uses fixed gate points only.*
* **Technopark VMS:** Absent. *Confirmed Evidence: Physical gate verification only.*
* **Zoho Creator:** Absent.
* **Honeywell Sine (Supplemental):** Supported in native mobile app (Sine Pro), but browser mobile check-ins capture only one-time coordinates on submit. *Evidence: Sine.support documentation.*
* **CampusPass Synthesis:** Private expiring web link dispatched to each member (`?token=...&visitorId=...`). When opened on their personal phone, requests browser geolocation to verify arrival inside campus geofence. Explicitly informs users that continuous background tracking requires the companion Android app.

---

### Screen 8: Group Registration Review
* **NIC Swagatam:** Summary review screen in PRO module before printing paper pass slip.
* **Technopark VMS:** Tenant review screen in company dashboard showing visitor profile and ID attachments before approval. *Evidence: Technopark Document 161.pdf.*
* **CampusPass Synthesis:** Comprehensive coordinator audit dossier showing Group ID, company, leader, member cards with triple-verification badges (*Face Scanned*, *OTP Verified*, *GPS Granted*), inline edit/remove/rescan actions, and the mandatory warning that registration does not mark members as inside campus.

---

### Screen 9: Security Verification Dashboard
* **NIC Swagatam:** Gate Management Module. Guard scans pass QR code ("Proceed to Scan") or searches by mobile number. Guard clicks "Mark as IN". *Evidence: Swagatam Gate User Manual.*
* **Technopark VMS:** Boom barrier gate console where security verifies soft pass on visitor's phone against physical photo ID. *Evidence: Technopark SOP.*
* **Zoho Creator:** Real-time visitor logbook showing visitor photo, name, host, check-in time, and status. *Evidence: Zoho Creator VMS Dashboard.*
* **CampusPass Synthesis:** Real-time Security Command Center. 5 KPI cards (*Total Registered*, *Currently Inside*, *Exited*, *Pending Verification*, *Active Groups*), multi-field search and group/status filters, visitor table with photo thumbnails, individual `[Approve Entry]` button, `[Record Exit]` button, and detailed dossier modal with GPS coordinates and manual verification override.

---

### Screen 10: Visitor Entry and Exit Records
* **NIC Swagatam:** Gate module allows scanning pass again at exit ("Mark as OUT") to close visit timeline. *Evidence: Swagatam Gate User Manual.*
* **Technopark VMS:** Digital checkout logged at gate terminal when visitor leaves campus. *Evidence: Technopark SOP.*
* **CampusPass Synthesis:** Every visit creates a distinct, immutable `visitRecord` with `entryTime`, `exitTime`, `securityOfficerId`, and `entryStatus` (`registered` -> `approved_inside` -> `exited`). Returning visitors retain their `visitorId` but receive a new `visitId`.

---

### Screen 11: Administrator Dashboard
* **NIC Swagatam:** Admin console for configuring ministries, managing user roles (PRO, Officer, Gate Security), generating date-wise attendance reports, and monitoring building traffic. *Evidence: Swagatam Admin Manual.*
* **Zoho Creator:** Admin panel managing access rights, emergency evacuation lists, and CSV compliance exports. *Evidence: Zoho Creator Documentation.*
* **CampusPass Synthesis:** Institutional control center managing geofence coordinates, 7-day automated data purge schedules, minor child protection audits, and security compliance exports.

---

## 4. Navigation Structure & Flow Architecture

```mermaid
graph TD
    A["Screen 1: Welcome & Gate QR Landing"] -->|"Select Individual"| B["Screen 2: Individual Registration Form"]
    A -->|"Select Group"| C["Screen 3: Leader Group Setup Form"]
    
    B -->|"Submit Form"| D["Individual Live Face Scan"]
    D -->|"Scan Success"| E["Individual Phone OTP Verification"]
    E -->|"OTP Verified"| F["Individual GPS Location Permission"]
    F -->|"GPS Granted"| G["Digital Pass Badge Generated"]
    
    C -->|"Generate Group ID"| H["Screen 4: Sequential Leader Face Scanner"]
    H -->|"Next Member (1 to N)"| H
    H -->|"All Faces Scanned"| I["Screen 5: Multi-Member OTP Monitor"]
    I -->|"All OTPs Verified"| J["Screen 6: Member GPS Links & Simulator"]
    J -->|"All GPS Granted"| K["Screen 7: Group Review & Final Submission"]
    K -->|"Submit Group"| L["Queued for Gate Security Review"]
    
    G --> M["Screen 9: Security Command Center Dashboard"]
    L --> M
    M -->|"Guard Clicks 'Approve Entry'"| N["Status: Approved Inside (VisitRecord Issued)"]
    N -->|"Guard Clicks 'Record Exit'"| O["Status: Exited (Visit Closed)"]
```

---

## 5. Desktop and Mobile Layout Observations

| Screen / Layout Area | Desktop Layout Observation | Mobile / Smartphone Layout Observation |
| :--- | :--- | :--- |
| **Welcome / Landing** | Split two-column grid showcasing Individual and Group cards side-by-side with large SVG illustrations. | Stacked single-column vertical cards with touch-friendly tap targets ($>48\text{px}$) and sticky top branding. |
| **Camera Viewport** | 16:9 widescreen dark frame with centered oval reticle, suited for laptop webcams. | 4:3 or 1:1 square viewport optimized for one-handed portrait orientation and vertical phone framing. |
| **Member Queue Panel** | Right-hand sidebar displaying full member roster cards, confidence scores, and action buttons. | Bottom collapsible drawer or horizontal scrolling chip list to preserve maximum screen space for the camera. |
| **Security Dashboard** | Comprehensive 9-column data table with live KPI cards, search bar, dropdown filters, and action buttons. | Responsive cards displaying visitor photo, name, status pill, and quick-action buttons (`[Approve Entry]`). |
| **Pass Badge** | Centered high-resolution printable card with QR code and print trigger. | Fullscreen mobile pass formatted for Apple Wallet / Google Wallet display at turnstiles. |

---

## 6. Confirmed Findings vs. Assumptions

### Confirmed Evidence:
1. **NIC Swagatam:** Confirmed that gate security uses a dedicated scanning interface with "Proceed to Scan", "Mark as IN", and "Mark as OUT". Confirmed that citizen registration requires mobile OTP.
2. **Technopark VMS:** Confirmed that approved visitors receive an SMS containing a web pass URL and a 5-digit numeric token. Confirmed self-service reception kiosks support non-smartphone users.
3. **Zoho Creator:** Confirmed tablet kiosk check-in flow with camera selfie capture, digital NDA signature, and automated host alerts.
4. **W3C Standards:** Confirmed that mobile web browsers cannot execute continuous background location tracking after tab suspension.

### Assumptions Formally Refuted:
1. *Assumption:* Commercial visitor management systems already allow a coordinator to scan group member faces on one smartphone.  
   **Evidence:** False. Not a single researched commercial or government system supports this workflow. All systems force individual kiosk queuing or administrative pre-registration.
2. *Assumption:* Web applications can track visitors as they walk around campus in the background.  
   **Evidence:** False. Modern mobile OS security models completely suspend web page location polling once the device locks or the browser tab loses focus.

---

## 7. Evidence Gaps

The following architectural areas could not be verified in public documentation or live trials:
1. **NIC Swagatam Internals:** Proprietary server-side face-matching algorithms (if any) used by police verification units are classified and not publicly documented.
2. **Technopark Boom Barrier PACS:** The exact hardware communication protocol (RS-485 vs. Wiegand vs. IP relay) linking the Technopark gate software to physical boom barriers is absent from Document 161.pdf.
3. **IXM TITAN Firmware:** The internal neural network architecture used by Invixium for liveness anti-spoofing is proprietary intellectual property.

---

## 8. Proposed CampusPass Original Website Structure

Based on the synthesis of Swagatam's gate security governance, Technopark's link-driven mobile distribution, and Zoho Creator's clean component design, CampusPass is structured into **five decoupled functional interfaces**:

```
CAMPUSPASS ARCHITECTURAL SUITE
├── Interface A: Public Visitor Interface (Self-Service)
├── Interface B: Team Leader Coordinator Interface
├── Interface C: Individual Member Verification Interface (Mobile Link)
├── Interface D: Gate Security Staff Interface (Command Dashboard)
└── Interface E: Institutional Administrator Interface
```

### Detailed Structure:

#### Interface A: Public Visitor Interface (Mobile Web)
* `A.1 WelcomeScreen`: Static Gate QR landing, persona selector (*Individual* vs. *Group*), institutional branding.
* `A.2 IndividualRegistrationWizard`: 5-step onboarding:
  1. *Details:* Name, phone, company, host, purpose.
  2. *Minor Protection:* Conditional parental authorization prompt for visitors $<18$.
  3. *Face Capture:* WebRTC camera ingestion with single-face validation.
  4. *Phone OTP:* 6-digit SMS code validation.
  5. *GPS Geofence:* Browser location verification against campus radius.
* `A.3 DigitalBadgeView`: Printable pass with tamper-evident gate QR token.

#### Interface B: Team Leader Coordinator Interface (Mobile Web)
* `B.1 GroupSetupForm`: Institution/company header, purpose, host department, dynamic member roster builder.
* `B.2 SequentialFaceScanner`:
  - Camera viewport with oval frame guide.
  - Heuristic single-face validator.
  - Perceptual `dHash` duplicate detector.
  - Sound effect feedback (880 Hz beep).
  - Member queue progression controller (`[Scan Face Now]` ➔ `[Add Next Member]`).
  - Fallback triggers: *Demo Simulator* and *Manual Override*.
* `B.3 GroupAuditReviewScreen`:
  - Consolidated audit dossier of all members.
  - Verification badges (*Face Scanned*, *OTP Verified*, *GPS Granted*).
  - Member edit, remove, and rescan controls.
  - `[Submit Group Registration]` action button.

#### Interface C: Individual Member Verification Interface (Expiring Token Link)
* *Route:* `https://campuspass.institution.edu/?token=[HMAC]&visitorId=[ID]`
* `C.1 MemberAuthScreen`: Displays member name and Group ID; requests phone OTP entry.
* `C.2 MemberGpsScreen`: Location consent explanation, active geofence coordinate capture, and companion Android app background tracking disclaimer.
* `C.3 MemberPassConfirmation`: Individual electronic badge confirmation.

#### Interface D: Gate Security Staff Interface (Security Command Center)
* `D.1 DashboardHeader`: Live operational indicators and quick-refresh controls.
* `D.2 SummaryKpiRow`: 5 metric cards (*Total Registered*, *Currently Inside*, *Exited*, *Pending Verification*, *Active Groups*).
* `D.3 FilterToolbar`: Search input (Name/Phone/ID), Group filter dropdown, and Status filter dropdown.
* `D.4 MasterVisitorGrid`:
  - Columns: Photo Thumbnail, Name & Phone, Group/Company, Face Status, OTP Status, GPS Status, Timestamps, Entry Status.
  - Gate Actions: `[Approve Entry]` (issues `VisitRecord`) and `[Record Exit]`.
* `D.5 VisitorDossierModal`: Detailed history, reported GPS coordinates, host information, and manual physical-ID override button.

#### Interface E: Institutional Administrator Interface
* `E.1 CampusGeofenceManager`: Configures campus center coordinates and geofence radius.
* `E.2 DataRetentionManager`: Schedules automated 7-day biometric and visit log purge.
* `E.3 MinorAuditInspector`: Specialized view for verifying parental consent records.
* `E.4 ComplianceExporter`: Full CSV export for statutory school/college security reporting.

---

## 9. Recommended Reusable UI Components

To maintain consistent styling, accessibility, and high performance across all five interfaces, the following component library is recommended:

```
src/components/
├── common/
│   ├── Button.tsx            # Primary, secondary, danger, and ghost styles with loading states
│   ├── InputField.tsx        # Styled input with floating labels, validation errors, and regex helpers
│   ├── SelectDropdown.tsx   # Custom accessible dropdown with search capability
│   ├── StatusBadge.tsx       # Standardized status pills (Emerald=Verified, Amber=Pending, Red=Failed)
│   ├── ModalDialog.tsx       # Accessible modal backdrop with focus trapping and ESC-to-close
│   └── MetricCard.tsx        # KPI summary card with trend indicator and icon container
├── camera/
│   ├── CameraViewport.tsx    # Responsive video element with WebRTC lifecycle management
│   ├── OvalReticle.tsx       # Darkened SVG vignette with glowing laser scan line and corner targets
│   ├── FaceFeedbackHud.tsx   # Dynamic pill banner displaying real-time detection status
│   └── DemoFaceSimulator.tsx # Animated canvas fallback for camera-less testing environments
├── security/
│   ├── DigitalPassBadge.tsx  # Printable electronic visitor badge with SVG QR code token
│   ├── MaskedPhoneSpan.tsx   # Reusable privacy-preserving phone formatter (+91 98*** **210)
│   └── VisitorDossier.tsx    # Modal inspector displaying full visitor audit attributes
└── layout/
    ├── Navbar.tsx            # Campus branding, gate QR popover trigger, live inside counter
    └── Footer.tsx            # Data retention notice, security desk hotline, privacy policy links
```

---

## 10. How the Proposed Structure Solves the Complete Workflow

The proposed CampusPass structure uniquely resolves the core operational challenges identified in the REA research:

1. **Queue Elimination:** Group members do not queue at a reception desk or individual kiosks. The team leader handles data entry and camera scanning in parallel while the group stands together at the campus gate.
2. **Zero-Trust Identity Assurance:** The team leader cannot forge attendance or register phantom visitors because **Interface C** requires each member to open an independent expiring link, verify their phone via SMS OTP, and grant location access on their personal device.
3. **Institutional Security Governance:** Unlike consumer check-in tools, completing registration does not grant entrance. The **Security Staff Interface (Interface D)** requires a human security officer to visually inspect the live visitor against the captured face photo and click `[Approve Entry]`, issuing an immutable `VisitRecord`.
4. **Legal Biometric Compliance:** The structure separates optical face detection (for single-face framing and duplicate hash prevention) from automated biometric identification, preserving human-supervised gate authorization and adhering to child privacy regulations (COPPA/FERPA).
5. **Architectural Realism:** By openly separating point-in-time web geofencing from continuous native background tracking, the structure avoids fragile browser workarounds while outlining a clear roadmap for the companion Android app.
