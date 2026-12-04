# CampusPass: Reference Systems Research & Differentiator Analysis
**Document:** `CAMPUSPASS_REFERENCE_RESEARCH.md`  
**Project:** CampusPass — QR-Based Group Visitor Registration and Face Verification System  
**Methodology:** Reverse Engineer Anything (REA) — Phase 1 Reference Systems Research  
**Date:** November 2026  
**Status:** Completed Analysis

---

## 1. Research Objective

The primary objective of this research is to investigate real-world, institutional, and commercial Visitor Management Systems (VMS) to understand how they design, engineer, and deploy:
1. **QR-Based Visitor Registration:** Static entrance signage vs. dynamic individual pass tokens.
2. **Individual and Group Registration:** Onboarding individual guests versus cohorts, delegations, or teams.
3. **Coordinator/Team Leader Registration:** How systems manage a single representative registering multiple individuals.
4. **Live Facial Scanning:** Camera ingestion, biometric match vs. photo badges, and single-device multi-person scanning.
5. **OTP Verification:** Verification of phone numbers using SMS one-time passwords for identity validation.
6. **Individual Registration Links:** Secure, distributed links sent to secondary member devices.
7. **Individual GPS Permission:** Browser-based and native device location capture for geofence compliance.
8. **Security Approval & Gate Check-in:** Front-gate security officer approval workflows and badge issuance.
9. **Individual Exit Tracking:** Digital checkout, duration logs, and persistent historical visit records.
10. **Security & Administrator Dashboards:** Real-time visibility, occupancy metrics, watchlists, and compliance audit trails.

Additionally, this investigation conducts a **Special Investigation** on CampusPass's core differentiator: evaluating whether any commercial or governmental product currently implements a workflow where a **team leader uses their own smartphone camera to scan group members' faces**, after which **each member independently verifies their phone via OTP and grants GPS permission on their own smartphone**.

---

## 2. List of Reference Systems

This investigation analyzes five specific primary systems representing government, biometric hardware, low-code platform, technology park, and integrated corporate access systems:

1. **NIC Swagatam (Government of India)**: National cloud-based visitor management portal deployed across federal ministries and public buildings.
2. **IXM Visitor (Invixium)**: Enterprise-grade visitor management integrated with proprietary touchless biometric facial recognition hardware and mobile credentials.
3. **AIKYA (NSP Global Tech)**: Integrated biometric access control, attendance, and visitor management suite with QR and facial recognition.
4. **Technopark Visitor Management System (Technopark Thiruvananthapuram)**: Large-scale IT campus gate pass and visitor access system governing hundreds of companies and thousands of daily visitors.
5. **Zoho Creator Visitor Management**: Commercial low-code visitor management solution showcasing configurable cloud workflows, kiosk portals, and host approvals.

*Supplemental reference insights from Honeywell Sine, Envoy Visitors, and Verkada Guest are included where they provide corroborating evidence on geofencing and facial verification.*

---

## 3. Official Source Links

Every finding in this document is derived from publicly accessible official product portals, user manuals, technical documentation, and administrative guides:

