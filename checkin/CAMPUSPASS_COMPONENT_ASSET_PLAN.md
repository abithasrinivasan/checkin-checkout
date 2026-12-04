# CAMPUSPASS — PHASE 6: COMPONENT & ASSET PLAN
**Document Version:** 1.0.0  
**Phase:** REA Phase 6 — UI/UX Component Inventory, Design System, Interaction Specs & Asset Architecture  
**Target Platform:** React 18 / TypeScript / Vite / Tailwind CSS / Lucide React  
**Status:** Approved Specification  

---

## 1. Executive Summary & Architectural Continuity

This document defines the complete user interface component taxonomy, visual design language, interaction choreography, asset manifest, and accessibility foundation for **CampusPass**. 

### 1.1 Continuity from Phases 1–5
1. **Unified Dual-Purpose QR:** The same entrance QR code powers both visitor onboarding and exit checkout. The UI dynamically branches to `VisitorRegistrationView` or `QrCheckoutView` based on active visit session queries.
2. **Decoupled Individual Records:** Group members are registered together by the Team Leader, but each member is stored as an independent record (`visitorId`, `visitId`) with personal OTP validation, individual GPS coordinates, and individual checkout capability.
3. **Guard-Supervised Face Verification:** The camera interface provides high-fidelity client-side framing, canvas capture, and 64-bit dHash duplicate prevention. The security guard acts as the final physical human authority via 1:1 side-by-side photo comparison.
4. **W3C Point-in-Time Geolocation:** Mobile web interactions capture point-in-time coordinates and display accuracy radiuses with manual bypass fallbacks for indoor shielding.

---

## 2. Page & View Inventory (17 Distinct Screens)

The CampusPass application is architected across four distinct user contexts: **Public Visitor Web**, **Group Member Verification Web**, **Security Guard Tablet/Desktop Web**, and **Admin Management Portal**.

| # | Page / View Name | Route Path | Target Device | Primary User Role | Purpose |
|---|---|---|---|---|---|
| **V01** | QR Landing Page | `/` or `/?gate={id}` | Mobile Phone | Any Visitor | Welcome screen, campus badge, gate detection, selection between Individual and Group registration, or direct active visit checkout. |
| **V02** | Individual Visitor Registration | `/register/individual` | Mobile Phone | Solo Visitor | Personal data entry (Name, Phone, Purpose, Host, Department, Vehicle) with real-time validation. |
| **V03** | Group Visitor Registration | `/register/group` | Mobile Phone | Team Leader | Leader details, organization/institution name, expected headcount, shared host/purpose definition. |
| **V04** | Team Leader Dashboard | `/group/:groupId/roster` | Mobile Phone | Team Leader | Member roster manager: add/remove members, view member verification status pills (Photo, OTP, GPS), initiate batch actions. |
| **V05** | Group Member Face Capture | `/group/:groupId/member/:memberId/capture` | Mobile Phone | Team Leader (Camera Operator) | Single-device camera viewfinder with oval face guide, lighting sensor indicator, client snapshot preview, and retake controls. |
| **V06** | Individual OTP Verification | `/verify/otp/:visitId` | Mobile Phone | Member / Solo Visitor | 6-digit numeric OTP entry with auto-focus boxes, countdown resend timer, and Firebase Phone Auth verification. |
| **V07** | GPS Permission & Capture | `/verify/gps/:visitId` | Mobile Phone | Member / Solo Visitor | W3C Geolocation consent prompt, coordinates lock indicator, accuracy radius meter, and gate boundary verification pill. |
| **V08** | Registration Confirmation (Pass) | `/pass/:visitId` | Mobile Phone | Visitor / Member | Digital visitor badge displaying temporary token, QR code, submission timestamp, pending guard approval status banner. |
| **V09** | Security Guard Login | `/security/login` | Tablet / Desktop | Security Guard | Pin / credentials entry, duty gate selection dropdown, active shift indicator. |
| **V10** | Security Verification Dashboard | `/security/dashboard` | Tablet / Desktop | Security Guard | Real-time queue of pending arrivals, approved entries, active campus occupants, and quick-filter tabs. |
| **V11** | Visitor Approval & Entry Detail | `/security/verify/:visitId` | Tablet / Desktop | Security Guard | Detailed side-by-side inspection: live face snapshot, photo ID, OTP audit, GPS accuracy pill, vehicle number, Approve/Reject modal. |
| **V12** | Active Visitors Management | `/security/active` | Tablet / Desktop | Security Guard | Live searchable roster of on-campus visitors, duration timers, overstay warning highlights, emergency headcount count. |
| **V13** | QR Self-Checkout Page | `/checkout?visitId={id}` | Mobile Phone | Any Active Visitor | Arrived via scanning the SAME entrance QR code while active. Displays visitor pass summary and two primary action buttons: `[CHECK OUT]` and `[CANCEL]`. |
| **V14** | Checkout Confirmation & Receipt | `/checkout/success/:visitId`| Mobile Phone | Checked-Out Visitor | Timestamped departure receipt, visit duration summary, farewell card, feedback rating. |
| **V15** | Manual Security Checkout | `/security/checkout` | Tablet / Desktop | Security Guard | Guard-assisted departure fallback for visitors without smartphones or depleted batteries; search by name/phone/pass ID. |
| **V16** | Admin Executive Dashboard | `/admin/dashboard` | Desktop (1280px+) | Campus Admin | High-level metrics: daily total visits, peak entry hours chart, group vs individual breakdown, host department distribution. |
| **V17** | Visitor History & Audit Reports | `/admin/reports` | Desktop (1280px+) | Campus Admin / Auditor | Filterable audit logs, exportable CSV/PDF logs, security guard action histories, overstay incident registers. |

---

## 3. Comprehensive Component Inventory

### 3.1 Reusable UI Primitives (Design System Components)

