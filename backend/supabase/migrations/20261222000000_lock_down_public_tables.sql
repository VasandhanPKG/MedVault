-- ==============================================================================
-- MedVault: lock down every table in the public schema
--
-- Why: the previous policies were USING (true) / WITH CHECK (true), so anyone
-- holding the publishable (anon) key, which ships inside the frontend bundle,
-- could read and modify all patient data, password hashes and emergency tokens.
--
-- Access model after this migration:
--   * The browser uses Supabase only for sign-in (supabase.auth). It never
--     queries tables, storage or RPC directly.
--   * All data access goes through the MedVault backend, which uses the
--     secret key (service_role). service_role bypasses RLS and keeps working.
--   * anon and authenticated roles get no table, sequence or function access,
--     and no RLS policies: default deny.
--
-- Safe to run more than once. Run in Supabase Dashboard > SQL Editor.
-- ==============================================================================

BEGIN;

-- 1. Enable RLS and drop every existing policy on every public table,
--    including tables created outside supabase-schema.sql
--    (health_conditions, vaccinations).
DO $$
DECLARE
    target_table record;
    existing_policy record;
BEGIN
    FOR target_table IN
        SELECT c.relname AS table_name
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p')
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target_table.table_name);
    END LOOP;

    FOR existing_policy IN
        SELECT tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', existing_policy.policyname, existing_policy.tablename);
    END LOOP;
END
$$;

-- 2. Remove client-role privileges on existing objects (tables, views,
--    materialized views, sequences, functions). RLS is the second layer;
--    without privileges the Data API refuses the request outright.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;

-- The backend keeps full access.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- 3. Objects created later by postgres in public start locked down too.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO service_role;

COMMIT;

-- ==============================================================================
-- Verification: every row should show rls_enabled = true, policies = 0,
-- and empty client_privileges.
-- ==============================================================================
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    (SELECT count(*) FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies,
    coalesce((
        SELECT string_agg(DISTINCT g.grantee || ':' || g.privilege_type, ', ')
        FROM information_schema.role_table_grants g
        WHERE g.table_schema = 'public'
          AND g.table_name = c.relname
          AND g.grantee IN ('anon', 'authenticated', 'PUBLIC')
    ), '') AS client_privileges
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p', 'v', 'm')
ORDER BY c.relname;
