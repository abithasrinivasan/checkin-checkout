# CAMPUSPASS — PHASE 4.1.14: ACTUAL SOURCE INVENTORY & ASSET SPECIFICATION

**Audit Date:** 2026-11-14  
**Auditor Role:** Senior Supabase/PostgreSQL Security Engineer  
**Mode:** STRICT READ-ONLY INSPECTION  
**Workspace:** `C:\Users\ABITHA S\OneDrive\Desktop\GPS project as QR scan`  

---

## 1. PRIMARY AUTHORITATIVE ARTIFACTS & INTEGRITY DIGESTS

Direct inspection and cryptographic hashing (`Get-FileHash -Algorithm SHA256`) of repository files confirms the following authoritative baseline and remediation files:

| Artifact Name | Exact File Path | Lines | File Size | SHA-256 Digest | Authoritative Role |
|---|---|---|---|---|---|
| **Baseline Schema** | `supabase/migrations/20261110_init_schema.sql` | 921 | 35,485 bytes | `04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68` | Baseline schema: tables, enums, RLS policies, profiles trigger, and initial checkout RPC. |
| **Phase 2.4.12.6 Remediation** | `CAMPUSPASS_PHASE_2_4_12_6_CORRECTED_REMEDIATION_SQL.sql` | 673 | 31,486 bytes | `2DEE4ADED0251128DE383AE89A79F1982E3B76E25B8669F80058156174CE980E` | Hardened workflow-owner roles, trigger lifecycle enforcement, atomic `visitor_checkout()`. |
| **Executable Test Suite** | `CAMPUSPASS_PHASE_2_4_12_6_EXECUTABLE_TEST_SUITE.sql` | 577 | 27,246 bytes | `2F9E8262299EAE589A82D065C89F3FF369D3259FD2AE611A417937A9DF418342` | Seven-session multi-role PostgreSQL test suite for remediation verification. |
| **Remediation Rollback** | `CAMPUSPASS_PHASE_2_4_12_6_ROLLBACK_SCRIPT.sql` | 310 | 14,866 bytes | `F74898E01FAFE3FF52A3DF743D1DBC2E3374B46AEF2FE4CFDBB45EAA3FF27506` | Reversion script to restore database to baseline state. |
| **Rollback Limitations** | `CAMPUSPASS_PHASE_2_4_12_6_ROLLBACK_LIMITATIONS.md` | 134 | 5,134 bytes | `3FE29AEF70A584488F3EDF5B6CDD49E345C5DC94AE3597DA44E45DA2C969DC02` | Risk analysis of database object rollback. |

---

## 2. APPLICATION BACKEND & SUPABASE EDGE FUNCTIONS INVENTORY

Inspection of `supabase/functions/` and `functions/` reveals:

| Component Path | Runtime | Lines | Status in Codebase | Functional Assessment |
|---|---|---|---|---|
| `supabase/functions/visitor-checkout/index.ts` | Deno / Supabase Edge | 205 | Deployed / Present | Validates JWT for staff (`SECURITY` or `ADMIN`) or consumes raw visitor token; delegates to `visitor_checkout` stored procedure via `service_role`. |
| `supabase/functions/register-visitor/index.ts` | Deno / Supabase Edge | 186 | Deployed / Present | Validates DPDP Act consent, normalizes visitor fields, calls `SupabaseDataService`. |
| `supabase/functions/register-group/index.ts` | Deno / Supabase Edge | 240 | Deployed / Present | Creates visitor group record, loops members, handles delegation. |
| `supabase/functions/verify-visitor-token/index.ts` | Deno / Supabase Edge | 142 | Deployed / Present | Computes SHA-256 of candidate token and validates against `visitor_access_tokens`. |
| `supabase/functions/record-gps-location/index.ts` | Deno / Supabase Edge | 248 | Deployed / Present | Validates visitor token and records breadcrumb in `location_events`. |
| `supabase/functions/auth-otp/index.ts` | Deno / Supabase Edge | **0** | **ABSENT** | **CONFIRMED DEFECT / GAP**: No server-side OTP Edge Function exists in `supabase/functions/`. Must be formally specified. |
| `functions/src/index.ts` | Node.js / Firebase | 610 | Legacy Firebase | Contains Cloud Functions for Firestore (`approveVisitorEntry`, `recordGpsPoint`, `logAuditEvent`). |

---

## 3. FRONTEND SERVICE ASSETS INVENTORY

Inspection of `src/services/` in the Check-in application (`GPS project as QR scan`) reveals:

| Service File | Lines | Functional Role | Security & Integration Findings |
|---|---|---|---|
| `src/services/smsService.ts` | 104 | SMS / OTP Service | **CONFIRMED DEFECT**: Uses browser `localStorage` (`campuspass_pending_otps`); generates predictable mock codes (`88${randomSuffix}`); contains hardcoded master bypass `if (code === '123456')`. Zero backend trust. |
| `src/services/supabaseDataService.ts` | 720 | Supabase REST Client | Implements decoupled `saveVisitor` and `saveVisitRecord` calls. Lacks transactional atomicity on registration. |
| `src/services/checkoutCredentialService.ts`| 134 | Token Management | Generates client-side `CPTK-${Math.random()}` tokens in memory; never registers tokens with database `visitor_access_tokens`. |
| `src/services/qrUrlService.ts` | 180 | QR URL Generation | Constructs dynamic QR URLs using `VITE_LAN_IP=192.168.0.2`. |
| `src/services/firestoreService.ts` | 460 | Legacy Firestore | Preserved for dual-stack compatibility. |

---

## 4. ENVIRONMENT & INFRASTRUCTURE CONFIGURATION INVENTORY

| Configuration File | Inspected Content Summary | Security Assessment |
|---|---|---|
| `.env.example` | Contains placeholder `VITE_SUPABASE_URL=https://your-project-id.supabase.co`, dummy anon key, and Firebase placeholders. | No SMS provider credentials (Twilio, AWS SNS, Msg91) defined. |
| `.env.local` | Configures `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_DEFAULT_GATE_ID=gate-01`, and `VITE_LAN_IP=192.168.0.2`. | Confirms local development environment. Zero SMS provider credentials configured. |
| `kong.yml` / `supabase/config.toml` | **ABSENT** from repository. | **CONFIRMED INFRASTRUCTURE GAP**: Client-IP proxy trust cannot be verified from repository artifacts. Must be classified as **UNVERIFIED**. |

---

## 5. EXISTING DATABASE ROLES & LIFECYCLE CONTROLS INVENTORY

As confirmed in `CAMPUSPASS_PHASE_2_4_12_6_CORRECTED_REMEDIATION_SQL.sql lines 35–140`:
1. **NOLOGIN Workflow Roles:**
   - `campuspass_approval_owner` (Controls `approve_visitor`, updates `visit_records.status` to `APPROVED` or `REJECTED`).
   - `campuspass_checkin_owner` (Controls `check_in_visitor`, updates `visit_records.status` to `INSIDE`).
   - `campuspass_checkout_owner` (Controls `visitor_checkout`, updates `visit_records.status` to `CHECKED_OUT`, revokes tokens in `visitor_access_tokens`).
2. **Lifecycle Trigger:**
   - `public.trg_fn_enforce_visit_record_lifecycle()` on `public.visit_records` strictly enforces status transitions and raises SQLSTATE `42501` if any update bypasses the designated workflow owner role.
3. **Database Sequences:**
   - Inspection of `supabase/migrations/20261110_init_schema.sql` confirms **zero sequences exist** (`visitors_seq` and `visit_records_seq` DO NOT EXIST). Identifiers must not rely on non-existent sequences.