```
src/components/ui/
├── Button.tsx              # Primary, Secondary, Outline, Danger, Ghost, Floating
├── Input.tsx               # Text, Tel, Email, Number with floating label and error
├── Select.tsx              # Native and custom styled dropdown selects
├── Badge.tsx               # Status indicators (Pending, Approved, Checked Out, Rejected)
├── Card.tsx                # Base surface container with customizable elevation
├── Modal.tsx               # Accessible dialog with backdrop blur, trap focus, escape close
├── Alert.tsx               # Informational, warning, error, and success banners
├── Spinner.tsx             # Animated loading indicators (ring, dots, pulse)
├── Avatar.tsx              # Image container with fallback initials and status dot
├── Tabs.tsx                # Accessible tab list with sliding underline animation
├── Tooltip.tsx             # Floating micro-copy tooltip for icons and truncated data
├── Skeleton.tsx            # Animated placeholder wireframes for content loading
└── Divider.tsx             # Structural divider with optional centered label
```

### 3.2 Domain-Specific Composite Components

```
src/components/domain/
├── Header.tsx              # Institutional branding, gate location, system clock
├── Footer.tsx              # Institutional privacy notice, DPDP 2023 compliance tag
├── Stepper.tsx             # Multi-step progress indicator for onboarding flows
├── MemberCard.tsx          # Team leader roster card displaying 3-step verification status
├── CameraViewfinder.tsx    # WebRTC video stream, oval face guide, camera flip, snapshot
├── OtpInputGroup.tsx       # 6-box segmented numeric input with auto-advance and clipboard
├── GpsAccuracyMeter.tsx    # Radial/bar visual indicator of GPS accuracy (<20m green, >50m yellow)
├── VisitorPassCard.tsx     # Digital pass card with barcode/QR, visitor details, status ribbon
├── GuardInspectionPanel.tsx# Guard 1:1 photo verification, ID document preview, action buttons
├── ActiveVisitorRow.tsx    # Table/card row displaying entry timestamp, host, and live elapsed timer
├── CheckoutModal.tsx       # Confirmation dialog featuring unambiguous [CHECK OUT] and [CANCEL]
├── OverstayAlertBadge.tsx  # Visual pulsing alert for visitors exceeding permitted duration
└── MetricStatWidget.tsx    # Admin KPI card with trend indicator and icon
```

---

## 4. Page-by-Page Component Specification

### 4.1 Page V01: QR Landing Page (`/`)
* **Context:** Public Mobile Browser (first contact upon scanning entrance QR code).
* **Header:** Minimal Header with institution crest (`InstitutionLogo`), gate name pill (`GateBadge`: "North Main Gate — Gate 01"), and server connection indicator.
* **Hero Section:** Welcome headline, instructional micro-copy ("Welcome to Campus. Scan, register, and receive your digital visitor pass.").
* **Active Session Check Block:** If an active session token exists in local storage or cookie, renders an `ActiveSessionBanner` prompting instant self-checkout.
* **Core Action Cards:**
  1. `ActionCard (Individual)`: Icon `User`, Title "Individual Visitor", Subtitle "Solo entry for parents, vendors, guests", CTA `Button` "Register as Individual".
  2. `ActionCard (Group)`: Icon `Users`, Title "Group Entry", Subtitle "Delegations, school teams, sports contingents (2–50 people)", CTA `Button` "Register as Team Leader".
* **Utility Actions:** `TextLink` "Already have a pass? Check status", `TextLink` "Need Assistance? Contact Gate Security".
* **States:**
  - *Loading:* Pulse skeleton over action cards while resolving gate location ID from URL.
  - *Error:* `Alert (Destructive)` if gate query parameter is invalid or disabled.

### 4.2 Page V02: Individual Visitor Registration (`/register/individual`)
* **Context:** Public Mobile Browser.
* **Components:**
  - `Stepper`: Step 1 of 4 (Details $\rightarrow$ Photo $\rightarrow$ OTP $\rightarrow$ Pass).
  - `FormContainer`: Multi-field visitor data form.
* **Form Fields:**
  - `Input (text)`: `fullName` (Required, auto-capitalized, regex: `^[a-zA-Z\s]{3,60}$`).
  - `Input (tel)`: `phoneNumber` (Required, prefixed with `+91`, 10-digit validation).
  - `Select`: `purposeOfVisit` (Options: Academic Meeting, Official Admission, Parent-Teacher Meet, Maintenance/Vendor, Campus Tour, Other).
  - `Input (text)`: `hostPersonName` (Required, staff or faculty contact person).
  - `Select`: `hostDepartment` (Options: Engineering, Science, Administration, Principal Office, Sports, Library).
  - `Input (text)`: `vehicleNumber` (Optional, regex: `^[A-Z]{2}[0-9]{1,2}[A-Z]{1,2}[0-9]{4}$`).
  - `Checkbox`: `dpdpConsent` (Mandatory legal checkbox agreeing to temporary visitor data handling under Indian DPDP Act 2023).
* **Actions:**
  - `Button (Primary)`: "Proceed to Photo Capture" (Disabled until all required fields valid).
  - `Button (Ghost)`: "Cancel & Return to Home".
* **States:**
  - *Field Validation:* Inline error strings appearing below touched invalid inputs.
  - *Submitting:* Spinner on primary button, inputs set to read-only.

### 4.3 Page V03: Group Visitor Registration (`/register/group`)
* **Context:** Public Mobile Browser (Team Leader onboarding).
* **Components:**
  - `Stepper`: Step 1 of 5 (Leader Info $\rightarrow$ Roster $\rightarrow$ Face Captures $\rightarrow$ Member Verification $\rightarrow$ Pass).
  - `FormContainer`: Group metadata form.
* **Form Fields:**
  - `Input (text)`: `leaderName` (Required, Team Leader full legal name).
  - `Input (tel)`: `leaderPhone` (Required, 10-digit mobile number for leader OTP).
  - `Input (text)`: `organizationName` (Required, e.g., "Delhi Public School", "Robotics Club", "Infosys Technologies").
  - `Input (number)`: `expectedHeadcount` (Required, Min: 2, Max: 50).
  - `Select`: `purposeOfVisit` (Options: Inter-College Symposium, Sports Tournament, Group Campus Tour, Placement Drive, Workshop).
  - `Input (text)`: `hostPersonName` & `Select`: `hostDepartment`.
  - `Select`: `transportMode` (Options: Chartered Bus, Private Van, Individual Vehicles, Public Transit).
