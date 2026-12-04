# CAMPUSPASS — STAGE S1.1: REA-BASED SUPABASE SECURITY INVESTIGATION
**Investigation Date:** 2026-11-10  
**Methodology:** Reverse Engineer Anything (REA) Static AST Analysis & Deep Adversarial Code Tracing  
**Target:** Stage S1 Supabase Implementation (`supabase/migrations/20261110_init_schema.sql`, `src/services/supabase.ts`, `src/context/AuthContext.tsx`, `.env.example`, `.env.local`)  
**Investigator:** Antigravity Autonomous Security Engineer (REA Profile)  
**Status:** COMPLETE — CRITICAL VULNERABILITIES CONFIRMED — STAGE S2 BLOCKED

---

## 1. Architecture and Dependency Map

Using REA's static JavaScript and TypeScript analyzer (`analyze_javascript_application`), we inspected the application inventory across 45 relevant files, traversing 52,664 AST nodes and cataloging 1,341 findings.

```mermaid
flowchart TD
    subgraph Frontend_UI ["Frontend Layer (React 18 + Vite)"]
        UI_Scanner["ReceptionScannerPage / IndividualRegistrationPage"]
        UI_Turnstile["TurnstileApprovalPage / SecurityDashboardPage"]
        UI_Auth["StaffLoginPage / ProtectedRoute"]
    end

    subgraph Service_Boundary ["Client Service Boundary"]
        AuthCtx["AuthContext.tsx<br/>(Firebase Auth Active)"]
        SupaClient["supabase.ts<br/>(Target SDK Init)"]
        DataService["storage.ts / firestoreService.ts<br/>(LocalStorage / Firestore)"]
    end

    subgraph Target_Backend ["Target Supabase Backend (Stage S1 DDL)"]
        PG_Profiles["public.profiles"]
        PG_Visits["public.visit_records"]
        PG_Visitors["public.visitors"]
        PG_Groups["public.visitor_groups & members"]
        PG_Tokens["public.visitor_access_tokens"]
        PG_GPS["public.location_events"]
        PG_Audit["public.audit_logs (Immutable)"]
        PG_RPC["Stored Procedures<br/>(check_in_visitor, visitor_checkout, record_visitor_location)"]
    end

    UI_Auth --> AuthCtx
    UI_Scanner --> DataService
    UI_Turnstile --> DataService

    AuthCtx -.->|Target S4 Migration| SupaClient
    DataService -.->|Target S5 Drop-in| SupaClient

    SupaClient -->|PostgreSQL Wire & RLS| PG_Profiles
    SupaClient -->|PostgreSQL Wire & RLS| PG_Visits
    SupaClient -->|PostgreSQL Wire & RLS| PG_Visitors
    SupaClient -->|PostgreSQL Wire & RLS| PG_Groups
    SupaClient -->|PostgreSQL Wire & RLS| PG_Tokens
    SupaClient -->|PostgreSQL Wire & RLS| PG_GPS
    SupaClient -->|PostgreSQL Wire & RLS| PG_Audit
    SupaClient -->|RPC Calls| PG_RPC
```

