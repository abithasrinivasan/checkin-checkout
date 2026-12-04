# CAMPUSPASS — PHASE 2.4.12.6: ROLLBACK SPECIFICATIONS & LIMITATIONS

- **Target Engine:** PostgreSQL 15.19
- **Target Test Database:** `campuspass_test`
- **Authoritative Baseline File:** `supabase/migrations/20261110_init_schema.sql` (921 lines)
- **Baseline SHA-256:** `04A9EF05A9C469AB1C42467CF9D18AFCBEE9FACEE5523730230B5F52A9F22F68`
- **Companion Rollback Script:** `CAMPUSPASS_PHASE_2_4_12_6_ROLLBACK_SCRIPT.sql`
- **Classification:** **PARTIAL ROLLBACK (Schema, Functions, Triggers, Policies & ACLs 100% Reconstructed; Data Mutations Irreversible)**

---

## 1. COMPREHENSIVE OBJECT INVENTORY & RESTORATION MAPPING

The following matrix inventories every database object modified by the Phase 2.4.12.6 remediation and maps its exact baseline restoration derived strictly from `supabase/migrations/20261110_init_schema.sql`:

| Object Name | Object Type | Baseline State in 20261110_init_schema.sql | Remediation Modification | Rollback Restoration Action |
| :--- | :--- | :--- | :--- | :--- |
| `trg_visit_records_lifecycle` | Trigger | **Did not exist** | Added `BEFORE UPDATE` trigger on `public.visit_records` | `DROP TRIGGER IF EXISTS` |
| `trg_fn_enforce_visit_record_lifecycle()` | Function | **Did not exist** | Added `SECURITY INVOKER` enforcement logic | `DROP FUNCTION IF EXISTS` |
| `approve_visitor(TEXT, TEXT, TEXT)` | Function | **Did not exist** | Added `SECURITY DEFINER` approval RPC | `DROP FUNCTION IF EXISTS` |
| `check_in_visitor(TEXT, TEXT, TEXT)` | Function | Lines 520–616: Owned by `postgres`, `search_path = public, pg_temp`, `SELECT *`, sets `approved_by` to caller | Owned by `campuspass_checkin_owner`, scalar select, `approved_by` untouched | Re-create exact lines 520–616; re-assign `OWNER TO postgres` |
| `visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID)` | Function | Lines 620–760: Owned by `postgres`, `search_path = public, pg_temp`, leaks visit state | Owned by `campuspass_checkout_owner`, zero info disclosure, hardened lock order | Re-create exact lines 620–760; re-assign `OWNER TO postgres` |
| `campuspass_approval_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `campuspass_checkin_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `campuspass_checkout_owner` | Role | **Did not exist** | `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB` | Revoke all grants, drop dependent functions, `DROP ROLE IF EXISTS` |
| `visit_records_staff_update` | Policy | Lines 471–475: `FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff())` | Narrowed to notes and updated_at | Re-create exact lines 471–475 |
| `audit_logs_staff_insert` | Policy | Lines 505–508: `FOR INSERT TO authenticated WITH CHECK (public.is_staff())` | Dropped to enforce RPC provenance | Re-create exact lines 505–508 |
| `location_events_staff_insert`| Policy | Lines 490–493: `FOR INSERT TO authenticated WITH CHECK (public.is_staff())` | Dropped to enforce RPC provenance | Re-create exact lines 490–493 |
| Workflow Owner Policies (10) | Policies | **Did not exist** | Added RLS access for workflow owner roles | Drop all 10 policies |
| Column-level Grant on `visit_records` | Column ACL | Baseline: Table-level access governed by RLS | Restricted `UPDATE (security_officer_notes, updated_at)` | `REVOKE UPDATE (security_officer_notes, updated_at) FROM authenticated` |

---

## 2. OPERATIONAL LIMITATIONS & IRREVERSIBLE IMPACTS

Executing `CAMPUSPASS_PHASE_2_4_12_6_ROLLBACK_SCRIPT.sql` returns the database catalog, schemas, triggers, functions, policies, and privileges to a 100% byte-for-byte semantic match with the original baseline migration. However, **the rollback is classified as PARTIAL due to the following real-world operational constraints**:

1. **Irreversible Data Mutations During Remediation Runtime:**
   - Any visits approved, checked in, or checked out while the remediation was active remain in their transitioned states (`APPROVED`, `CHECKED_IN`, `CHECKED_OUT`). Rollback does NOT revert state machine timestamps or audit records.
2. **Access Token Revocation & Hash Invalidation:**
   - Single-use and parent-visit tokens revoked during checkout execution cannot be restored to active status without manual cryptographic re-issuance.
3. **Audit Log Continuity:**
   - Cryptographic hashes and audit log entries generated during the remediation window remain permanently recorded in `public.audit_logs`.
4. **Sequence Discontinuities:**
   - Synthetic ID sequences or diagnostic log serial IDs consumed during test runs or active workflows are monotonically increasing and will leave gaps.
5. **Connection Pooler & Prepared Statement Plan Invalidation:**
   - Rollback recreates procedures and drops owner roles. Connection poolers (e.g. Supavisor, PgBouncer) caching prepared statements or session states must be reloaded/discarded (`DISCARD ALL` or restart pooler).