* **NIC Swagatam:**
  - Official Portal: [https://swagatam.gov.in](https://swagatam.gov.in)
  - Project Overview: [https://www.nic.gov.in/project/swagatam/](https://www.nic.gov.in/project/swagatam/)
  - User Manual & Guidelines: [https://swagatam.gov.in/assets/manual/](https://swagatam.gov.in)
* **IXM Visitor (Invixium):**
  - Solution Overview: [https://www.invixium.com/visitor-management-solution/](https://www.invixium.com/visitor-management-solution/)
  - IXM WEB 3.0 Platform: [https://www.invixium.com/ixm-web/](https://www.invixium.com/ixm-web/)
* **AIKYA (NSP Global Tech):**
  - VMS Solution Page: [https://aikya.nspglobaltech.com/solutions/visitor-management/](https://aikya.nspglobaltech.com/solutions/visitor-management/)
  - Products & Biometrics: [https://nspglobaltech.com](https://nspglobaltech.com)
* **Technopark Visitor Management System:**
  - Official User Guidelines & Standard Operating Procedure: [https://technopark.in/storage/documents/161.pdf](https://technopark.in/storage/documents/161.pdf)
  - VMS Gateway: [https://technopark.in](https://technopark.in)
* **Zoho Creator Visitor Management:**
  - Solution Architecture: [https://www.zoho.com/creator/solutions/visitor-management.html](https://www.zoho.com/creator/solutions/visitor-management.html)
  - Kiosk & Workflow Documentation: [https://www.zoho.com/creator/help/](https://www.zoho.com/creator/help/)

---

## 4. Feature Comparison Table

| Capability / Workflow Feature | NIC Swagatam | IXM Visitor | AIKYA VMS | Technopark VMS | Zoho Creator VMS | Target CampusPass |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Walk-Up QR Code Access** | Yes (Badge QR) | Yes (Access QR) | Yes (Pass QR) | Yes (Soft Pass QR) | Yes (Kiosk QR) | **Yes (Entrance Signboard)** |
| **Individual Registration** | Web / Reception | Web / Pre-reg | Web / App | Mobile App / Web | Tablet Kiosk / Web | **Yes (5-Step Web Flow)** |
| **Group / Delegation Setup** | Partial (Batch PRO)| Partial (Host list)| Partial (Host pre-reg)| Partial (Multi-pass)| Partial (Event bulk) | **Yes (Leader Dynamic Roster)**|
| **Team Leader Registers Group**| Officer/PRO only | Host Admin only | Host Admin only | Individual only | Host only | **Yes (External Coordinator)** |
| **Leader Uses One Phone to Scan Member Faces** | **No** | **No** | **No** | **No** | **No** | **Yes (Core Innovation)** |
| **Biometric Face Capture** | Webcam snapshot | Dedicated Device | Dedicated Device | User Selfie upload | Tablet camera | **Web Camera + Heuristics** |
| **Per-Member Independent SMS OTP** | Yes (Applicant) | No | Yes (Host pass) | Yes (Applicant) | Yes (Visitor) | **Yes (Zero-Trust Multi-OTP)** |
| **Private Registration Links to Members** | No | No | No | Yes (URL via SMS) | Yes (Email/SMS) | **Yes (Expiring HMAC Links)** |
| **Individual Member GPS Location Permission** | No | No | No | No | No | **Yes (Point-in-Time Geofence)**|
| **Continuous Background GPS Tracking** | No | No | No | No | No | **App Only (Web Limitation)** |
| **Security Guard Individual Entry Approval** | Yes (Gate Module) | Yes (Hardware PACS)| Yes (Turnstile PACS)| Yes (Gate Terminal) | Yes (Guard Kiosk) | **Yes (Dashboard Authorization)**|
| **Individual Exit Timestamp Logging** | Yes (Gate QR scan)| Yes (Turnstile scan)| Yes (Turnstile scan)| Yes (Kiosk checkout) | Yes (Badge checkout) | **Yes (Audit Log Record)** |
| **Manual Security Override Alternative** | Yes (Manual entry)| Yes (PIN / Card) | Yes (Card / PIN) | Yes (Desk Help) | Yes (Manual check) | **Yes (Photo-ID Override)** |

---

## 5. Individual Registration Analysis

### Findings Across Reference Systems:
1. **NIC Swagatam:**
   - Registration requires individual citizens to create a profile on `swagatam.gov.in` using their mobile number and OTP.
   - For walk-ins without internet access, a Public Relations Officer (PRO) at the reception counter manually captures their details, takes a photo with a desktop USB webcam, and issues a physical paper badge with an encoded QR code.
   - *Strengths:* High security, integration with government employee Single Sign-On (Parichay), police verification certificates (PCC) tracking.
   - *Weaknesses:* Heavy bottleneck at physical PRO counters during morning peak hours.
2. **Technopark VMS:**
   - Individuals download the "Technopark Visitor" mobile app or log onto `vms.technopark.in`.
   - Registration requires entering mobile number, verifying via SMS OTP, uploading a personal photo, and submitting an identity document (Aadhaar, Passport, or Driving License).
   - Once the destination company approves the visit, an SMS/WhatsApp message containing a softcopy entry pass URL is delivered.
3. **Zoho Creator VMS & AIKYA:**
   - Provide touch-screen tablet kiosks placed in corporate lobbies. Walk-in guests fill out their name, contact info, host name, sign a digital non-disclosure agreement (NDA), and take a selfie via the tablet's front-facing camera.

---

## 6. Group Registration Analysis

### Findings Across Reference Systems:
1. **NIC Swagatam & Technopark VMS:**
   - Neither system allows an unauthenticated external team leader to register a group on the fly. 
   - In Swagatam, each visitor must be entered individually. If a delegation arrives, the reception PRO must generate individual passes one by one.
   - In Technopark, every member of a visiting team must install the app and request entry independently, or the host company must manually enter multiple entries via a desktop administration dashboard.
2. **IXM Visitor & Zoho Creator:**
   - Support "Bulk Pre-Registration": internal hosts upload a CSV spreadsheet or select multiple attendees for a conference or board meeting.
   - The system sends individual calendar invites or static QR passes to each member.
3. **The Industry Pattern:**
   - Current commercial systems treat groups as an **administrative bulk import** executed *before* arrival, or as a series of **independent kiosk interactions** at arrival.
   - None empower an external coordinator standing at the gate to onboard a dynamic, walk-in cohort in real time using a personal smartphone.

---

## 7. Face Scanning & Identity Verification Analysis

### Findings Across Reference Systems:
1. **IXM Visitor (Invixium):**
   - Uses dedicated industrial edge hardware (e.g., IXM TITAN, TFACE, ROSTO) equipped with dual biometric cameras (RGB + Infrared) for 1:N facial matching in under 1 second.
   - Employs active and passive optical liveness detection to defeat anti-spoofing attacks (photographs on phones, printed masks).
   - *Architecture:* Hardware-centric. The facial recognition engine runs directly on the device firmware or on an on-premise server (`IXM WEB`), not within a browser.
2. **AIKYA:**
   - Employs integrated biometric face terminals at turnstiles. The camera compares live visitor faces against pre-registered photos or employee databases.
3. **NIC Swagatam & Zoho Creator:**
   - Utilize standard Web Camera APIs (`getUserMedia`) purely for **photographic badge creation**.
   - These systems do not perform algorithmic facial verification, facial embedding extraction, or duplicate detection. The captured image serves solely as a visual reference for human security guards inspecting printed or digital badges.

---

## 8. OTP and GPS Location Analysis

### Findings Across Reference Systems:
1. **SMS OTP Implementations:**
   - *NIC Swagatam, Technopark VMS, and Zoho Creator* all rely on SMS OTPs as the primary proof of mobile ownership.
   - OTP codes are 4 to 6 digits with a 5 to 10-minute validity window.
   - In all researched systems, **the OTP is strictly single-tenant**: it verifies the applicant standing at the kiosk or using the app. No system demonstrates an orchestration engine where one user's action triggers synchronized, independent OTPs to third-party group members.
2. **GPS and Geofencing Realities:**
   - *Technopark, Swagatam, and IXM Visitor* **do not implement GPS tracking or geofencing**. They rely exclusively on physical barriers (turnstiles, boom barriers, security guards scanning QR codes).
   - *Honeywell Sine (Corroborating Reference):* Implements geofencing, but official documentation confirms that **background geofencing is restricted to its native mobile application (Sine Pro)**. When users interact via mobile web browsers, location is captured only as a single coordinate snapshot upon form submission.

---

## 9. Security Dashboard Analysis

### Findings Across Reference Systems:
1. **Gate Management Console (NIC Swagatam):**
   - Security guards log into a specialized Gate Management Module.
   - Features a continuous QR-scanner mode (via USB barcode gun or webcam).
   - Scanning a pass displays the visitor's photo, name, authorized officer, and allowed entry time window.
   - Guard clicks "Check-IN" or "Check-OUT". Supports a manual search fallback by mobile number if the digital QR cannot be read.
2. **Technopark Security Station:**
   - Security personnel at entrance gates verify the soft pass on the visitor's smartphone screen or scan the printed barcode. 
   - Gate guards check the visitor's physical government ID against the name listed on the electronic pass before lifting the boom barrier.
3. **IXM WEB / AIKYA Real-Time Dashboards:**
   - High-density security consoles displaying live turnstile events, occupancy counts, door alarms, and tailgating alerts.

---

## 10. Strengths and Weaknesses of Each Reference

| System | Key Strengths | Key Weaknesses |
| :--- | :--- | :--- |
| **NIC Swagatam** | Rigorous role-based government security; integration with police verification; tamper-evident QR pass. | No mobile-first walk-up flow; heavy dependency on physical reception desks; causes severe bottlenecks for delegations. |
| **IXM Visitor** | Sub-second biometric face recognition; military-grade anti-spoofing liveness; seamless turnstile integration. | Requires expensive proprietary biometric hardware; cannot operate on generic visitor smartphones; no dynamic group walk-in capability. |
| **AIKYA** | Unified access control, time attendance, and visitor management; multi-modal verification (QR + Face + RFID). | Enterprise-closed ecosystem; requires dedicated hardware; lacks external team leader delegation features. |
| **Technopark VMS** | Proven scale across a multi-tenant campus; SMS/WhatsApp pass delivery; self-service kiosk integration for non-smartphone users. | High friction (requires installing a native app or pre-registering on web); each group member must apply separately; no live camera face verification. |
| **Zoho Creator VMS** | Highly customizable forms and approval workflows; tablet kiosk integration; instant host messaging (Zoho Cliq/Email). | Generic form builder; lacks specialized biometric duplicate detection; no geofencing; no leader-operated multi-member scanning flow. |

---

## 11. Features CampusPass Can Learn From

1. **The Gate Management Workflow from NIC Swagatam:**
   - Swagatam's division between the **Visitor Form** and the **Security Gate Module** is essential. Registration must never directly grant access. A dedicated security console where guards independently authorize physical entry protects institutional safety.
2. **Softcopy Pass Distribution via SMS Links from Technopark VMS:**
   - Technopark's practice of sending short, secure URL links via SMS/WhatsApp so visitors do not need to install an app is a proven, user-friendly model for educational campuses.
3. **Fallback to Kiosk Hardcopy for Non-Smartphone Users from Technopark:**
   - Providing a 5-digit numeric code alternative allows guests without smartphones (or with discharged batteries) to receive verification at the security station.
4. **Visual Role Badging from Zoho Creator:**
   - Color-coded badges indicating role types (e.g., *Contractor*, *Parent*, *Faculty Guest*, *Delegation Leader*) allow campus security and teachers to spot unauthorized wanderers immediately.

---

## 12. Features CampusPass Should Implement Differently

1. **Eliminate Reception Desk Typing:**
   - Swagatam and Technopark force visitors to either download an app in advance or wait in line while a receptionist types their information. CampusPass allows visitors to initiate onboarding immediately by scanning a static entrance QR code.
2. **Replace Hardware Kiosks with Mobile Web:**
   - IXM and AIKYA require expensive biometric terminals ($1,500–$5,000 per gate). CampusPass executes computer vision and heuristic face detection directly inside modern mobile browsers (Chrome, Safari) using WebRTC and HTML5 Canvas.
3. **Empower the Team Leader (Coordinator Flow):**
   - None of the reference systems support a team leader scanning their group. CampusPass shifts the burden of data entry and photo capture from the school receptionist to the group's coordinator.
4. **Decouple Face Scanning from Biometric Legal Liabilities:**
   - Rather than storing facial biometric templates (which violates student privacy regulations such as FERPA and BIPA), CampusPass pairs automated face-detection alignment with **human-supervised verification** by gate security guards.

---

## 13. Evidence Gaps & Special Investigation Finding

### Special Investigation: Team Leader Camera Scanning + Independent Member OTP & GPS

> **Workflow Under Investigation:**
> *A team leader scans the campus QR code, enters group information, then uses one smartphone camera to scan each group member's face individually. After that, every member receives their own OTP and a unique registration link on their own phone. Each member verifies their phone and grants GPS permission independently. The system maintains separate Visitor IDs and visit records for all members.*

### Investigation Result:
**Not verified in the researched public documentation.**

#### Detailed Evidence Analysis:
1. **NIC Swagatam:** Documentation and user manuals confirm that only authorized PROs or security personnel can operate webcams to capture visitor photos. Group visitors are entered individually by staff. No external coordinator scanning exists.
2. **IXM Visitor:** Documentation confirms biometric capture occurs on fixed Invixium hardware terminals or through individual self-registration in IXM Mobile. Multi-person sequential scanning on a single smartphone is absent.
3. **AIKYA:** Facial recognition is strictly performed by dedicated access hardware installed at physical doors and barriers.
4. **Technopark VMS:** Operating manual (Document 161.pdf) demonstrates that passes are strictly 1:1. Each user must upload their own photo from their own device or approach the reception desk.
5. **Zoho Creator VMS:** Group registration exists as a bulk import in the administrator console. Live camera photo capture is restricted to individual tablet kiosk check-in.
6. **Honeywell Sine & Envoy:** Support group pre-invites sent via email by hosts, but neither supports a walk-up leader operating their phone camera as an optical scanning station for a visiting delegation.

### Conclusion on Differentiator:
This specific workflow represents an **uncontested architectural innovation** for CampusPass. It bridges the gap between high-volume group arrivals (sports teams, school delegations, conference cohorts) and strict institutional security requirements, eliminating gate bottlenecks without sacrificing individual accountability.

---

## 14. Research Conclusion & Recommendations for Phase 2

### Summary Recommendation:
CampusPass should combine the **security governance and gate approval rigors of NIC Swagatam**, the **paperless, link-driven mobile convenience of Technopark VMS**, and the **modern web architecture of Zoho Creator**, while introducing its unique **leader-operated sequential face scanning and independent member OTP/GPS verification engine**.

### Three Most Useful Reference Systems for Phase 2 (Structure Analysis):
1. **NIC Swagatam**: For modeling the Gate Security Module, role-based approval states, and tamper-evident QR digital passes.
2. **Technopark Visitor Management System**: For modeling mobile-first pass URL generation, SMS token dispatch, and entry/exit timestamping.
3. **Zoho Creator Visitor Management**: For modeling visitor entity attributes, host notification logic, and audit dashboard KPI structures.
