# CAMPUSPASS — STAGE S2: SUPABASE DATA SERVICE ADAPTER & EDGE FUNCTIONS IMPLEMENTATION REPORT

**Project:** CampusPass Visitor Management System  
**Stage:** Stage S2 — Supabase Data Service Adapter & Local Edge Functions  
**Date:** November 10, 2026  
**Status:** COMPLETE (Ready for Review; Strictly Non-Production)

---

## 1. Executive Summary

Stage S2 introduces the isolated Supabase Data Service Layer and local trusted Edge Functions for CampusPass. This stage establishes a complete, parallel backend interface that mirrors the existing Firestore and Cloud Functions architecture while adhering to PostgreSQL best practices, Row-Level Security (RLS), and DPDP Act 2023 compliance.

### Strict Scope & Security Guardrails Maintained
1. **Zero UI Disruption:** No existing UI components were modified. Existing visitor registration, group face scanning, OTP verification, and turnstile workflows continue operating normally.
2. **Dual-Mode Transparent Operation:** When Supabase environment variables are absent (or in Demo Mode), `SupabaseDataService` transparently delegates to `StorageService` (LocalStorage).
3. **Frontend Service-Role Key Isolation:** Frontend code references only the public `anon` key. The high-privilege `service_role` key is strictly prohibited and guarded at client initialization.
4. **Hardened Transaction Safety:** Critical state mutations (check-in, checkout, GPS breadcrumbs) invoke PostgreSQL `SECURITY DEFINER` stored procedures with row-level locks (`FOR UPDATE`), eliminating race conditions and duplicate checkouts.
5. **Non-Production Invariant:** No migrations were pushed to live cloud databases, and no Edge Functions were deployed to Supabase Cloud. Stage S3 has **not** been started.

---

## 2. Architecture & File Inventory

```
campuspass-visitor-management/
├── src/
│   ├── services/
│   │   ├── supabase.ts                   # Supabase client singleton & PKCE config
│   │   ├── supabaseDataService.ts        # [NEW] Complete Supabase data service adapter
│   │   ├── firestoreService.ts           # [PRESERVED] Existing Firebase adapter (unbroken)
│   │   ├── storage.ts                    # [PRESERVED] LocalStorage engine & Demo fallback
│   │   └── locationService.ts            # [PRESERVED] Haversine geofence calculation
├── supabase/
│   ├── migrations/
│   │   └── 20261110_init_schema.sql      # Hardened PostgreSQL schema & RLS policies
│   └── functions/
│       ├── register-visitor/index.ts     # [NEW] Individual visitor registration & token issuance
│       ├── register-group/index.ts       # [NEW] Delegation roster & group member creation
│       ├── verify-visitor-token/index.ts # [NEW] SHA-256 token validation & visit resolution
│       ├── visitor-checkout/index.ts     # [NEW] Secure visitor checkout & token revocation
│       └── record-gps-location/index.ts  # [NEW] Coordinate verification & Haversine geofence
└── scratch/
    ├── test_stage_s2_supabase_adapter.ts # [NEW] 31-point adapter & Edge Function test suite
    └── test_stage_s1_2_security_remediation.ts # [PRESERVED] 28-point role security test suite
```

---

## 3. Data Service Adapter API Mapping

The `SupabaseDataService` class provides a drop-in 1:1 replacement for `FirestoreService`:

| Method | Target Supabase Entity / Stored Procedure | Demo Fallback (LocalStorage) | Production Error Behavior |
| :--- | :--- | :--- | :--- |
| `saveVisitor(visitor)` | `public.visitors` (UPSERT by `visitor_id`) | Delegates to `StorageService` | Graceful catch & retry |
| `getVisitorById(visitorId)` | `public.visitors` (SELECT by `visitor_id`) | Delegates to `StorageService` | Returns `null` on missing |
| `saveGroup(group)` | `public.visitor_groups` (UPSERT by `group_id`) | Delegates to `StorageService` | Graceful catch |
| `getGroupById(groupId)` | `public.visitor_groups` + `group_members` | Delegates to `StorageService` | Returns `null` on missing |
| `saveVisitRecord(record)` | `public.visit_records` (UPSERT by `visit_id`) | Delegates to `StorageService` | Auto-resolves visitor UUID |
| `getActiveVisits()` | `public.visit_records` (SELECT WHERE `status = 'INSIDE'`) | Delegates to `StorageService` | Returns active on-campus list |
| `approveVisitorEntry(id, guardId)` | `public.visit_records` + `public.audit_logs` | Delegates to `StorageService` | Atomically transitions to `APPROVED` |
| `checkInVisitor(id, guardId)` | `public.check_in_visitor(p_visit_id, ...)` RPC | Delegates to `StorageService` | Enforces `is_staff()` and row lock |
| `rejectVisitorEntry(id, reason)` | `public.visit_records` + `public.audit_logs` | Delegates to `StorageService` | Requires mandatory reason |
| `recordVisitorExit(id, token)` | `public.visitor_checkout(p_visit_id, ...)` RPC | Delegates to `StorageService` | Rejects duplicate; requires staff/token |
| `updateVisitorLocation(params)` | `public.record_visitor_location(...)` RPC | Delegates to `StorageService` | Strictly non-fallback in production |
| `getAuditLogs()` | `public.audit_logs` (ORDER BY `created_at DESC`) | Delegates to `StorageService` | Returns tamper-evident audit logs |
| `getAllVisitors()` | `public.visitors` (ORDER BY `created_at DESC`) | Delegates to `StorageService` | Returns all profiles |
| `getAllGroups()` | `public.visitor_groups` | Delegates to `StorageService` | Returns all delegations |
| `getAllVisitRecords()` | `public.visit_records` | Delegates to `StorageService` | Normalized record list |
| `getSecurityUsers()` | `public.profiles` (WHERE `role IN ('SECURITY', 'ADMIN')`) | Delegates to `StorageService` | Returns staff roster |
| `saveSecurityUser(user)` | `public.profiles` (UPSERT by `id`) | Delegates to `StorageService` | Role assigned via profiles |
| `updateSecurityUser(id, upd)` | `public.profiles` (UPDATE) | Delegates to `StorageService` | Controlled administrative update |
| `getAdminStats()` | Aggregated metrics across tables | Delegates to `StorageService` | Real-time counts & tallies |

---

## 4. Local Edge Functions Architecture

All Edge Functions follow the Supabase Edge runtime standards (Deno, HTTP handler, CORS preflight):

### 4.1 `register-visitor` (`supabase/functions/register-visitor/index.ts`)
- **Validation:** Enforces mandatory fields (`fullName`, `phone`, `purpose`, `hostName`).
- **DPDP Act 2023:** Enforces `consentGiven === true`. Rejects requests without explicit consent.
- **Token Generation:** Generates 32-byte cryptographic random token, computes SHA-256 hash, and inserts into `visitor_access_tokens` with 24-hour expiration.
- **Relational Integrity:** Creates `visitors` identity record and linked initial `visit_records` in `PENDING` status.

### 4.2 `register-group` (`supabase/functions/register-group/index.ts`)
- **Delegation Roster:** Creates leader in `visitors`, creates delegation header in `visitor_groups`, registers all roster members in `visitors`, links members in `visitor_group_members`, and creates individual visit records for each member.
- **Audit Logging:** Inserts audit trail with `actor_role: 'LEADER'`.

### 4.3 `verify-visitor-token` (`supabase/functions/verify-visitor-token/index.ts`)
- **Authentication:** Accepts bearer token via `Authorization: Bearer <token>` or JSON payload.
- **SHA-256 Hash Matching:** Hashes candidate token and queries `visitor_access_tokens`.
- **Validation:** Verifies `is_revoked === false` and `expires_at > now()`. Returns visitor identity and active visit details.

### 4.4 `visitor-checkout` (`supabase/functions/visitor-checkout/index.ts`)
- **Authorization:** Verifies authenticated security officer session OR valid active visitor access token.
- **RPC Invocation:** Delegates to `public.visitor_checkout()` stored procedure.
- **Concurrency & Duplicates:** Locks row `FOR UPDATE`, checks if visit is already `CHECKED_OUT` (returning HTTP 409), stamps `check_out_time`, and revokes the one-time access token.

