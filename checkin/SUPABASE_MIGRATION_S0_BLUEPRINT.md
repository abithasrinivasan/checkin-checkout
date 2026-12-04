# CAMPUSPASS — SUPABASE MIGRATION S0: ARCHITECTURE AUDIT & MIGRATION BLUEPRINT

**Target Architecture:** Supabase (Auth, PostgreSQL, Storage, Edge Functions, Row Level Security)  
**Current Architecture:** Firebase (Auth, Firestore, Cloud Storage, Cloud Functions, Security Rules)  
**Frontend Framework:** React 18, TypeScript 5, Vite 6, Tailwind CSS  
**Audience:** Beginner-friendly technical guide with deep architectural rigor  
**Date:** November 10, 2026  
**Document Version:** 1.0.0  

---

## TABLE OF CONTENTS
1. [Executive Summary & Why Supabase](#1-executive-summary--why-supabase)
2. [Current Architecture Reverse Engineering & Audit](#2-current-architecture-reverse-engineering--audit)
3. [Component Mapping: Firebase vs. Supabase](#3-component-mapping-firebase-vs-supabase)
4. [File-by-File Dependency Inventory](#4-file-by-file-dependency-inventory)
5. [Target PostgreSQL Schema Design](#5-target-postgresql-schema-design)
6. [Authentication & Row Level Security (RLS) Design](#6-authentication--row-level-security-rls-design)
7. [Cloud Functions to Supabase Edge Functions / RPCs](#7-cloud-functions-to-supabase-edge-functions--rpcs)
8. [Storage Buckets & Media Protection Policy](#8-storage-buckets--media-protection-policy)
9. [Preservation of Core CampusPass Workflows](#9-preservation-of-core-campuspass-workflows)
10. [Step-by-Step Migration & Rollback Strategy](#10-step-by-step-migration--rollback-strategy)
11. [Beginner Checklist for Stage S1](#11-beginner-checklist-for-stage-s1)

---

## 1. EXECUTIVE SUMMARY & WHY SUPABASE

CampusPass is an institutional visitor management platform engineered for colleges and university campuses. It enforces team-leader-operated contingent registrations, independent member phone OTP verification, independent mobile browser GPS geofence validation, visual turnstile guard approval, and reception QR self-checkout.

### Why Migrate from Firebase to Supabase?
| Aspect | Current Firebase Architecture | Target Supabase Architecture | Strategic Benefit |
|--------|-------------------------------|-----------------------------|-------------------|
| **Database Engine** | NoSQL Document Store (Cloud Firestore) | Relational SQL (PostgreSQL 15+) | Enforces foreign keys, atomic transactions, joins, data integrity, and complex visitor audit queries. |
| **Security Model** | Proprietary Firestore Security Rules (`firestore.rules`) | Standard PostgreSQL Row Level Security (RLS) | Industry-standard SQL policies running inside the database kernel. |
| **Data Relationships** | Denormalized documents & array fields | Normalized tables (`visitors`, `groups`, `group_members`, `visits`) | Eliminates data duplication; ensures 100% stable Visitor IDs with separate Visit IDs. |
| **Local Development** | Java-dependent Firebase Emulator Suite | Docker-based Supabase Local CLI | Lightweight, reproducible local development without Java runtime dependencies. |
| **Cloud Portability** | Vendor lock-in to Google Cloud Platform | Open-source PostgreSQL; can run on Supabase Cloud, AWS, or self-hosted Docker | Complete institutional data sovereignty and DPDP Act 2023 compliance. |

---

## 2. CURRENT ARCHITECTURE REVERSE ENGINEERING & AUDIT

Through inspection of Stages 1–11.1 source files, the application is organized into three runtime layers:

```
┌────────────────────────────────────────────────────────────────────────┐
│                          CAMPUSPASS WEB CLIENT                         │
│                    (React 18 + Vite + Tailwind CSS)                    │
│                                                                        │
│  Visitor Flows:                       Security & Admin:               │
│  - IndividualRegistrationPage.tsx      - SecurityDashboardPage.tsx     │
│  - GroupRegistrationLeaderPage.tsx     - AdminDashboardPage.tsx        │
│  - GroupFaceScanningPage.tsx           - StaffLoginPage.tsx            │
│  - GroupOtpVerificationPage.tsx        - ProtectedRoute.tsx            │
│  - MemberGpsPermissionPage.tsx                                         │
│  - VisitorCheckoutLandingPage.tsx                                      │
└───────────────────┬────────────────────────────────┬───────────────────┘
                    │                                │
                    ▼                                ▼
┌─────────────────────────────────────┐  ┌───────────────────────────────┐
│          CLIENT SERVICES            │  │          DEMO MODE            │
│  - FirestoreService.ts (Firestore)  │  │  - StorageService.ts          │
│  - FirebaseStorageService.ts (Media)│  │    (LocalStorage Fallback)    │
│  - LocationService.ts (GPS/Haversine│  │  - Transparent local dev      │
│  - SmsService.ts (Simulated OTP)    │  │    when Firebase is missing   │
│  - AuthContext.tsx (Firebase Auth)  │  │                               │
└───────────────────┬─────────────────┘  └───────────────────────────────┘
                    │
                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                        FIREBASE BACKEND SERVICES                       │
│  - Firebase Authentication (Email/Password + Custom Claims)            │
│  - Cloud Firestore (/visitors, /visitorGroups, /visitRecords, etc.)   │
│  - Cloud Storage (visitors/{id}/face_snapshot.jpg)                    │
│  - Cloud Functions (9 callable & scheduled functions in Node.js)       │
└────────────────────────────────────────────────────────────────────────┘
```

### Critical Architectural Rules Preserved:
1. **Stable Visitor ID vs. Unique Visit ID:** A returning visitor keeps their human `visitorId` (e.g. `CPV-2026-0001`), but receives a new `visitId` (e.g. `REC-2026-0099`) for each physical entry.
2. **Team Leader Decoupling:** The contingent leader’s smartphone takes member face snapshots sequentially, but **cannot** verify phone OTP or grant GPS on behalf of members. Each member uses their own private link.
3. **Foreground GPS Only:** Geolocation operates strictly while the web tab is open in the foreground; standard mobile web browsers do not permit continuous background tracking.
4. **Advisory Exit Alerts:** 3 consecutive outside readings trigger `POSSIBLE_EXIT` alerts on the turnstile console. **GPS never automatically checks out a visitor.**
5. **Human-in-the-Loop:** Gates and turnstiles open only upon explicit guard approval or QR self-checkout verification.

---

## 3. COMPONENT MAPPING: FIREBASE VS. SUPABASE

```
+-------------------------------------------------------------------------------------------------+
|                                 BACKEND REPLACEMENT MAPPING                                     |
+----------------------------------+----------------------------------+---------------------------+
| Firebase Feature                 | Supabase Target Replacement      | Key Differences / Action  |
+----------------------------------+----------------------------------+---------------------------+
| Firebase Auth                    | Supabase Auth (`gotrue`)         | Uses JWTs stored in       |
| (Email/Password + Custom Claims) | (Email/Password + `profiles`)    | localStorage; role stored |
|                                  |                                  | in SQL `profiles.role`.   |
|                                  |                                  |                           |
| Cloud Firestore                  | Supabase PostgreSQL              | Tables with Foreign Keys, |
| (Collections & JSON documents)   | (Relational Schemas)             | Constraints, Indexes, and |
|                                  |                                  | ACID Transactions.        |
|                                  |                                  |                           |
| Firebase Storage                 | Supabase Storage (`storage-api`) | Private bucket with RLS   |
| (Bucket paths)                   | (Private `face-snapshots` bucket)| policies and signed URLs. |
|                                  |                                  |                           |
| Cloud Functions (Node.js)        | Supabase Edge Functions (Deno/TS)| Fast edge invocation or   |
| (Callable https.onCall)          | and PostgreSQL RPC Functions     | atomic SQL functions.     |
|                                  |                                  |                           |
| Firestore Rules                  | PostgreSQL Row Level Security    | Kernel-level SQL `USING`  |
| (`firestore.rules`)              | (RLS Policies on tables)         | and `WITH CHECK` clauses. |
|                                  |                                  |                           |
| Firebase Emulator Suite          | Supabase Local CLI               | Dockerized local Postgres,|
| (Java + node daemons)            | (`supabase start`)               | Auth, Storage, and Studio |
+----------------------------------+----------------------------------+---------------------------+
```

---

## 4. FILE-BY-FILE DEPENDENCY INVENTORY

The following table catalogs every file in the current repository that contains Firebase dependencies, detailing the required modifications for the Supabase migration:

| File Path | Current Firebase Role | Required Supabase Action |
|-----------|----------------------|--------------------------|
| `package.json` | Contains `"firebase": "^13.2.0"` | Remove `firebase`. Add `@supabase/supabase-js`. |
| `.env.example` | Contains `VITE_FIREBASE_*` keys | Replace with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. |
| `src/services/firebase.ts` | Initializes Firebase App, Auth, DB, Storage | **Replace** with `src/services/supabase.ts` initializing Supabase client. |
| `src/services/firebaseConfig.ts` | Legacy config helper | **Delete** or redirect to `supabase.ts`. |
| `src/services/firestoreService.ts` | Manages Firestore queries and transactions | **Replace** with `src/services/supabaseDataService.ts`. |
| `src/services/storageService.ts` | Uploads face snapshots to Firebase Storage | **Replace** with `src/services/supabaseStorageService.ts`. |
| `src/services/migrationService.ts` | Migrates LocalStorage to Firestore | Update to migrate LocalStorage to Supabase PostgreSQL. |
| `src/context/AuthContext.tsx` | Uses `onAuthStateChanged`, `getIdTokenResult` | Update to `supabase.auth.onAuthStateChange` and fetch role from `profiles`. |
| `src/pages/StaffLoginPage.tsx` | Calls `signInWithEmailAndPassword` | Calls `supabase.auth.signInWithPassword`. |
| `src/pages/AdminDashboardPage.tsx` | Calls `FirestoreService` for stats/users | Calls `supabaseDataService` and PostgreSQL views. |
| `src/pages/SecurityDashboardPage.tsx` | Turnstile queries via `FirestoreService` | Calls `supabaseDataService` and realtime subscriptions. |
| `src/pages/MemberGpsPermissionPage.tsx` | Calls `FirestoreService.updateVisitorLocation` | Calls `supabaseDataService.updateVisitorLocation` or Edge Function. |
| `functions/` (Entire Directory) | Node.js Firebase Cloud Functions | Port to `supabase/functions/` (Edge Functions) & PostgreSQL RPCs. |
| `firestore.rules` | Firestore security rules | Port to PostgreSQL RLS SQL script (`supabase/migrations/`). |
| `storage.rules` | Firebase Storage rules | Port to Supabase Storage RLS policies. |
| `firebase.json` | Emulator & deployment settings | Replace with `supabase/config.toml`. |
| `firestore.indexes.json` | Composite index configurations | Converted into PostgreSQL `CREATE INDEX` statements. |

---

## 5. TARGET POSTGRESQL SCHEMA DESIGN

To guarantee referential integrity, eliminate duplicate records, and support long-term auditing, the relational schema is organized into 8 core tables:

```
                            ┌────────────────────────┐
                            │      auth.users        │
                            │  (Supabase Auth User)  │
                            └───────────┬────────────┘
                                        │ 1:1
                                        ▼
                            ┌────────────────────────┐
                            │        profiles        │
                            │  (Staff Roles & Gates) │
                            └────────────────────────┘

┌────────────────────────┐           1:N           ┌────────────────────────┐
│     visitor_groups     ├────────────────────────►│  visitor_group_members │
│   (Contingent Header)  │                         │   (Roster Junction)    │
└────────────────────────┘                         └───────────┬────────────┘
            │ 1:N                                              │ N:1
            ▼                                                  ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                                 visitors                                  │
│                 (Permanent Human Profile: visitor_id)                     │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │ 1:N
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                               visit_records                               │
│                   (Individual Physical Visit: visit_id)                   │
└─────────────────────┬─────────────────────────────────┬───────────────────┘
                      │ 1:N                             │ 1:N
                      ▼                                 ▼
┌─────────────────────────────────────┐   ┌─────────────────────────────────┐
│           location_events           │   │      visitor_access_tokens      │
│     (Periodic GPS Breadcrumbs)      │   │    (Expiring Session Tokens)    │
└─────────────────────────────────────┘   └─────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────────┐
│                                audit_logs                                 │
│                   (Immutable Compliance & Security Log)                   │
└───────────────────────────────────────────────────────────────────────────┘
```

### Complete SQL DDL Schema

```sql
-- =============================================================================
-- CAMPUSPASS — SUPABASE POSTGRESQL SCHEMA INITIALIZATION
-- =============================================================================

-- Enable PostGIS extension for spatial queries (future-ready campus maps)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Custom Enumerations
CREATE TYPE public.security_role AS ENUM ('GUARD', 'HEAD_SECURITY', 'ADMIN', 'SECURITY');
CREATE TYPE public.security_shift AS ENUM ('MORNING', 'AFTERNOON', 'NIGHT');
CREATE TYPE public.visit_status AS ENUM ('PENDING', 'APPROVED', 'INSIDE', 'CHECKED_OUT', 'REJECTED');
CREATE TYPE public.verification_status AS ENUM ('PENDING', 'CAPTURED', 'VERIFIED', 'FAILED', 'BYPASS');
CREATE TYPE public.gps_permission_status AS ENUM (
  'NOT_REQUESTED', 'PENDING', 'GRANTED', 'DENIED', 'UNSUPPORTED', 'TIMEOUT', 'UNAVAILABLE', 'INSECURE_CONTEXT'
);
CREATE TYPE public.geofence_status AS ENUM (
  'INSIDE_CAMPUS', 'OUTSIDE_CAMPUS', 'LOCATION_UNCERTAIN', 'LOCATION_STALE', 'LOCATION_UNAVAILABLE', 'PERMISSION_NOT_GRANTED'
);
CREATE TYPE public.group_status AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'COMPLETED', 'CANCELLED');

-- -----------------------------------------------------------------------------
-- 2. Staff Profiles Table (Linked 1:1 with Supabase auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  badge_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role public.security_role NOT NULL DEFAULT 'GUARD',
  assigned_gate_id TEXT NOT NULL DEFAULT 'gate-01',
  assigned_gate_name TEXT NOT NULL DEFAULT 'North Main Gate',
  active_shift public.security_shift NOT NULL DEFAULT 'MORNING',
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- -----------------------------------------------------------------------------
-- 3. Visitors Table (Human Profiles: Stable Visitor IDs)
-- -----------------------------------------------------------------------------
CREATE TABLE public.visitors (
  visitor_id TEXT PRIMARY KEY, -- e.g. 'CPV-2026-0001'
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  company_name TEXT NOT NULL DEFAULT 'Independent Visitor',
  purpose TEXT NOT NULL,
  host_name TEXT NOT NULL,
  host_department TEXT,
  face_image_path TEXT,
  face_image_hash TEXT,
  face_verification_status public.verification_status NOT NULL DEFAULT 'PENDING',
  face_scan_timestamp TIMESTAMPTZ,
  otp_verification_status public.verification_status NOT NULL DEFAULT 'PENDING',
  otp_verified_at TIMESTAMPTZ,
  gps_permission_status public.gps_permission_status NOT NULL DEFAULT 'NOT_REQUESTED',
  consent_given BOOLEAN NOT NULL DEFAULT true,
  is_minor BOOLEAN NOT NULL DEFAULT false,
  minor_consent_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_visitors_phone ON public.visitors(phone);
CREATE INDEX idx_visitors_name ON public.visitors(lower(full_name));

-- -----------------------------------------------------------------------------
-- 4. Visitor Groups Table (Contingent Delegations)
-- -----------------------------------------------------------------------------
CREATE TABLE public.visitor_groups (
  group_id TEXT PRIMARY KEY, -- e.g. 'CPG-2026-0001'
  company_name TEXT NOT NULL,
  leader_id TEXT REFERENCES public.visitors(visitor_id),
  leader_name TEXT NOT NULL,
  leader_phone TEXT NOT NULL,
  purpose TEXT NOT NULL,
  host_name TEXT NOT NULL,
  host_department TEXT,
  expected_count INTEGER NOT NULL DEFAULT 1,
  group_status public.group_status NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- -----------------------------------------------------------------------------
-- 5. Visitor Group Members Junction Table
-- -----------------------------------------------------------------------------
CREATE TABLE public.visitor_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id TEXT NOT NULL REFERENCES public.visitor_groups(group_id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL REFERENCES public.visitors(visitor_id) ON DELETE CASCADE,
  is_leader BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(group_id, visitor_id)
);

CREATE INDEX idx_vgm_group ON public.visitor_group_members(group_id);
CREATE INDEX idx_vgm_visitor ON public.visitor_group_members(visitor_id);

-- -----------------------------------------------------------------------------
-- 6. Visit Records Table (Physical On-Campus Visits: Unique Visit IDs)
-- -----------------------------------------------------------------------------
CREATE TABLE public.visit_records (
  visit_id TEXT PRIMARY KEY, -- e.g. 'REC-2026-0001'
  visitor_id TEXT NOT NULL REFERENCES public.visitors(visitor_id) ON DELETE RESTRICT,
  group_id TEXT REFERENCES public.visitor_groups(group_id) ON DELETE SET NULL,
  gate_id TEXT NOT NULL DEFAULT 'gate-01',
  gate_name TEXT NOT NULL DEFAULT 'North Main Gate',
  status public.visit_status NOT NULL DEFAULT 'PENDING',
  entry_status TEXT NOT NULL DEFAULT 'registered',
  exit_status TEXT NOT NULL DEFAULT 'not_entered',
  purpose TEXT,
  host_name TEXT,
  host_department TEXT,
  vehicle_number TEXT,
  entry_time TIMESTAMPTZ,
  exit_time TIMESTAMPTZ,
  exit_method TEXT, -- 'QR_SELF_CHECKOUT' | 'MANUAL_SECURITY'
  last_latitude NUMERIC(10, 6),
  last_longitude NUMERIC(10, 6),
  last_accuracy NUMERIC(8, 2),
  last_location_timestamp TIMESTAMPTZ,
  geofence_status public.geofence_status,
  distance_from_campus_meters NUMERIC(10, 2),
  consecutive_outside_count INTEGER NOT NULL DEFAULT 0,
  possible_exit_alert BOOLEAN NOT NULL DEFAULT false,
  approved_by_guard_id UUID REFERENCES auth.users(id),
  rejection_reason TEXT,
  security_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_vr_visitor_status ON public.visit_records(visitor_id, status);
CREATE INDEX idx_vr_status_date ON public.visit_records(status, created_at DESC);
CREATE INDEX idx_vr_active ON public.visit_records(status) WHERE status IN ('PENDING', 'APPROVED', 'INSIDE');

-- -----------------------------------------------------------------------------
-- 7. Visitor Access Tokens Table (Expiring, Secure Auth)
-- -----------------------------------------------------------------------------
CREATE TABLE public.visitor_access_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id TEXT NOT NULL REFERENCES public.visitors(visitor_id) ON DELETE CASCADE,
  visit_id TEXT REFERENCES public.visit_records(visit_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_type TEXT NOT NULL DEFAULT 'VISITOR_SESSION', -- 'OTP_VERIFY' | 'GPS_PERMISSION' | 'SELF_CHECKOUT'
  expires_at TIMESTAMPTZ NOT NULL,
  is_revoked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_vat_hash ON public.visitor_access_tokens(token_hash) WHERE is_revoked = false;

-- -----------------------------------------------------------------------------
-- 8. Location Events Table (Audit Breadcrumbs for Security Alerts)
-- -----------------------------------------------------------------------------
CREATE TABLE public.location_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id TEXT NOT NULL REFERENCES public.visit_records(visit_id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL REFERENCES public.visitors(visitor_id) ON DELETE CASCADE,
  latitude NUMERIC(10, 6) NOT NULL,
  longitude NUMERIC(10, 6) NOT NULL,
  accuracy NUMERIC(8, 2) NOT NULL,
  distance_meters NUMERIC(10, 2) NOT NULL,
  geofence_status public.geofence_status NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_loc_visit ON public.location_events(visit_id, recorded_at DESC);

-- -----------------------------------------------------------------------------
-- 9. Audit Logs Table (Append-Only Immutable Ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  target_visit_id TEXT,
  target_visitor_id TEXT,
  target_group_id TEXT,
  gate_id TEXT,
  details JSONB,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX idx_audit_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX idx_audit_target_visitor ON public.audit_logs(target_visitor_id);
```

---

## 6. AUTHENTICATION & ROW LEVEL SECURITY (RLS) DESIGN

### RLS Helper Functions (Stored in PostgreSQL)
```sql
-- Helper 1: Check if authenticated caller is active security staff
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Helper 2: Check if authenticated caller is an administrator
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'ADMIN' AND is_active = true
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

### Table-by-Table RLS Enforcement Policies
```sql
-- Enable RLS across all sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visit_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. Profiles Table Policies
CREATE POLICY "Staff can view their own profile or admin view all"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Only admins can insert or update staff profiles"
  ON public.profiles FOR ALL
  USING (public.is_admin());

-- 2. Visitors Table Policies
-- Public can self-register a visitor profile
CREATE POLICY "Public registration allowed"
  ON public.visitors FOR INSERT
  WITH CHECK (true);

-- Only authenticated staff can read or query visitor profiles
CREATE POLICY "Staff can read visitor profiles"
  ON public.visitors FOR SELECT
  USING (public.is_staff());

-- Only staff can update visitor profiles directly (or Edge Functions via service role)
CREATE POLICY "Staff can update visitor profiles"
  ON public.visitors FOR UPDATE
  USING (public.is_staff());

-- 3. Visit Records Policies
-- Public can initiate visit in PENDING status
CREATE POLICY "Public registration of pending visit"
  ON public.visit_records FOR INSERT
  WITH CHECK (status = 'PENDING');

-- Staff can view all visit records for turnstile operations
CREATE POLICY "Staff can view visit records"
  ON public.visit_records FOR SELECT
  USING (public.is_staff());

-- Only staff can approve, check in, reject, or manually check out
CREATE POLICY "Staff can update visit records"
  ON public.visit_records FOR UPDATE
  USING (public.is_staff());

-- Deletion is strictly prohibited (Data retention rule)
CREATE POLICY "No deletion of visit records"
  ON public.visit_records FOR DELETE
  USING (false);

-- 4. Location Events & Audit Logs Policies
CREATE POLICY "Staff can read location events"
  ON public.location_events FOR SELECT
  USING (public.is_staff());

-- Location events are written strictly via Edge Function or staff
CREATE POLICY "Staff can insert location events"
  ON public.location_events FOR INSERT
  WITH CHECK (public.is_staff());

CREATE POLICY "Staff can view audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.is_staff());

-- Audit logs are strictly immutable: no UPDATE or DELETE allowed
CREATE POLICY "Audit logs insert only"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_staff());

CREATE POLICY "Audit logs cannot be updated"
  ON public.audit_logs FOR UPDATE
  USING (false);

CREATE POLICY "Audit logs cannot be deleted"
  ON public.audit_logs FOR DELETE
  USING (false);
```

---

## 7. CLOUD FUNCTIONS TO SUPABASE EDGE FUNCTIONS / RPCS

The 9 existing Firebase Cloud Functions are replaced with either high-performance PostgreSQL RPC functions or Supabase Edge Functions (Deno):

```
+------------------------------------+------------------------------------+-----------------------------+
| Firebase Cloud Function            | Supabase Replacement               | Implementation Type         |
+------------------------------------+------------------------------------+-----------------------------+
| 1. approveVisitorEntry             | PostgreSQL RPC: `approve_visitor`  | Atomic Database Transaction |
| 2. checkInVisitor                  | PostgreSQL RPC: `check_in_visitor` | Atomic Database Transaction |
| 3. rejectVisitorEntry              | PostgreSQL RPC: `reject_visitor`   | Atomic Database Transaction |
| 4. visitorSelfCheckout             | Edge Function: `visitor-checkout`  | Validates token hash        |
| 5. updateVisitorLocation           | Edge Function: `update-location`   | Evaluates Haversine & alert |
| 6. adminCreateSecurityOfficer      | Edge Function: `admin-create-user` | Calls Supabase Admin Auth   |
| 7. adminSyncStaffClaims            | PostgreSQL Trigger on `profiles`   | Automated Profile Sync      |
| 8. adminToggleStaffStatus          | Edge Function: `admin-toggle-user` | Disables Auth Account       |
| 9. cronPurgeExpiredVisits          | Supabase `pg_cron` Extension       | Scheduled SQL Stored Proc   |
+------------------------------------+------------------------------------+-----------------------------+
```

### Example: Atomic Check-In Stored Procedure (PostgreSQL)
```sql
CREATE OR REPLACE FUNCTION public.check_in_visitor(
  p_visitor_id TEXT,
  p_guard_id UUID
)
RETURNS JSONB AS $$
DECLARE
  v_record RECORD;
BEGIN
  -- Verify caller is authorized guard
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Permission denied. Only authorized staff can check in visitors.';
  END IF;

  -- Select active visit record
  SELECT * INTO v_record
  FROM public.visit_records
  WHERE visitor_id = p_visitor_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No visit record found for visitor %', p_visitor_id;
  END IF;

  IF v_record.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Visitor must be Approved before Check-In (Current: %)', v_record.status;
  END IF;

  -- Update to INSIDE
  UPDATE public.visit_records
  SET
    status = 'INSIDE',
    entry_status = 'approved_inside',
    exit_status = 'active',
    entry_time = timezone('utc', now()),
    updated_at = timezone('utc', now())
  WHERE visit_id = v_record.visit_id;

  -- Write audit log
  INSERT INTO public.audit_logs (action, actor_id, actor_role, target_visit_id, target_visitor_id, details)
  VALUES (
    'GUARD_CHECKIN',
    p_guard_id::text,
    'GUARD',
    v_record.visit_id,
    p_visitor_id,
    jsonb_build_object('gateId', v_record.gate_id, 'status', 'INSIDE')
  );

  RETURN jsonb_build_object('success', true, 'visitId', v_record.visit_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

---

## 8. STORAGE BUCKETS & MEDIA PROTECTION POLICY

### Target Storage Bucket: `campuspass-face-snapshots`
- **Visibility:** Strictly **PRIVATE** (`public = false`).
- **File Hierarchy:** `visitors/{visitor_id}/face_snapshot.jpg`
- **File Validation:** Maximum file size 2 MB; MIME types restricted to `image/jpeg` and `image/png`.

### Supabase Storage RLS Policies
```sql
-- Create bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campuspass-face-snapshots',
  'campuspass-face-snapshots',
  false,
  2097152, -- 2MB
  ARRAY['image/jpeg', 'image/png']
);

-- Policy 1: Allow public registration upload
CREATE POLICY "Allow public upload for registration"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'campuspass-face-snapshots');

-- Policy 2: Restrict viewing to authorized staff (or authenticated user for own photo)
CREATE POLICY "Staff can view face snapshots"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'campuspass-face-snapshots' AND
    (public.is_staff() OR auth.uid()::text = (storage.foldername(name))[2])
  );

-- Policy 3: Restrict deletion to staff or retention cleanup
CREATE POLICY "Staff can delete snapshots"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'campuspass-face-snapshots' AND public.is_staff());
```

---

## 9. PRESERVATION OF CORE CAMPUSPASS WORKFLOWS

All 11 existing operational journeys are preserved without behavioral regressions:

1. **Individual Visitor Journey:**
   - Registration writes to `visitors` and creates a `visit_records` row in `PENDING` status.
   - Guard Turnstile approves via `approve_visitor(visitor_id)` $\rightarrow$ `status: 'APPROVED'`.
   - Guard checks in via `check_in_visitor(visitor_id)` $\rightarrow$ `status: 'INSIDE'`.
2. **Group Delegation Registration:**
   - Leader registers header contingent in `visitor_groups`.
   - Leader phone captures members sequentially. Each member is inserted into `visitors` and joined via `visitor_group_members`.
   - Each member receives their own independent `visit_records` row.
3. **Decoupled Phone OTP & GPS Permissions:**
   - Unique expiring access tokens are created in `visitor_access_tokens`.
   - Members open their own tokenized links on their personal phones.
   - Leader phone location **never** applies to group members.
4. **Reception QR Self-Checkout:**
   - Visitor scans gate QR, submits token to Edge Function `visitor-checkout`.
   - Token is verified, active `INSIDE` visit is transitioned to `CHECKED_OUT`, and `exit_time` is stamped.
   - Duplicate checkout requests are rejected with `already checked out`.
5. **GPS Possible-Exit Caution Alerts:**
   - Background Edge Function calculates Haversine distance.
   - Readings $>50\text{m}$ accuracy are classified as `LOCATION_UNCERTAIN`.
   - 3 consecutive reliable outside readings trigger `possible_exit_alert = true` and log an audit event.
   - **GPS never changes visit status to CHECKED_OUT.**
6. **Admin Reporting & CSV Export:**
   - Real-time aggregation queries on `visit_records` and `audit_logs`.
   - Formula injection protection (`'`, `+`, `-`, `@`) is preserved.

---

## 10. STEP-BY-STEP MIGRATION & ROLLBACK STRATEGY

### Phase 1: Local Supabase Staging & Docker Validation
1. Install Supabase CLI locally on developer machine:
   ```powershell
   npm install -g supabase
   ```
2. Initialize Supabase in project directory:
   ```powershell
   supabase init
   ```
3. Apply migration scripts to local PostgreSQL container:
   ```powershell
   supabase start
   ```
4. Verify Supabase Studio is accessible at `http://localhost:54323`.

### Phase 2: Client SDK Integration
1. Install `@supabase/supabase-js`:
   ```powershell
   npm install @supabase/supabase-js
   ```
2. Create `src/services/supabase.ts` with transparent Demo Mode detection:
   ```typescript
   export const isSupabaseConfigured = Boolean(
     import.meta.env.VITE_SUPABASE_URL &&
     import.meta.env.VITE_SUPABASE_ANON_KEY &&
     import.meta.env.VITE_SUPABASE_URL !== 'https://your-project.supabase.co'
   );
   ```
3. Implement `src/services/supabaseDataService.ts` to replace `firestoreService.ts`.

### Phase 3: Data Migration & Verification
1. Export existing LocalStorage / prototype data into structured JSON format.
2. Run database seeding script inserting existing visitors into `visitors` and visits into `visit_records`.
3. Verify row counts and foreign key integrity.

### Phase 4: Cutover & Rollback Safety Net
- **Zero-Downtime Dual Mode:** The application checks `isSupabaseConfigured`. If Supabase keys are absent, it operates in LocalStorage Demo Mode.
- **Rollback Plan:**
  - If a fatal issue occurs during Supabase staging, setting `VITE_SUPABASE_URL=''` immediately reverts the frontend to the verified LocalStorage Demo Mode without data loss.

---

## 11. BEGINNER CHECKLIST FOR STAGE S1

When you are ready to begin Stage S1 (Implementation):
- [ ] Create a free Supabase account at [supabase.com](https://supabase.com/).
- [ ] Create a new project called `campuspass-vms`.
- [ ] Save your Project URL and Anon Public Key into your password manager.
- [ ] Install Docker Desktop on Windows (only if you want local offline containers; otherwise Supabase Cloud works out-of-the-box in your browser!).

Stage S0 Architecture Audit & Blueprint is complete.

