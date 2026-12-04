# CAMPUSPASS — PHASE 4.1.14: COMPLETE SECURITY DEFINER & PRIVILEGE INVENTORY

**Audit Date:** 2026-11-14  
**Auditor Role:** Senior Supabase/PostgreSQL Security Engineer  
**Mode:** STRICT READ-ONLY AUDIT  
**Scope:** Exhaustive catalog of every `SECURITY DEFINER` function in Baseline, Remediation, and Integration SQL  

---

## 1. COMPREHENSIVE SECURITY DEFINER FUNCTIONS INVENTORY

| Function Signature | Source File | Owner Role | EXECUTE Grants | Pinned search_path | Tables & Objects Accessed |
|---|---|---|---|---|---|
| `public.set_updated_at()` | Baseline L75 | `postgres` | `TRIGGER` | `pg_catalog, pg_temp` | `NEW.updated_at` |
| `public.get_current_role()` | Baseline L252 | `postgres` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `auth.uid()`, `public.profiles` |
| `public.is_staff()` | Baseline L266 | `postgres` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.get_current_role()` |
| `public.is_admin()` | Baseline L277 | `postgres` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.get_current_role()` |
| `public.handle_new_user()` | Baseline L289 | `postgres` | `TRIGGER` | `pg_catalog, pg_temp` | `auth.users`, `public.profiles` |
| `public.admin_assign_staff_role(UUID, security_role)`| Baseline L321 | `postgres` | `authenticated, service_role` | `pg_catalog, pg_temp` | `public.profiles`, `public.is_admin()` |
| `public.record_visitor_location(TEXT, TEXT, ...)` | Baseline L764 | `postgres` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.visitor_access_tokens`, `public.location_events` |
| `public.trg_fn_enforce_visit_record_lifecycle()` | Remediation L196| `postgres` | `TRIGGER` | `pg_catalog, pg_temp` | `public.visit_records` lifecycle enforcement |
| `public.approve_visitor(TEXT, TEXT, TEXT)` | Remediation L322| `campuspass_approval_owner` | `authenticated, service_role` | `public, <digest_schema>, pg_temp` | `public.visit_records`, `public.profiles`, `public.audit_logs` |
| `public.check_in_visitor(TEXT, TEXT, TEXT)` | Remediation L396| `campuspass_checkin_owner` | `authenticated, service_role` | `public, <digest_schema>, pg_temp` | `public.visit_records`, `public.profiles`, `public.audit_logs` |
| `public.visitor_checkout(TEXT, TEXT, TEXT, TEXT, UUID)`| Remediation L475| `campuspass_checkout_owner` | `anon, authenticated, service_role` | `public, <digest_schema>, pg_temp` | `public.visit_records`, `public.visitor_access_tokens`, `public.audit_logs` |
| `public.register_visitor_application(...)` | Integration | `campuspass_registration_owner`| `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.registration_idempotency`, `public.visitors`, `public.visit_records` |
| `public.register_visitor_group(...)` | Integration | `campuspass_registration_owner`| `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.visitor_groups`, `public.visitor_group_members`, `public.visit_records`, `public.group_member_invitations` |
| `public.activate_and_retrieve_checkout_token(...)` | Integration | `campuspass_checkout_owner` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.visit_records`, `public.visitor_access_tokens` |
| `public.request_checkout_handoff(TEXT, TEXT)` | Integration | `campuspass_checkout_owner` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.visitor_access_tokens`, `public.checkout_handoff_tickets` |
| `public.claim_checkout_handoff(TEXT)` | Integration | `campuspass_checkout_owner` | `anon, authenticated, service_role` | `pg_catalog, pg_temp` | `public.checkout_handoff_tickets`, `public.visitor_access_tokens` |
| `private.record_otp_challenge(TEXT, TEXT, TEXT, INET, UUID)`| Integration | `campuspass_checkout_owner` | `service_role strictly` | `pg_catalog, pg_temp` | `public.visitor_otp_verifications` |
| `private.verify_otp_challenge(UUID, TEXT, TEXT, INET)`| Integration | `campuspass_checkout_owner` | `service_role strictly` | `pg_catalog, pg_temp` | `public.visitor_otp_verifications`, `public.visitor_authorization_grants` |
| `private.claim_visit_with_authorization_grant(...)` | Integration | `campuspass_checkout_owner` | `service_role strictly` | `pg_catalog, pg_temp` | `public.visitor_authorization_grants`, `public.visit_records`, `public.visitor_access_tokens` |
| `private.claim_group_member_pass(...)` | Integration | `campuspass_registration_owner`| `service_role strictly` | `pg_catalog, pg_temp` | `public.visitor_authorization_grants`, `public.group_member_invitations`, `public.visit_records` |

---

## 2. WORKFLOW-OWNER ROLES & LEAST-PRIVILEGE TABLE GRANTS

### 2.1 Workflow Role Inventory
Every workflow role is created with `NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB`. Bidirectional role revocation prevents privilege inheritance from client roles (`anon`, `authenticated`, `service_role`):

```sql
ALTER ROLE campuspass_approval_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
ALTER ROLE campuspass_checkin_owner  WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
ALTER ROLE campuspass_checkout_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
ALTER ROLE campuspass_registration_owner WITH NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB;
```

### 2.2 Table-Level Privileges Matrix

| Target Table | `campuspass_approval_owner` | `campuspass_checkin_owner` | `campuspass_checkout_owner` | `campuspass_registration_owner` |
|---|---|---|---|---|
| `public.profiles` | `SELECT (id, role, is_active)` | `SELECT (id, role, is_active)` | `SELECT (id, role, is_active)` | None |
| `public.audit_logs` | `INSERT` | `INSERT` | `INSERT` | None |
| `public.visitors` | None | None | None | `SELECT, INSERT, UPDATE` |
| `public.visit_records` | `SELECT, UPDATE (status, approved_by)` | `SELECT, UPDATE (status, check_in_time)` | `SELECT, UPDATE (status, check_out_time, tokens)` | `SELECT, INSERT, UPDATE` |
| `public.visitor_access_tokens` | None | None | `SELECT, INSERT, UPDATE` | None |
| `public.registration_idempotency` | None | None | None | `SELECT, INSERT, UPDATE` |
| `public.visitor_otp_verifications` | None | None | `SELECT, INSERT, UPDATE` | None |
| `public.visitor_authorization_grants` | None | None | `SELECT, INSERT, UPDATE` | `SELECT, UPDATE` |
| `public.group_member_invitations` | None | None | None | `SELECT, INSERT, UPDATE` |
| `public.checkout_handoff_tickets` | None | None | `SELECT, INSERT, UPDATE` | None |

---

## 3. SEARCH-PATH & PGCRYPTO SECURITY VERIFICATION

1. **Explicit Schema Lockdown:**
   ```sql
   REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
   ```
2. **Pinned Execution Context:**
   Every newly proposed procedure enforces `SET search_path = pg_catalog, pg_temp;`. All database objects are qualified with explicit schema prefixes (`public.`, `private.`, `extensions.`).
3. **Dynamic Discovery Authorization:**
   Because `pgcrypto` functions can reside in `public` or `extensions` depending on the hosting container, the migration script dynamically discovers the schema and grants usage explicitly:
   ```sql
   EXECUTE format('GRANT USAGE ON SCHEMA %I TO campuspass_registration_owner, campuspass_checkout_owner;', v_schema);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %I.digest(text, text) TO campuspass_registration_owner, campuspass_checkout_owner;', v_schema);
   ```