### Key Architectural Evidence:
* **Decoupled Client SDK:** [`src/services/supabase.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabase.ts) is fully instantiated and enforces an active client-side guard preventing `VITE_SUPABASE_SERVICE_ROLE_KEY` exposure.
* **Transition State:** The frontend UI and [`src/context/AuthContext.tsx`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/context/AuthContext.tsx) currently authenticate via Firebase Auth custom claims, while Supabase Auth and PostgreSQL RLS represent the target backend designed in Stage S1.
* **Database State:** The database migration [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql) exists **only as a local repository script**. It has not yet been applied to a live Supabase Cloud database.

---

## 2. Authentication and Authorization Flow

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Security Officer / Admin
    participant Client as React Browser (StaffLoginPage)
    participant AuthContext as AuthContext.tsx
    participant SupaAuth as Supabase Auth (auth.users)
    participant PG_Profiles as public.profiles Table
    participant RLS as PostgreSQL RLS Kernel

    Staff->>Client: Enters Email & Password
    Client->>SupaAuth: signInWithPassword({ email, password })
    SupaAuth-->>Client: Returns JWT with auth.uid()
    Client->>AuthContext: Store session, start 8h shift timer
    Client->>PG_Profiles: SELECT role FROM profiles WHERE id = auth.uid()
    RLS->>PG_Profiles: Evaluates "profiles_select_self" (id = auth.uid())
    PG_Profiles-->>Client: Returns role ('ADMIN' | 'SECURITY')
    Client->>Client: Enables Admin / Turnstile features
```

### Detailed Trace:
1. **Client Initialization ([`src/services/supabase.ts`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/src/services/supabase.ts#L36-L75)):**
   * Reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   * Evaluates `isSupabaseConfigured`. If placeholder values are detected, sets `supabase = null` and activates Demo Mode fallback.
   * If a service-role key is detected, throws a fatal error: `FATAL SECURITY VIOLATION: Supabase service_role key must never be exposed to the client application.`
2. **Role Verification ([`supabase/migrations/20261110_init_schema.sql#L244-L278`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql#L244-L278)):**
   * Server-side authorization relies on `public.get_current_role()`, which queries `public.profiles` for `auth.uid()`.
   * Helper functions `public.is_staff()` (`SECURITY` or `ADMIN`) and `public.is_admin()` (`ADMIN` only) enforce boundaries at the PostgreSQL kernel level.
   * **Defect Identified:** There is no automatic `AFTER INSERT ON auth.users` trigger to create a profile row in `public.profiles` when a user signs up. Furthermore, `profiles_admin_manage` requires `is_admin()`, creating a "chicken-and-egg" bootstrap problem where no initial admin profile can be created via client signup.

---

## 3. Database Relationship Map

```mermaid
erDiagram
    auth_users ||--|| profiles : "1:1 id"
    profiles ||--o{ visit_records : "approved_by"
    profiles ||--o{ audit_logs : "actor_id"
    visitors ||--o{ visit_records : "visitor_id"
    visitors ||--o{ visitor_groups : "leader_id"
    visitors ||--o{ visitor_group_members : "visitor_id"
    visitor_groups ||--o{ visitor_group_members : "group_id"
    visitor_groups ||--o{ visit_records : "group_id"
    visit_records ||--o{ visitor_access_tokens : "visit_id"
    visit_records ||--o{ location_events : "visit_id"
```

### Table Definitions & Relationship Integrity:
* **`profiles`:** Foreign key to `auth.users(id)` with `ON DELETE CASCADE`.
* **`visitors`:** Standalone identity table. `visitor_id` is unique (`CPV-2026-XXXX`).
* **`visitor_groups` & `visitor_group_members`:** Properly normalized composite relationship with `UNIQUE(group_id, visitor_id)`.
* **`visit_records`:** Represents physical entry sessions. Links to `visitors(id)` (`ON DELETE RESTRICT`) and `visitor_groups(id)` (`ON DELETE SET NULL`). Includes timestamp check constraint `chk_visit_timestamps`.
* **`visitor_access_tokens`:** Maps hashed bearer tokens to `visit_records` and `visitors`.
* **`location_events`:** Cascades with `visit_records`.
* **`audit_logs`:** Tamper-proof event log. Actor FK set to `NULL` on profile deletion to preserve historical audit trail.

---

## 4. Row-Level Security (RLS) Policy Analysis

Every application table has `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`. We analyzed each policy for read, insert, update, and delete operations:

| Table | SELECT (Read) | INSERT (Create) | UPDATE (Modify) | DELETE (Remove) | Security Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`profiles`** | `auth.uid() = id OR is_admin()` | `is_admin()` | `is_admin()` | `is_admin()` | ⚠️ **Self-signup blocked** |
| **`visitors`** | `is_staff()` | Public (`anon, authenticated`) | `is_staff()` | Denied (No policy) | ⚠️ **Visitors cannot read own pass** |
| **`visitor_groups`** | `is_staff()` | Public (`anon, authenticated`) | `is_staff()` | Denied (No policy) | ✅ Secure |
| **`visitor_group_members`**| `is_staff()` | Public (`anon, authenticated`) | Denied (No policy) | Denied (No policy) | ✅ Secure |
| **`visit_records`** | `is_staff()` | **Public (`WITH CHECK (true)`)** | `is_staff()` | Denied (No policy) | 🚨 **Self-approval vulnerability** |
| **`visitor_access_tokens`** | `is_staff()` | Denied (Managed via RPC) | Denied (Managed via RPC) | Denied (Managed via RPC) | ⚠️ **Visitors cannot read own token** |
| **`location_events`** | `is_staff()` | **Public (`visit.status = 'INSIDE'`)** | Denied (No policy) | Denied (No policy) | 🚨 **Tokenless GPS injection** |
| **`audit_logs`** | `is_staff()` | `is_staff()` & RPC | Explicit `USING (false)` | Explicit `USING (false)` | ✅ **Append-Only Tamper-Proof** |

---

## 5. Stored Procedure Analysis

### 5.1 `check_in_visitor(p_visit_id, p_gate_id, p_guard_notes)`
* **File:** `supabase/migrations/20261110_init_schema.sql#L417-L513`
* **Caller Authorization:** `IF NOT public.is_staff() THEN RAISE EXCEPTION 'PERMISSION DENIED'`.
* **Concurrency Protection:** Uses `SELECT ... FOR UPDATE` row-level lock.
* **Duplicate Prevention:** Checks `v_record.status = 'INSIDE'` and `v_record.status = 'CHECKED_OUT'`.
* **Audit Trail:** Appends `VISITOR_CHECK_IN` record to `audit_logs`.
* **Status:** ✅ **SECURE & VERIFIED**

---

### 5.2 `visitor_checkout(p_visit_id, p_gate_id, p_reason, p_token)`
* **File:** `supabase/migrations/20261110_init_schema.sql#L517-L632`
* **Vulnerable Code Trace (Lines 531–556):**
  ```sql
  IF public.is_staff() THEN
      v_is_authorized := true;
      ...
  ELSIF p_token IS NOT NULL AND p_token <> '' THEN
      IF EXISTS (SELECT 1 FROM public.visitor_access_tokens WHERE ...) THEN
          v_is_authorized := true;
      END IF;
  ELSE
      -- Fallback: For reception QR self-checkout by Visit ID barcode
      -- Allowed only if visit record is currently verified and INSIDE
      v_is_authorized := true;  <-- CRITICAL VULNERABILITY!
  END IF;
  ```
* **Security Flaw:** If `p_token` is omitted or `NULL`, the procedure unconditionally assigns `v_is_authorized := true`.
* **Exploit Scenario:** Any anonymous caller who knows or guesses a `p_visit_id` (e.g. `REC-2026-0001`) can call `visitor_checkout` and force-checkout any active visitor without presenting a token.
* **Status:** 🚨 **CRITICAL VULNERABILITY**

---

### 5.3 `record_visitor_location(p_visit_id, p_lat, p_lng, p_accuracy, ...)`
* **File:** `supabase/migrations/20261110_init_schema.sql#L635-L693`
* **Vulnerable Code Trace:**
  ```sql
  CREATE OR REPLACE FUNCTION public.record_visitor_location(
      p_visit_id TEXT,
      p_latitude DOUBLE PRECISION,
      ...
  )
  ...
  -- Only checks: IF v_record.status <> 'INSIDE' THEN RETURN error
  ```
* **Security Flaw:** The procedure **does not take or validate a visitor access token**, nor does it check caller authentication.
* **Exploit Scenario:** Any anonymous client can invoke `record_visitor_location('REC-2026-0001', 12.34, 56.78, ...)` and inject fake GPS breadcrumbs into another visitor's session.
* **Status:** 🚨 **CRITICAL VULNERABILITY**

---

## 6. Security Attack Scenarios (Adversarial Matrix)

| Attack Scenario | Tested Flow | Observed Mechanism | Verdict |
| :--- | :--- | :--- | :--- |
| **1. Visitor reads another visitor's records** | `SELECT * FROM visitors;` | Restricted by `visitors_staff_select` (`is_staff()`). Anonymous caller receives empty set. | ✅ **BLOCKED** |
| **2. Visitor approves themselves upon registration** | `INSERT INTO visit_records VALUES (..., status='APPROVED', ...);` | Permitted by `visit_records_public_insert` (`WITH CHECK (true)`). No column restrictions enforced. | 🚨 **VULNERABLE** |
| **3. Visitor changes their own visit status directly** | `UPDATE visit_records SET status = 'INSIDE';` | Restricted by `visit_records_staff_update` (`is_staff()`). Anonymous caller is rejected. | ✅ **BLOCKED** |
| **4. Visitor checks out another visitor** | `rpc('visitor_checkout', { p_visit_id: 'REC-XXXX' })` | Lines 548–550 fallback to `v_is_authorized := true` when `p_token` is omitted. | 🚨 **VULNERABLE** |
| **5. SECURITY user performs ADMIN operations** | `INSERT INTO profiles (role='ADMIN', ...);` | Restricted by `profiles_admin_manage` (`is_admin()`). Security role is rejected. | ✅ **BLOCKED** |
| **6. Unauthorized GPS injection** | `rpc('record_visitor_location', { p_visit_id: 'REC-XXXX', ... })` | No token check. Any visitor in `INSIDE` status can receive spoofed coordinates. | 🚨 **VULNERABLE** |
| **7. Reusing expired visitor token** | `rpc('visitor_checkout', { p_token: 'expired' })` | Bypassed completely by passing `p_token: null` to trigger the unauthenticated fallback. | 🚨 **VULNERABLE** |
| **8. Stored procedure parameter abuse** | Supplying victim `p_visit_id` to RPC functions | Both `visitor_checkout` and `record_visitor_location` accept arbitrary victim IDs without proof of ownership. | 🚨 **VULNERABLE** |

---

## 7. Test Evidence

### 7.1 Static Code & AST Analysis Evidence
* **REA Tool Output:** Extracted JavaScript/TypeScript AST inventory from `src` (45 files, 52,664 AST nodes, 1,341 observations).
* **Evidence Hash:** `ev_228c57f22bd6fc6dbeedaf84473b741b99efbc6e6eb258a9740a04a45783c273`.
* **TypeScript Compiler Check:** `npx tsc --noEmit` exited with code 0 (zero type errors).
* **Vite Production Build:** `npm run build` exited with code 0 (built in 13.81s).
* **Automated Unit Tests:** `scratch/test_stage_s1_supabase_setup.ts` passed 31/31 syntactic and structural checks.
* **Camera Fix Tests:** `scratch/test_camera_fix.ts` passed 18/18 checks.

### 7.2 Database Execution Evidence (Transparent Declaration)
* **REAL DATABASE EXECUTION STATUS:** **0 tests executed against a live Supabase database.**
* **Reason:** No live Supabase database connection is active. [`.env.local`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/.env.local) contains placeholder URL `https://your-project-id.supabase.co`.
* All database assertions to date have been static schema and AST evaluations.

---

## 8. Missing Implementations

1. **Supabase Storage Bucket & Storage Policies:**
   * `supabase/migrations/20261110_init_schema.sql` does not include `INSERT INTO storage.buckets` for `campuspass-face-snapshots` or `storage.objects` RLS policies.
2. **`auth.users` Profile Creation Trigger:**
   * Missing trigger `on_auth_user_created` to automatically create a `public.profiles` row when a user signs up.
3. **Visitor Self-Read RLS Policy:**
   * Missing token-based `SELECT` policy allowing visitors to view their own active pass and QR code after registration.
4. **Initial Admin Provisioning Script:**
   * Missing a seed or SQL helper to grant the initial `ADMIN` role to the campus administrator.

---

## 9. Recommended Fixes (Remediation Plan)

### Fix 1: Disallow Self-Approval in `visit_records_public_insert`
```sql
DROP POLICY IF EXISTS "visit_records_public_insert" ON public.visit_records;
CREATE POLICY "visit_records_public_insert" ON public.visit_records
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        status = 'PENDING' AND
        check_in_time IS NULL AND
        check_out_time IS NULL AND
        approved_by IS NULL
    );
```

### Fix 2: Require Token or Staff Auth in `visitor_checkout`
```sql
-- Remove unconditional v_is_authorized := true fallback
IF public.is_staff() THEN
    v_is_authorized := true;
    v_caller_id := auth.uid();
    SELECT role::text INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;
ELSIF p_token IS NOT NULL AND p_token <> '' THEN
    IF EXISTS (
        SELECT 1 FROM public.visitor_access_tokens vat
        JOIN public.visit_records vr ON vr.id = vat.visit_id
        WHERE vr.visit_id = p_visit_id
          AND vat.token_hash = p_token
          AND vat.is_revoked = false
          AND vat.expires_at > now()
    ) THEN
        v_is_authorized := true;
    END IF;
ELSE
    v_is_authorized := false;
END IF;

IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'PERMISSION DENIED: Valid visitor access token or staff authorization required for checkout.'
        USING ERRCODE = '42501';
END IF;
```

### Fix 3: Mandate Access Token in `record_visitor_location`
```sql
CREATE OR REPLACE FUNCTION public.record_visitor_location(
    p_visit_id TEXT,
    p_token TEXT,
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_accuracy DOUBLE PRECISION,
    p_geofence_status public.geofence_status DEFAULT 'OUTSIDE_CAMPUS',
    p_distance_meters DOUBLE PRECISION DEFAULT NULL,
    p_client_timestamp TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB AS $$
...
-- Validate caller is staff OR has valid unrevoked token for this visit_id
IF NOT public.is_staff() THEN
    IF NOT EXISTS (
        SELECT 1 FROM public.visitor_access_tokens vat
        JOIN public.visit_records vr ON vr.id = vat.visit_id
        WHERE vr.visit_id = p_visit_id
          AND vat.token_hash = p_token
          AND vat.is_revoked = false
          AND vat.expires_at > now()
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid or expired visitor token.');
    END IF;
END IF;
```

### Fix 4: Add Automated Profile Creation Trigger
```sql
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, role)
    VALUES (
        new.id,
        new.email,
        COALESCE(new.raw_user_meta_data->>'full_name', 'Campus Staff'),
        'SECURITY'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
```

---

## 10. Stage S2 Readiness Decision

### **FINAL VERDICT: BLOCKED (DO NOT BEGIN STAGE S2)**

**Justification:**
1. The three identified vulnerabilities (Arbitrary Checkout, Tokenless GPS Injection, and Self-Approval) undermine core security requirements of CampusPass.
2. The migration has not yet been applied to a live Supabase Cloud database.
3. Building Stage S2 Edge Functions and RPC data adapters against an insecure and unapplied schema would propagate security flaws into the application code.

**Prerequisites for Unblocking Stage S2:**
1. Apply the 4 SQL fixes above to [`supabase/migrations/20261110_init_schema.sql`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/supabase/migrations/20261110_init_schema.sql).
2. Configure live Supabase Cloud credentials in [`.env.local`](file:///c:/Users/ABITHA%20S/OneDrive/Desktop/GPS%20project%20as%20QR%20scan/.env.local).
3. Apply the hardened DDL in the Supabase SQL editor.
4. Execute live end-to-end RLS test verification.