### 4.5 `record-gps-location` (`supabase/functions/record-gps-location/index.ts`)
- **Input Validation:** Enforces geographic bounds (`-90 <= lat <= 90`, `-180 <= lng <= 180`, `accuracy >= 0`).
- **Haversine Geofence:** Calculates distance from campus center (13.0827, 80.2707) and assigns `INSIDE_CAMPUS` (<= 350m) or `OUTSIDE_CAMPUS`.
- **RPC Invocation:** Calls `public.record_visitor_location()` with token ownership verification.

---

## 5. Verification & Test Suite Results

### Test Suite 1: `scratch/test_stage_s2_supabase_adapter.ts` (31 Checks)
```
CAMPUSPASS — STAGE S2 SUPABASE DATA SERVICE ADAPTER TEST SUITE
--- SECTION 1: Transparent Demo Mode Verification ---
  ✓ PASS: Demo Mode: saveVisitor & getVisitorById retrieve from StorageService
  ✓ PASS: Demo Mode: Visitor data matches saved payload
  ✓ PASS: Demo Mode: saveGroup & getGroupById retrieve from StorageService
  ✓ PASS: Demo Mode: Group companyName matches
  ✓ PASS: Demo Mode: saveVisitRecord saved to StorageService
  ✓ PASS: Demo Mode: approveVisitorEntry succeeds
  ✓ PASS: Demo Mode: checkInVisitor succeeds
  ✓ PASS: Demo Mode: getActiveVisits returns checked-in visitor
  ✓ PASS: Demo Mode: recordVisitorExit succeeds
  ✓ PASS: Demo Mode: duplicate recordVisitorExit is rejected

--- SECTION 2: Mocked Supabase Database Adapter & RPC Routing ---
  ✓ PASS: Supabase Mode: saveVisitor upserts into visitors table
  ✓ PASS: Supabase Mode: getVisitorById maps columns back to Visitor model
  ✓ PASS: Supabase Mode: saveVisitRecord inserts record with visitor FK
  ✓ PASS: Supabase Mode: checkInVisitor invokes check_in_visitor RPC
  ✓ PASS: check_in_visitor received correct p_visit_id
  ✓ PASS: Supabase Mode: recordVisitorExit invokes visitor_checkout RPC
  ✓ PASS: visitor_checkout received valid visitor token
  ✓ PASS: Supabase Mode: updateVisitorLocation invokes record_visitor_location RPC
  ✓ PASS: Supabase Mode: updateVisitorLocation enforces strict non-demo execution
  ✓ PASS: Supabase Mode: coordinates > 90 lat are rejected client-side
  ✓ PASS: Supabase Mode: saveSecurityUser writes to profiles table

--- SECTION 3: Edge Function Contract Invariants ---
  ✓ PASS: Token hashing generates 64-character SHA-256 hex string
  ✓ PASS: Haversine distance at center is 0 meters
  ✓ PASS: Point outside 350m perimeter calculates distance > 350m

--- SECTION 4: Regression & Non-Breakage Verification ---
  ✓ PASS: FirestoreService.saveVisitor remains available
  ✓ PASS: FirestoreService.approveVisitorEntry remains available
  ✓ PASS: FirestoreService.checkInVisitor remains available
  ✓ PASS: FirestoreService.updateVisitorLocation remains available
  ✓ PASS: StorageService.getVisitors remains available
  ✓ PASS: StorageService.recordVisitorExit remains available
  ✓ PASS: StorageService.updateVisitorLocation geofence evaluation remains available

TOTAL PASS: 31 | TOTAL FAIL: 0
```

### Test Suite 2: `scratch/test_stage_s1_2_security_remediation.ts` (28 Checks)
```
TOTAL CHECKS: 28 | PASSED: 28 | FAILED: 0
>>> ALL 28 TEST CHECKS PASSED SUCCESSFULLY. <<<
```

### Compilation & Build Verification
- `npx tsc --noEmit`: Exit Code 0 (Zero type errors)
- `npm run build`: Exit Code 0 (`dist/` built successfully in 11.41s)

---

## 6. Next Steps & Approval Gate

Stage S2 is complete. In compliance with strict execution boundaries:
- **No live Supabase migrations applied.**
- **No Edge Functions deployed to cloud.**
- **Stage S3 has NOT been started.**
- Awaiting user review and authorization.

