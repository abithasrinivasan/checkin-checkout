# CAMPUSPASS — PHASE 2.4.12.5: ROLLBACK SPECIFICATIONS & LIMITATIONS

- **Target Engine:** PostgreSQL 15.19
- **Target Test Database:** `campuspass_test`
- **Authoritative Baseline File:** `supabase/migrations/20261110_init_schema.sql` (921 lines)
- **Baseline SHA-256:** `04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68`
- **Companion Rollback Script:** `CAMPUSPASS_PHASE_2_4_12_5_ROLLBACK_SCRIPT.sql`
- **Classification:** **PARTIAL ROLLBACK (Schema, Functions, Triggers, Policies & ACLs 100% Reconstructed; Data Mutations Irreversible)**

---

## 1. COMPREHENSIVE OBJECT INVENTORY & RESTORATION MAPPING

The following matrix inventories every database object modified by the Phase 2.4.12.5 remediation and maps its exact baseline restoration derived strictly from `supabase/migrations/20261110_init_schema.sql`:

| Object Name | Object Type | Baseline State in 20261110_init_schema.sql | Remediation Modification | Rollback Restoration Action |
| :--- | :--- | :--- | :--- | :--- |
| `trg_visit_records_lifecycle` | Trigger | **Did not exist** | Added `BEFORE UPDATE` trigger on `public.visit_records` | `DROP TRIGGER IF EXISTS` |
| `trg_fn_enforce_visit_record_lifecycle()` | Function | **Did not exist** | Added `SECURITY INVOKER` enforcement logic | `DROP FUNCTION IF EXISTS` |
| `approve_visitor(TEXT, TEXT, TEXT)` | Function | **Did not exist** | Added `SECURITY DEFINER` approval RPC | `DROP FUNCTION IF EXISTS` |
| `check_in_visitor(TEXT, TEXT, TEXT)` | Function | Lines 520–616: Owned by `postgres`, `search_path = public, pg_temp`, `SELECT *`, sets `approved_by` to caller | Lines 8.2: Owned by `campuspass_checkin_owner`, scalar select, `approved_by` untouched | Re-create exact lines 520–616; re-assign `OWNER TO postgres` |
| `visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID)` | Function | Lines 620–760: Owned by `postgres`, `search_path = public, pg_temp`, leaks visit state | Lines 8.3: Owned by `campuspass_checkout_owner`, zero info disclosure, hardened lock order | Re-create exact lines 620–760; re-assign `OWNER TO postgres` |
| `campuspass_approval_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `campuspass_checkin_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `campuspass_checkout_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `visit_records_staff_update` | Policy | Lines 471–475: `FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff())` | Narrowed to notes and updated_at | Re-create exact lines 471–475 |
| `audit_logs_staff_insert` | Policy | Lines 505–508: `FOR INSERT TO authenticated WITH CHECK (public.is_staff())` | Dropped to enforce RPC provenance | Re-create exact lines 505–508 |
| `location_events_staff_insert`| Policy | Lines 490–493: `FOR INSERT TO authenticated WITH CHECK (public.is_staff())` | Dropped to enforce RPC provenance | Re-create exact lines 490–493 |
| Workflow Owner Policies (10) | Policies | **Did not exist** | Added RLS access for workflow owner roles | Drop all 10 policies |
| Column-level Grant on `visit_records` | Column ACL | Baseline: Table-level access governed by RLS | Restricted `UPDATE (security_officer_notes, updated_at)` | `REVOKE UPDATE (security_officer_notes, updated_at) FROM authenticated` |
| Direct `INSERT` on `audit_logs`, `location_events` | Table ACL | Baseline: Table-level access governed by RLS | Explicitly revoked from `authenticated, anon` | Permissions restored via RLS policies matching baseline |
| Function Execute ACLs | Function ACL | Baseline: Lines 911–921 | Re-assigned to workflow procedures | Restore exact execution grants from lines 911–921 |

---

## 2. DEPENDENCY-SAFE EXECUTION SEQUENCE

To avoid PostgreSQL errors when dropping roles that own objects or hold privileges:
1. Re-assign or drop all functions owned by workflow roles (`check_in_visitor` and `visitor_checkout` re-owned by `postgres`; `approve_visitor` dropped).
2. Drop all RLS policies scoped to workflow roles.
3. Revoke all privileges on tables, columns, sequences, types, and schemas from workflow roles.
4. Execute `DROP ROLE IF EXISTS` on the three workflow owner roles.

---

## 3. CONCISE LIST OF REMAINING OPERATIONAL LIMITATIONS

Why this rollback is strictly classified as **PARTIAL ROLLBACK**:

1. **Consumed Access Tokens Remain Revoked:**
   Any token transitioned to `is_revoked = true` during test checkouts remains revoked in `public.visitor_access_tokens`. To re-use a test token, it must be manually reset (`UPDATE visitor_access_tokens SET is_revoked = false`) or re-seeded.
2. **Immutable Audit History:**
   Audit rows appended to `public.audit_logs` during test runs (`VISITOR_APPROVED`, `VISITOR_CHECK_IN`, `VISITOR_CHECK_OUT`) remain permanently recorded in the append-only table.
3. **Connection Pooler Plan Cache Invalidation:**
   PostgreSQL connection poolers (PgBouncer, Supabase Supavisor) cache prepared statements and role metadata. Dropping workflow roles requires executing `DISCARD ALL;` or reloading the connection pooler.
4. **Client Application JWT Invalidation:**
   Any frontend client holding active JWTs that attempt to call `approve_visitor()` will receive `ERROR: 42883 (function approve_visitor does not exist)` immediately after rollback.
