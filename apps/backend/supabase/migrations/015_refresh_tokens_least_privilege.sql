-- ============================================================================
-- ReviewAI - Migration 015: Enforce Least-Privilege Grants on refresh_tokens
-- ============================================================================
-- Source of excessive privileges:
-- Supabase default schema privileges (ALTER DEFAULT PRIVILEGES FOR ROLE postgres /
-- supabase_admin IN SCHEMA public) automatically grant TRUNCATE, REFERENCES,
-- TRIGGER (and MAINTAIN in PG17) on newly created tables to service_role.
--
-- Minimum safe correction:
-- Revoke all table privileges on public.refresh_tokens from service_role (and
-- PUBLIC/anon/authenticated as defense-in-depth) and re-grant only DML
-- privileges required by backend operations (SELECT, INSERT, UPDATE, DELETE).
-- ============================================================================

REVOKE ALL ON TABLE public.refresh_tokens FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.refresh_tokens FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.refresh_tokens FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        REVOKE ALL ON TABLE public.refresh_tokens FROM service_role;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refresh_tokens TO service_role;
    END IF;
END
$$;