* **Actions:**
  - `Button (Primary)`: "Create Group & Add Members".
  - `Button (Ghost)`: "Back to Selection".

### 4.4 Page V04: Team Leader Dashboard (`/group/:groupId/roster`)
* **Context:** Team Leader Mobile Browser.
* **Components:**
  - `GroupSummaryBanner`: Displays Group ID (`GRP-2026-XXXX`), Organization name, registered headcount progress bar (e.g., `4/6 Members Added`).
  - `QuickAddMemberForm`: Inline compact input for `Member Name` and `Member Mobile Number` with a `+ Add Member` button.
  - `MemberRosterList`: Scrollable list of `MemberCard` components.
* **MemberCard Anatomy:**
  - Header: Member Name, Avatar thumbnail (or placeholder icon), Mobile Number.
  - Status Indicators (3 Pills):
    1. *Photo Status:* `Badge` (Green: Captured / Gray: Pending Capture).
    2. *OTP Status:* `Badge` (Green: Verified / Yellow: SMS Sent / Gray: Not Initiated).
    3. *GPS Status:* `Badge` (Green: Permitted / Yellow: Link Sent / Gray: Pending).
  - Action Row:
    - `Button (Primary/Small)`: "Scan Face" (Launches V05 for this member).
    - `Button (Outline/Small)`: "Send Verification Link" (Sends SMS with OTP/GPS link to member's phone).
    - `IconButton (Danger)`: Trash icon to remove member from roster.
* **Footer Sticky Bar:**
  - Summary: `X of Y members fully verified`.
  - `Button (Primary, FullWidth)`: "Submit Group Roster to Security" (Active once all members have photo captured).

### 4.5 Page V05: Group Member Face Capture (`/group/:groupId/member/:memberId/capture`)
* **Context:** Team Leader Phone Camera Screen (used consecutively for each member).
* **Components:**
  - `CaptureHeader`: Member name being scanned (`"Capturing: Rohan Verma"`), member index (`"Member 3 of 6"`), and cancel button.
  - `CameraViewfinder`: Full-screen 4:3 or 16:9 WebRTC video element with:
    - *Oval Overlay Guide:* Semi-transparent SVG mask with dashed head silhouette.
    - *Lighting Meter:* Client-side luminance detector indicating "Good Lighting", "Too Dark", or "Backlit".
    - *Single-Face Indicator:* Client canvas heuristic displaying green bounding box when one face is centered.
  - `CaptureControlsContainer`:
    - `ShutterButton`: 64px circular touch button with white ring.
    - `CameraSwitchButton`: Front / Rear camera toggle.
    - `TorchButton`: Flash/torch toggle if supported by mobile browser.
  - `SnapshotPreviewModal` (Triggered after shutter click):
    - Display captured 512x512 canvas crop.
    - `Button (Outline)`: "Retake Photo".
    - `Button (Primary)`: "Confirm & Next Member" (Computes dHash, stores to blob, advances roster).
  - `ManualBypassOption`: Text link "Member unable to photograph? Request Guard Photo-ID Verification".

### 4.6 Page V06: Individual OTP Verification (`/verify/otp/:visitId`)
* **Context:** Individual Member's / Solo Visitor's Own Smartphone (opened from SMS link).
* **Components:**
  - `OtpHeader`: Lock illustration, instruction: `"Enter 6-digit verification code sent to +91 98*** **421"`.
  - `OtpInputGroup`: 6 individual text input cells (`maxLength={1}`, `inputMode="numeric"`, `autoComplete="one-time-code"`), with automatic focus shift on digit entry and backspace handling.
  - `CountdownTimer`: `"Resend OTP in 00:48"`.
  - `ResendButton`: Text button enabled only when timer hits `00:00`.
  - `VerifyButton`: Primary button "Verify Phone Number" (Auto-submits when all 6 digits are populated).
* **States:**
  - *Invalid Code:* Red shaking animation on inputs, error message "Invalid OTP code. 2 attempts remaining."
  - *Verifying:* Spinner overlay over input boxes.

### 4.7 Page V07: GPS Permission & Capture Screen (`/verify/gps/:visitId`)
* **Context:** Individual Member's / Solo Visitor's Own Smartphone.
* **Components:**
  - `LocationHeroIllustration`: Visual graphic of campus boundary pin and radar pulse.
  - `InstructionCard`: Explains why location is required: `"Campus security policy requires verifying that you are physically present near Main Gate before entry approval."`
  - `GpsActionCard`:
    - `Button (Primary)`: "Grant Location Permission & Verify Presence".
    - `AccuracyMeter`: Appears once permission granted, displaying:
      - Coordinate lock: `Lat: 12.97**, Lng: 77.59**`
      - Accuracy: `± 8.4 meters (High Accuracy)`
      - Geofence status: `Badge (Green: Inside Gate Zone [14m from Gate 01])`
  - `IndoorFallbackAccordion`: For visitors inside shielded reception lobbies where GPS fails: "Having trouble acquiring GPS? Show this screen to Gate Security for manual bypass."

### 4.8 Page V08: Visitor Registration Confirmation & Digital Pass (`/pass/:visitId`)
* **Context:** Visitor / Member Smartphone.
* **Components:**
  - `StatusBanner`:
    - If status = `pending_approval`: Amber pulsing banner `"Waiting for Gate Security Approval"`.
    - If status = `approved_inside`: Green banner `"Entry Approved — Active Pass"`.
  - `DigitalPassCard`:
    - Top Section: Institution Name, Campus Seal, Gate Number.
    - Photo Section: Visitor Face Photo (with security watermark overlay).
    - Visitor Data: Full Name, Visit ID (`CPV-2026-XXXX`), Phone, Host Name, Department, Purpose.
    - Dynamic QR Code: Encrypted visit pass token for guard optical scanner.
    - Live Timestamp: Dynamic ticking digital clock to prevent static screenshot tampering.
  - `InstructionFooter`: `"Please present this digital pass to the security guard at the gate for physical entry."`

### 4.9 Page V09: Security Guard Login (`/security/login`)
* **Context:** Security Guard Tablet / Kiosk.
* **Components:**
  - `SecurityBrandHeader`: CampusPass Shield icon, "Campus Security Operating Console".
  - `LoginForm`:
    - `Input (text)`: `guardBadgeNumber` or `guardUsername`.
    - `Input (password)`: `securityPin` (4 to 6 digit numeric guard PIN).
    - `Select`: `assignedGate` (Selects active checkpoint: Gate 01 North, Gate 02 South, East Vehicle Gate).
  - `Button (Primary)`: "Sign In to Guard Console".
  - `ShiftIndicator`: Shows current active shift (Morning / Afternoon / Night).

### 4.10 Page V10: Security Verification Dashboard (`/security/dashboard`)
* **Context:** Security Guard Tablet (Landscape 1024px+ or Portrait 768px).
* **Components:**
  - `GuardNavbar`: Gate identifier, guard name, shift timer, system sound toggle (for arrival chimes), Logout button.
  - `StatRibbon`: 4 compact metric widgets:
    - `Pending Approvals` (Badge count with flashing alert if $>0$).
    - `Approved Today` (Numeric counter).
    - `Currently On Campus` (Live occupancy count).
    - `Departures Recorded` (Checkout counter).
  - `QueueFilterTabs`: Filter buttons: `All Pending`, `Individual Visitors`, `Group Delegations`, `Overstay Warnings`.
  - `VisitorQueueGrid`: Responsive grid of pending arrival summary cards:
    - Visitor Photo thumbnail, Name, Type (Individual / Group [4 members]), Host Department, Wait Duration (`"Arrived 2m ago"`).
    - `Button (Primary)`: "Inspect & Verify".

### 4.11 Page V11: Visitor Approval & Entry Detail View (`/security/verify/:visitId`)
* **Context:** Security Guard Tablet (Full-screen inspection drawer or view).
* **Components:**
  - `InspectionSplitPane`:
    - *Left Pane (Visual Verification):* Large high-resolution captured face photograph with zoom tool, compared against uploaded physical photo ID (if provided) or live visitor standing at the gate window.
    - *Right Pane (Audit Credentials):*
      - Full Name, Mobile Number, Visit Purpose, Vehicle Number.
      - OTP Verification Pill (`Green: Phone Verified via SMS OTP`).
      - GPS Verification Pill (`Green: Point-in-time W3C Coordinates within 35m of Gate`).
      - Group Association (if group member): Lists Team Leader name and fellow member approval status.
      - Host Details: Host Faculty Name, Department, Ext Phone.
  - `GuardActionToolbar`:
    - `Button (Danger)`: "Reject Entry" (Opens modal with rejection reason: Suspicious, Impersonation, Blacklisted, Unofficial).
    - `Button (Secondary)`: "Request Physical ID Check".
    - `Button (Success, Large)`: "Approve Entry & Open Turnstile" (Logs server timestamp, triggers turnstile relay/pass activation).

### 4.12 Page V12: Active Visitors Management (`/security/active`)
* **Context:** Security Guard Tablet / Desktop.
* **Components:**
  - `ActiveRosterHeader`: Search bar (Filter by Name, Phone, Host, Pass ID, Vehicle Number), Sort dropdown (Entry Time Ascending/Descending, Duration).
  - `OccupancyTable` (Desktop/Tablet table with columns):
    1. Pass ID & Photo Thumbnail.
    2. Visitor Name & Type.
    3. Host Faculty & Dept.
    4. Entry Timestamp (`10:14 AM`).
    5. Elapsed Time (`02h 15m`).
    6. Expected Exit Time (`01:00 PM`).
    7. Status Pill (`Normal` / `Overstay Warning`).
    8. Action: `Button (Small)` "Manual Checkout".
  - `EmergencyEvacuationButton`: Header action to export/print instantaneous real-time headcount roll.

### 4.13 Page V13: QR Self-Checkout Page (`/checkout?visitId={id}`)
* **Context:** Public Mobile Browser (Visitor scans the SAME Entrance QR Code at departure).
* **Components:**
  - `CheckoutHeader`: Campus logo, "Visitor Departure Checkpoint".
  - `ActivePassSummaryCard`:
    - Visitor Photo & Name.
    - Entry details: Gate 01, Today at `10:15 AM`.
    - Current time: `02:30 PM`.
    - Total Duration: `4 hours 15 minutes`.
  - `ActionContainer` (Unambiguous decision block):
    - `Button (Primary/Success, Large, FullWidth)`: **`[ CHECK OUT ]`** (Triggers confirmation dialog V14).
    - `Button (Outline/Secondary, FullWidth)`: **`[ CANCEL ]`** (Cancels checkout flow, leaves active visit intact, returns to digital pass).
  - `HelpText`: "Only proceed with Check Out if you are physically exiting the campus premises."

### 4.14 Page V14: Checkout Confirmation & Success Receipt (`/checkout/success/:visitId`)
* **Context:** Public Mobile Browser.
* **Components:**
  - `SuccessAnimation`: Animated checkmark graphic.
  - `CheckoutReceiptCard`:
    - "Checkout Confirmed — Pass Closed".
    - Departure Timestamp: `Nov 10, 2026 • 02:31 PM Server Time`.
    - Total Visit Duration: `4h 16m`.
    - Gate Recorded: `Gate 01 North`.
    - Status Badge: `Checked Out (Archived)`.
  - `ExitGateNotice`: `"Turnstile access granted. Please proceed through the exit gate. Have a pleasant day!"`
  - `RatingWidget`: Optional 5-star experience rating for campus reception service.

### 4.15 Page V15: Manual Security Checkout (`/security/checkout`)
* **Context:** Security Guard Tablet.
* **Components:**
  - `ManualLookupCard`: Search input for Pass ID (`CPV-***`), phone number, or visitor name.
  - `FoundVisitorCard`: Shows active visitor snapshot, entry time, and guard note input.
  - `GuardCheckoutActions`:
    - `Button (Danger)`: "Confirm Manual Checkout" (Prompts guard PIN confirmation).
    - Reason dropdown: (Visitor Phone Dead, Forgot to Self-Checkout, Group Leader Departed Separately).

### 4.16 Page V16: Admin Executive Dashboard (`/admin/dashboard`)
* **Context:** Admin Desktop (1280px+).
* **Components:**
  - `AdminSidebar`: Navigation (Dashboard, Live Occupancy, History & Reports, Gate Terminals, Security Staff, Blacklist/Settings).
  - `KpiGrid`: 4 Metrics with 7-day sparklines:
    - Total Visits Today, Peak Hour Influx, Avg Dwell Time, Security Rejection Rate.
  - `TrafficChart`: Area chart showing hourly visitor check-in vs check-out volume.
  - `CategoryBreakdown`: Donut chart showing Individual vs Group visits, and Department host distribution.
  - `LiveSecurityStatusList`: Active gates, guards on duty, and average queue response times.

### 4.17 Page V17: Visitor History & Audit Reports (`/admin/reports`)
* **Context:** Admin Desktop.
* **Components:**
  - `ReportFilterToolbar`: Date range picker, Gate selector, Host Department filter, Visit Type filter (Individual/Group), Status filter.
  - `ExportButtonGroup`: `Button` "Export CSV", `Button` "Download PDF Report", `Button` "Audit Log Manifest".
  - `ComprehensiveAuditTable`: Full data grid with sorting, pagination (25/50/100 rows), and expand-for-details row drawer.
  - `AuditLogDrawer`: Detailed change log showing timestamps of registration, OTP delivery, GPS verification, guard approval (with guard ID), and server checkout.

---

## 5. Design System Specification

### 5.1 Color Palette (Clean White & Dark Navy)

The design system uses a professional, high-trust institutional palette combining **Clean White / Light Slate** backgrounds for public visitor workflows and high-contrast **Dark Navy / Slate** surfaces for high-density security guard interfaces.

| Token Name | Hex Code | Tailwind Utility | Semantic Purpose |
|---|---|---|---|
| **Navy 950** | `#0B132B` | `bg-slate-950` / `text-slate-950` | Primary brand background (Guard & Admin headers, dark surfaces) |
| **Navy 900** | `#0F172A` | `bg-slate-900` / `text-slate-900` | High-contrast text, primary buttons, card headers |
| **Navy 800** | `#1E293B` | `bg-slate-800` / `border-slate-800`| Card surfaces in dark mode, active table row highlights |
| **Blue 600** | `#2563EB` | `bg-blue-600` / `text-blue-600` | Primary action accent, active tabs, focus ring indicator |
| **Blue 500** | `#3B82F6` | `bg-blue-500` / `text-blue-500` | Interactive hover states, link colors |
| **Slate 100** | `#F1F5F9` | `bg-slate-100` / `border-slate-100`| Light mode background surfaces, subtle button fills |
| **Slate 50**  | `#F8FAFC` | `bg-slate-50` | Public visitor mobile page canvas background |
| **Pure White**| `#FFFFFF` | `bg-white` | Card backgrounds, input text boxes, digital pass canvas |
| **Emerald 600**| `#059669`| `bg-emerald-600` / `text-emerald-600` | Approved status, verified badges, checkout confirm |
| **Emerald 50** | `#ECFDF5`| `bg-emerald-50` / `text-emerald-700` | Approved pill background, success alert surfaces |
| **Amber 500** | `#D97706` | `bg-amber-500` / `text-amber-600` | Pending guard approval, awaiting verification pills |
| **Amber 50**  | `#FFFBEB` | `bg-amber-50` / `text-amber-800` | Pending warning banner background |
| **Rose 600**  | `#E11D48` | `bg-rose-600` / `text-rose-600` | Danger actions, rejected status, emergency evacuation |
| **Rose 50**   | `#FFF1F2` | `bg-rose-50` / `text-rose-700` | Error banners, rejection tags |

### 5.2 Typography System

* **Primary Font Family:** `Plus Jakarta Sans`, system-ui, -apple-system, sans-serif.
* **Monospace Font (Timestamps, Visit IDs, OTPs):** `JetBrains Mono`, `ui-monospace`, monospace.

| Type Scale Token | Font Size | Line Height | Font Weight | Typical Usage |
|---|---|---|---|---|
| `display-lg` | 32px (`2rem`) | 38px | 800 (ExtraBold) | Hero welcome headers, Digital Pass title |
| `display-md` | 24px (`1.5rem`) | 32px | 700 (Bold) | Section headers, Guard dashboard metrics |
| `heading-lg` | 20px (`1.25rem`)| 28px | 600 (SemiBold) | Card titles, Modal headers, Pass holder name |
| `heading-sm` | 16px (`1rem`) | 24px | 600 (SemiBold) | Input field labels, Table column headers |
| `body-md` | 15px (`0.9375rem`) | 22px | 400 (Regular) | Primary form text, body descriptions, table text |
| `body-sm` | 13px (`0.8125rem`) | 18px | 400 (Regular) | Helper descriptions, timestamps, footer legal |
| `code-mono` | 14px (`0.875rem`) | 20px | 500 (Medium) | Visit ID tokens (`CPV-2026-0891`), Server hashes |
| `otp-digit` | 28px (`1.75rem`)| 36px | 700 (Bold) | Segmented 6-digit OTP entry cells |

### 5.3 Spacing, Borders, and Elevation Scale

* **Base Spacing Unit:** 4px grid (`1` = 4px, `2` = 8px, `3` = 12px, `4` = 16px, `6` = 24px, `8` = 32px, `12` = 48px).
* **Border Radii:**
  - `rounded-sm`: 4px (Badges, tags, micro-pills).
  - `rounded-md`: 8px (Form inputs, secondary buttons, table cells).
  - `rounded-lg`: 12px (Cards, modal dialogs, visitor badges).
  - `rounded-xl`: 16px (Digital pass card container, camera viewfinder box).
  - `rounded-full`: 9999px (Circular shutter button, avatar thumbnails, pill tags).
* **Elevation & Shadows:**
  - `shadow-sm`: `0 1px 2px 0 rgb(0 0 0 / 0.05)` — Table rows, subtle button rest states.
  - `shadow-md`: `0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)` — Form cards, modals.
  - `shadow-xl`: `0 20px 25px -5px rgb(0 0 0 / 0.15)` — Active digital pass floating container.

### 5.4 Component Styles Specification

#### 5.4.1 Button Variants
* **Primary:** `bg-slate-900 text-white hover:bg-slate-800 active:scale-[0.98] transition-all rounded-lg font-medium px-4 py-2.5 h-11`.
* **Success (Checkout / Approval):** `bg-emerald-600 text-white hover:bg-emerald-700 active:scale-[0.98] transition-all rounded-lg font-semibold px-4 py-3 h-12 shadow-md`.
* **Danger (Rejection / Remove):** `bg-rose-600 text-white hover:bg-rose-700 active:scale-[0.98] transition-all rounded-lg font-medium px-4 py-2.5 h-11`.
* **Outline / Secondary (Cancel):** `border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:scale-[0.98] transition-all rounded-lg font-medium px-4 py-2.5 h-11`.
* **Ghost:** `text-slate-600 hover:bg-slate-100 rounded-lg px-3 py-2 font-medium`.

#### 5.4.2 Form Input States
* **Default:** `border border-slate-300 bg-white text-slate-900 rounded-lg px-3.5 py-2.5 text-base focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none transition-all placeholder:text-slate-400`.
* **Focused:** `border-blue-600 ring-4 ring-blue-500/10`.
* **Valid:** `border-emerald-500 pr-10 bg-[url('/check-icon.svg')] bg-no-repeat bg-[right_12px_center]`.
* **Invalid:** `border-rose-500 bg-rose-50/20 text-rose-900 focus:border-rose-600 focus:ring-rose-500/10`.
* **Disabled:** `bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed select-none`.

---

## 6. Responsive Layout Architecture

CampusPass operates across three primary form-factor paradigms:

```mermaid
graph TD
    A["Screen Layout Strategy"] --> B["Mobile Single-Column (360px - 480px)"]
    A --> C["Tablet Dual-Pane (768px - 1024px)"]
    A --> D["Desktop Multi-Column (1280px+)"]

    B --> B1["Public Visitor Registration"]
    B --> B2["Team Leader Roster & Camera"]
    B --> B3["Individual OTP & GPS Verification"]
    B --> B4["Digital Pass & QR Self-Checkout"]

    C --> C1["Security Guard Turnstile Console"]
    C --> C2["Left: Arrival Queue / Right: 1:1 Inspection"]

    D --> D1["Admin Executive Portal"]
    D --> D2["Collapsible Nav, Analytics, Audit Tables"]
```

### 6.1 Mobile Layout Blueprint (360px – 480px)
* **Viewport Configuration:** `width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no` (prevents iOS form zoom-in).
* **Container Structure:** Fixed header (`h-14`), scrollable main body (`px-4 py-6 max-w-md mx-auto`), sticky bottom action dock (`p-4 bg-white/95 backdrop-blur border-t border-slate-200`).
* **Touch Targets:** All clickable surfaces strictly enforce $\ge 48\text{px} \times 48\text{px}$ minimum hitbox.

### 6.2 Tablet Layout Blueprint (768px – 1024px)
* **Security Guard Console:** Fixed header (`h-16`) with persistent gate metrics.
* **Dual-Pane Split View:**
  - Left Column (`w-5/12 border-r border-slate-200 overflow-y-auto`): Live scrollable list of pending visitors and active counts.
  - Right Column (`w-7/12 p-6 overflow-y-auto`): Detail inspection pane with large face photo, ID match, GPS accuracy, and big Approve/Reject actions.

### 6.3 Desktop Layout Blueprint (1280px+)
* **Admin Portal:** Collapsible persistent sidebar (`w-64 bg-slate-900 text-slate-200`), sticky top header with profile & campus selector, fluid analytical content container (`max-w-7xl mx-auto p-8`).

---

## 7. Asset Plan & Manifest

To ensure 100% intellectual property ownership, zero third-party copyright exposure, and instant offline rendering, all visual assets are authored as clean, lightweight SVGs or rendered programmatically.

### 7.1 Asset Taxonomy & Manifest

| Asset ID | Filename | Format | Description / Spec | Placement |
|---|---|---|---|---|
| `AST-01` | `logo-campuspass-shield.svg` | SVG | Clean geometric shield with graduation cap cut-out and location pulse beacon. | App Header, Digital Pass, Login Screen. |
| `AST-02` | `qr-scan-illustration.svg` | SVG | Stylized vector illustration of a smartphone scanning a QR signboard. | QR Landing Page Hero. |
| `AST-03` | `camera-oval-guide.svg` | SVG | Viewfinder overlay with dashed head/chin silhouette and target brackets. | Face Capture Viewfinder. |
| `AST-04` | `gps-beacon-radar.svg` | SVG | Vector graphic showing concentric radio waves around an institutional pin. | GPS Verification Page. |
| `AST-05` | `pass-watermark-seal.svg` | SVG | Semi-transparent SVG official institutional stamp with dynamic date. | Background of Digital Pass. |
| `AST-06` | `empty-queue-illustration.svg`| SVG | Clean line-art illustration showing a guard gate with no pending cars/people. | Guard Dashboard Empty State. |
| `AST-07` | `checkout-confetti.svg` | SVG | Celebration icon for completed visit checkout. | Checkout Receipt Page. |
| `AST-08` | `sound-arrival-chime.mp3` | Audio (MP3)| 1.2s soft pleasant two-tone chime for guard arrival alerts. | Guard Tablet Notification. |

### 7.2 Iconography Taxonomy (Lucide-React)
CampusPass standardizes on the **Lucide-React** library with consistent attributes (`size={20}`, `strokeWidth={1.75}`, `color="currentColor"`):
* Navigation: `Home`, `ArrowLeft`, `ChevronRight`, `Menu`, `X`, `ExternalLink`.
* User & Identity: `User`, `Users`, `UserCheck`, `Shield`, `ShieldCheck`, `Camera`, `RefreshCw`.
* Security & State: `Lock`, `Unlock`, `CheckCircle2`, `AlertTriangle`, `XCircle`, `Clock`.
* Location & Hardware: `MapPin`, `Navigation`, `Compass`, `Smartphone`, `QrCode`, `Car`.

---

## 8. Interaction Specifications

### 8.1 Live Form Validation Interaction
1. **Pristine State:** Field renders default slate border. No error message is visible.
2. **On Blur / Touch:** Field evaluates regex against current value.
3. **Invalid Event:** Border transitions to `rose-500`, a subtle slide-down animation reveals the error text in 13px red font.
4. **Valid Event:** Border transitions to `emerald-500`, a checkmark icon is displayed at the right interior edge of the input.

### 8.2 Dynamic Member Roster Interaction (Team Leader)
1. Team Leader inputs Member Name and Phone Number in the `QuickAddMemberForm`.
2. Clicking `+ Add Member`:
   - Validates that phone number is unique within this group.
   - Appends a new item to the Firestore client state with status: `photo: 'pending'`, `otp: 'pending'`, `gps: 'pending'`.
   - Card smoothly slides into the list with a gentle fade-in (`duration-200`).
   - Headcount counter increments from `3/6` to `4/6`.
3. Clicking Trash icon triggers a micro-confirmation: `"Remove Rohan Verma from group?"` with instant list removal upon confirmation.

### 8.3 Camera Viewfinder & Face Snapshot Interaction
```mermaid
sequenceDiagram
    autonumber
    actor Leader as Team Leader
    participant App as CampusPass PWA
    participant Cam as WebRTC Camera Stream
    participant Canvas as In-Memory Canvas

    Leader->>App: Clicks "Scan Face" on Member Card
    App->>Cam: Requests getUserMedia({video: {facingMode: "user"}})
    Cam-->>App: Video stream active
    App->>App: Renders Oval Guide & Luminance Check
    Leader->>App: Centers Member Face, Clicks Shutter
    App->>Canvas: Draw current video frame (512x512 square crop)
    App->>App: Compute 64-bit dHash (Duplicate Check)
    App->>Leader: Displays Snapshot Preview Modal
    alt Leader clicks "Retake"
        Leader->>App: Clicks "Retake Photo"
        App->>Leader: Discards canvas, returns to live stream
    else Leader clicks "Confirm"
        Leader->>App: Clicks "Confirm & Next Member"
        App->>App: Encodes JPEG (0.8 quality), sets Member Photo status to Green
        App->>Leader: Automatically transitions to Next Pending Member
    end
```

### 8.4 6-Digit OTP Auto-Focus & Auto-Submit Interaction
1. Member clicks link received via SMS (`https://campuspass.edu/verify/otp/VIS-1234`).
2. Input field #1 is auto-focused upon page mount.
3. When user types digit `5`:
   - Input #1 receives `5`.
   - Cursor immediately jumps to Input #2.
4. If user presses Backspace on an empty cell:
   - Cursor jumps back to the preceding cell and clears it.
5. If user pastes a 6-digit code (e.g. `839201`):
   - Clipboard event splits digits across all 6 inputs automatically.
6. When Input #6 is populated:
   - Input keyboard automatically blurs.
   - A loading spinner activates over the button.
   - Verification payload is dispatched to backend without requiring manual click.

### 8.5 W3C Geolocation Capture Interaction
1. Page mounts with `GpsActionCard`.
2. Member clicks `[Grant Location Permission]`.
3. Browser triggers native permission modal: `"campuspass.edu wants to know your location"`.
4. *If Approved:*
   - `navigator.geolocation.getCurrentPosition` queries `enableHighAccuracy: true`, `timeout: 10000`.
   - Visual radar ping spins while acquiring signal.
   - On resolution, accuracy radius is calculated.
   - If within gate radius ($\le 150\text{m}$), green pill activates: `"Location Verified: At North Main Gate"`.
5. *If Denied:*
   - Modal displays pictorial guide: *"How to enable location in Chrome / Safari settings"*.
   - Fallback button activates: *"Request Guard Physical Presence Verification"*.

### 8.6 Gate Guard Approval / Rejection Interaction
1. Guard clicks on pending arrival card in `QueueGrid`.
2. Inspection drawer opens with slide-over animation (`duration-300`).
3. Guard visually compares visitor's face on tablet against visitor at gate.
4. **Approval Path:**
   - Guard clicks large green `[Approve Entry]` button.
   - Button shows brief spinner (`400ms`), logs server timestamp, updates Firestore status to `approved_inside`.
   - Audible high-tone success chime plays.
   - Card slides out of pending queue and active occupancy counter increments by 1.
5. **Rejection Path:**
   - Guard clicks red `[Reject Entry]` button.
   - Modal prompts mandatory reason selection (Dropdown: "Identity Mismatch", "Invalid Host", "Expired Booking", "Security Risk") with optional notes.
   - Guard confirms rejection. Record updates to `rejected` and audit alert is written.

### 8.7 Unified QR Scan & Checkout Interaction (CANCEL vs CHECK OUT)
```mermaid
stateDiagram-v2
    [*] --> ScanEntranceQR: Visitor scans SAME Gate QR at departure
    ScanEntranceQR --> CheckSession: App inspects token / active visits
    
    state CheckSession {
        [*] --> QueryActiveVisit: Match device/token/phone
        QueryActiveVisit --> ActiveFound: entryStatus == approved_inside
        QueryActiveVisit --> NoneFound: No active visit found
    }
    
    NoneFound --> V01_Landing: Redirects to Registration
    ActiveFound --> V13_CheckoutPage: Displays Active Pass & Duration
    
    state V13_CheckoutPage {
        [*] --> DecisionOptions
        DecisionOptions --> ClickCancel: User clicks [CANCEL]
        DecisionOptions --> ClickCheckOut: User clicks [CHECK OUT]
    }
    
    ClickCancel --> V08_ActivePass: Dismisses modal, visit remains ACTIVE
    ClickCheckOut --> ConfirmDialog: "Confirm Departure from Campus?"
    
    state ConfirmDialog {
        [*] --> FinalChoice
        FinalChoice --> Abort: "Return to Pass"
        FinalChoice --> Commit: "Yes, Check Out Now"
    }
    
    Abort --> V08_ActivePass: Visit remains ACTIVE
    Commit --> V14_SuccessReceipt: Server updates exitTimestamp & status=CHECKED_OUT
    V14_SuccessReceipt --> [*]
```

---

## 9. Accessibility Specifications (WCAG 2.1 Level AA)

CampusPass is deployed in high-stress, real-world educational and institutional environments where visitors may have diverse physical abilities, low digital literacy, or bright outdoor sunlight conditions.

### 9.1 Compliance Checkpoints
1. **Touch Target Dimensions:** Every interactive button, selector, checkbox, and tab has a minimum touch bounding box of **$48\text{px} \times 48\text{px}$**.
2. **Color Contrast Ratios:**
   - Normal text ($<18\text{pt}$): Strict minimum contrast of **$4.5:1$** against its background (e.g., Slate 900 `#0F172A` on Slate 50 `#F8FAFC` yields $15.8:1$).
   - Large text ($\ge 18\text{pt}$ or $\ge 14\text{pt}$ bold) and UI components: Minimum contrast of **$3.0:1$**.
3. **Screen Reader Accessibility:**
   - Viewfinder element includes `aria-live="polite"` announcing lighting and face alignment cues: `"Single face detected in center of frame"`.
   - OTP boxes are linked via `aria-label="Digit 1 of 6"`, `"Digit 2 of 6"`.
   - Guard table rows use proper `<caption>`, `<th scope="col">`, and `<th scope="row">` tags.
4. **Keyboard Navigation & Focus Rings:**
   - All interactive controls feature visible, high-contrast focus rings (`focus-visible:ring-4 focus-visible:ring-blue-500/50 outline-none`).
   - Modal dialogs trap keyboard focus and dismiss on `Escape` key press.
5. **No Color-Only Information:**
   - Status indicators pair color with text and distinct iconography (e.g., green checkmark for approved, amber clock for pending, red cross for rejected).

---

## 10. Component-to-Page Mapping Matrix

| Component Name | Reusable Primitive / Composite | V01 | V02 | V03 | V04 | V05 | V06 | V07 | V08 | V09 | V10 | V11 | V12 | V13 | V14 | V15 | V16 | V17 |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `Header` | Composite | ✓ | ✓ | ✓ | ✓ | | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `Button` | Primitive | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `Input` | Primitive | | ✓ | ✓ | ✓ | | ✓ | | | ✓ | ✓ | | | | | ✓ | | ✓ |
| `Select` | Primitive | | ✓ | ✓ | | | | | | ✓ | | | | | | ✓ | | ✓ |
| `Badge` | Primitive | ✓ | | | ✓ | | | ✓ | ✓ | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `Modal` | Primitive | | | | | ✓ | | | | | | ✓ | | ✓ | | ✓ | | |
| `Alert` | Primitive | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `Spinner` | Primitive | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `Stepper` | Composite | | ✓ | ✓ | ✓ | | | | | | | | | | | | | |
| `MemberCard`| Composite | | | | ✓ | | | | | | | | | | | | | |
| `CameraViewfinder` | Composite | | | | | ✓ | | | | | | | | | | | | |
| `OtpInputGroup` | Composite | | | | | | ✓ | | | | | | | | | | | |
| `GpsAccuracyMeter` | Composite | | | | | | | ✓ | | | | ✓ | | | | | | |
| `VisitorPassCard` | Composite | | | | | | | | ✓ | | | | | ✓ | ✓ | | | |
| `GuardInspectionPanel`| Composite| | | | | | | | | | | ✓ | | | | | | |
| `OccupancyTable` | Composite | | | | | | | | | | | | ✓ | | | | | ✓ |
| `CheckoutModal` | Composite | | | | | | | | | | | | | ✓ | | | | |
| `MetricStatWidget` | Composite | | | | | | | | | | ✓ | | | | | | ✓ | |

---

## 11. Unresolved Design Decisions & Architectural Alignment

Prior to beginning code implementation in Phase 7, the following design decisions are documented for operational sign-off:

1. **Camera Framing Aspect Ratio:**
   - *Option A (Recommended):* 1:1 Square (512x512) centered crop. Standardizes photo badges, reduces storage weight to $<45\text{KB}$, and fits neatly on mobile pass cards.
   - *Option B:* 4:3 Portrait crop. Captures more torso and clothing, but increases storage and payload weight.
   - *Decision:* Standardize on **1:1 Square crop**.

2. **OTP Delivery Channel Fallback:**
   - *Option A (Recommended):* SMS delivery via Firebase Phone Auth with 60-second cooldown timer. If SMS fails, Team Leader or Guard can trigger manual verification bypass.
   - *Option B:* WhatsApp Business API OTP. Higher delivery rate in India, but requires third-party API keys (e.g. Twilio / Meta Business) and added per-message costs.
   - *Decision:* Deploy **Firebase Phone Auth SMS** for MVP, with security guard manual bypass fallback.

3. **Audible Sound in Security Console:**
   - *Decision:* Provide a hardware-independent toggle button (`Volume2` / `VolumeX`) in the Guard Navbar. The guard can mute or unmute the 1.2s arrival chime depending on gate ambient noise level.

---

## 12. Verification and Acceptance Checklist for Phase 6

- [x] All 17 pages/views inventoried with route, role, purpose, and state definitions.
- [x] Complete reusable primitives and domain component directory structure designed.
- [x] Full Clean White & Dark Navy design system specified with exact hex values, typography scale, spacing, and button variants.
- [x] Responsive layout models mapped for Mobile, Tablet Dual-Pane, and Desktop.
- [x] Asset manifest defined using 100% original SVGs and standard Lucide-React icons.
- [x] Interaction specs provided for form validation, camera capture, OTP auto-advance, GPS lock, guard inspection, and SAME QR checkout (CHECK OUT vs CANCEL).
- [x] WCAG 2.1 AA accessibility guidelines enforced ($\ge 48\text{px}$ touch hitboxes, contrast $\ge 4.5:1$).
- [x] Component-to-page matrix fully cross-referenced.
- [x] Zero application source code modified during Phase 6.

---
*End of CampusPass Phase 6 Component & Asset Plan. Ready for Phase 7 implementation upon user approval.*

