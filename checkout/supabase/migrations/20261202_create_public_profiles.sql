-- =====================================================================
-- CAMPUSPASS — PUBLIC.PROFILES MIGRATION & SCHEMA CACHE REFRESH
-- Migration Version: 20261202_create_public_profiles.sql
-- Target: PostgreSQL 15+ (Supabase Test Project: xqpmxplnbieykzlsdcbn)
--
-- Exact schema and RLS alignment with CampusPass baseline migration
-- (supabase/migrations/20261110_init_schema.sql) and Checkout / Admin
-- application queries:
--   - Checkout (DevDemoCheckoutService): SELECT id, role, is_active FROM public.profiles WHERE id = auth.uid()
--   - Admin (AuthContext):               SELECT role, full_name FROM public.profiles WHERE id = auth.uid()
-- =====================================================================

BEGIN;

-- 1. Security Role Enum (Idempotent)
DO $$ BEGIN
    CREATE TYPE public.security_role AS ENUM ('ADMIN', 'SECURITY', 'VISITOR');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 2. Updated-at Timestamp Trigger Function (Idempotent, pinned search_path)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
END;
$$;

-- 3. Profiles Table (1:1 with auth.users; zero password or secret columns)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role public.security_role NOT NULL DEFAULT 'VISITOR',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_active ON public.profiles(role, is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- 4. Least-Privilege Helper Functions (SECURITY DEFINER with pinned search_path)
CREATE OR REPLACE FUNCTION public.get_current_role()
RETURNS public.security_role
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_role public.security_role;
BEGIN
    SELECT role INTO v_role
    FROM public.profiles
    WHERE id = auth.uid() AND is_active = true;

    RETURN v_role;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_role public.security_role;
BEGIN
    v_role := public.get_current_role();
    RETURN v_role IN ('SECURITY', 'ADMIN');
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_role public.security_role;
BEGIN
    v_role := public.get_current_role();
    RETURN v_role = 'ADMIN';
END;
$$;

-- 5. Automatic Safe Profile Provisioning on auth.users Insert
-- Hardcodes safe non-privileged default 'VISITOR'; NEVER trusts client role metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        email,
        full_name,
        role,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        NEW.id,
        COALESCE(NEW.email, NEW.id::text || '@unknown.invalid'),
        COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'Visitor'),
        'VISITOR',
        true,
        pg_catalog.now(),
        pg_catalog.now()
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- Safe backfill for any auth.users created before public.profiles existed
-- Uses safe default 'VISITOR' role only (staff elevation must be performed explicitly by ADMIN).
INSERT INTO public.profiles (id, email, full_name, role, is_active, created_at, updated_at)
SELECT
    u.id,
    COALESCE(u.email, u.id::text || '@unknown.invalid'),
    COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), 'Visitor'),
    'VISITOR'::public.security_role,
    true,
    COALESCE(u.created_at, pg_catalog.now()),
    pg_catalog.now()
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

-- 6. Strict Row Level Security (RLS) & Privileges
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT (id, email, full_name, role, is_active, created_at, updated_at) ON TABLE public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

-- Authenticated users (VISITOR / SECURITY / ADMIN) can read only their own profile;
-- ADMIN can view all profiles for role administration. SECURITY staff cannot enumerate other users.
DROP POLICY IF EXISTS "profiles_select_self" ON public.profiles;
CREATE POLICY "profiles_select_self" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.is_admin());

-- Only active ADMIN accounts may manage profiles/roles directly
DROP POLICY IF EXISTS "profiles_admin_manage" ON public.profiles;
CREATE POLICY "profiles_admin_manage" ON public.profiles
    FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Least-privilege grants on helper functions
REVOKE ALL ON FUNCTION public.get_current_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_current_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 7. Refresh PostgREST Schema Cache
NOTIFY pgrst, 'reload schema';

COMMIT;
