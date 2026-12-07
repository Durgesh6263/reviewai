-- ============================================================================
-- ReviewAI - Migration 014: Hardened Refresh Token Persistence & Rotation
-- ============================================================================
-- Security & Compatibility properties:
-- 1. Stores only 64-char SHA-256 hex digests (never plaintext JWTs).
-- 2. Backward compatible with legacy inserts via DEFAULT gen_random_uuid() on family_id & session_id.
-- 3. Uses per-user transaction advisory locks across issuance, rotation, logout, and password updates
--    to eliminate READ COMMITTED race conditions.
-- 4. Enforces atomic single-use rotation and full token-family revocation on replay detection.
-- 5. Provides atomic single-transaction password update + session revocation RPC.
-- 6. Enforces strict RLS and least-privilege privileges (service_role only).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    token_hash char(64) NOT NULL,
    family_id uuid NOT NULL DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL DEFAULT gen_random_uuid(),
    parent_token_id uuid NULL REFERENCES public.refresh_tokens(id) ON DELETE SET NULL,
    issued_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz NULL,
    revoked_at timestamptz NULL,
    revocation_reason varchar(64) NULL,
    ip_address varchar(64) NULL,
    user_agent text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT refresh_tokens_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT refresh_tokens_token_hash_sha256_chk CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT refresh_tokens_expiry_chk CHECK (expires_at > issued_at)
);

-- Idempotent default enforcement if table pre-existed without defaults
ALTER TABLE public.refresh_tokens
    ALTER COLUMN family_id SET DEFAULT gen_random_uuid(),
    ALTER COLUMN session_id SET DEFAULT gen_random_uuid();

COMMENT ON TABLE public.refresh_tokens IS 'Hashed refresh tokens with single-use rotation, family tracking, and revocation audit';
COMMENT ON COLUMN public.refresh_tokens.token_hash IS 'SHA-256 hex digest of refresh token JWT; plaintext tokens are never persisted';
COMMENT ON COLUMN public.refresh_tokens.family_id IS 'Token family identifier shared across rotations of the same login session';
COMMENT ON COLUMN public.refresh_tokens.session_id IS 'Logical session identifier bound to the token family';

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
    ON public.refresh_tokens (user_id, expires_at)
    WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id
    ON public.refresh_tokens (family_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session_id
    ON public.refresh_tokens (session_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
    ON public.refresh_tokens (expires_at);

-- ============================================================================
-- ATOMIC REFRESH TOKEN ISSUANCE RPC (PER-USER SERIALIZED)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.issue_refresh_token(
    p_user_id uuid,
    p_token_hash text,
    p_family_id uuid,
    p_session_id uuid,
    p_expires_at timestamptz,
    p_ip_address varchar DEFAULT NULL,
    p_user_agent text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_new_id uuid;
BEGIN
    IF p_user_id IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
       OR p_expires_at IS NULL OR p_expires_at <= now() THEN
        RAISE EXCEPTION 'Invalid refresh token issuance arguments' USING ERRCODE = '22023';
    END IF;

    -- Serialize all token lifecycle changes for this user
    PERFORM pg_advisory_xact_lock(
        hashtext('rt1:' || p_user_id::text),
        hashtext('rt2:' || p_user_id::text)
    );

    IF NOT EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = p_user_id AND u.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Active user not found for token issuance' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.refresh_tokens (
        user_id,
        token_hash,
        family_id,
        session_id,
        expires_at,
        ip_address,
        user_agent
    )
    VALUES (
        p_user_id,
        p_token_hash,
        COALESCE(p_family_id, gen_random_uuid()),
        COALESCE(p_session_id, gen_random_uuid()),
        p_expires_at,
        p_ip_address,
        p_user_agent
    )
    RETURNING id INTO v_new_id;

    RETURN v_new_id;
END;
$$;

-- ============================================================================
-- ATOMIC SINGLE-USE ROTATION & REPLAY DETECTION RPC (PER-USER SERIALIZED)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rotate_refresh_token(
    p_old_hash text,
    p_new_hash text,
    p_new_expires_at timestamptz,
    p_ip_address varchar DEFAULT NULL,
    p_user_agent text DEFAULT NULL
)
RETURNS TABLE (
    status text,
    user_id uuid,
    family_id uuid,
    session_id uuid,
    new_token_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id uuid;
    v_row public.refresh_tokens%ROWTYPE;
    v_new_id uuid;
BEGIN
    IF p_old_hash IS NULL OR p_old_hash !~ '^[a-f0-9]{64}$' THEN
        RETURN QUERY SELECT 'INVALID_INPUT'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid;
        RETURN;
    END IF;

    IF p_new_hash IS NULL OR p_new_hash !~ '^[a-f0-9]{64}$' OR p_new_expires_at IS NULL OR p_new_expires_at <= now() THEN
        RETURN QUERY SELECT 'INVALID_INPUT'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid;
        RETURN;
    END IF;

    -- Identify token owner first, then acquire user advisory lock before FOR UPDATE
    SELECT rt.user_id
      INTO v_user_id
      FROM public.refresh_tokens rt
     WHERE rt.token_hash = p_old_hash;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'NOT_FOUND'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid;
        RETURN;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('rt1:' || v_user_id::text),
        hashtext('rt2:' || v_user_id::text)
    );

    -- Re-fetch under user advisory lock + FOR UPDATE
    SELECT rt.*
      INTO v_row
      FROM public.refresh_tokens rt
     WHERE rt.token_hash = p_old_hash
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'NOT_FOUND'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid;
        RETURN;
    END IF;

    -- Replay or post-revocation reuse detected -> revoke entire session family atomically
    IF v_row.used_at IS NOT NULL OR v_row.revoked_at IS NOT NULL THEN
        UPDATE public.refresh_tokens rt
           SET revoked_at = COALESCE(rt.revoked_at, now()),
               revocation_reason = COALESCE(rt.revocation_reason, 'replay_detected')
         WHERE rt.family_id = v_row.family_id
           AND rt.revoked_at IS NULL;

        RETURN QUERY SELECT 'REPLAY_DETECTED'::text, v_row.user_id, v_row.family_id, v_row.session_id, NULL::uuid;
        RETURN;
    END IF;

    -- Token expired
    IF v_row.expires_at <= now() THEN
        UPDATE public.refresh_tokens rt
           SET revoked_at = now(),
               revocation_reason = 'expired'
         WHERE rt.id = v_row.id
           AND rt.revoked_at IS NULL;

        RETURN QUERY SELECT 'EXPIRED'::text, v_row.user_id, v_row.family_id, v_row.session_id, NULL::uuid;
        RETURN;
    END IF;

    -- Consume old token atomically and issue child token inside same family
    UPDATE public.refresh_tokens rt
       SET used_at = now()
     WHERE rt.id = v_row.id
       AND rt.used_at IS NULL
       AND rt.revoked_at IS NULL;

    INSERT INTO public.refresh_tokens (
        user_id,
        token_hash,
        family_id,
        session_id,
        parent_token_id,
        expires_at,
        ip_address,
        user_agent
    )
    VALUES (
        v_row.user_id,
        p_new_hash,
        v_row.family_id,
        v_row.session_id,
        v_row.id,
        p_new_expires_at,
        p_ip_address,
        p_user_agent
    )
    RETURNING id INTO v_new_id;

    RETURN QUERY SELECT 'ROTATED'::text, v_row.user_id, v_row.family_id, v_row.session_id, v_new_id;
END;
$$;

-- ============================================================================
-- ATOMIC SESSION / FAMILY REVOCATION RPC (LOGOUT, LOGOUT-ALL)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.revoke_refresh_token_family(
    p_user_id uuid,
    p_token_hash text DEFAULT NULL,
    p_reason varchar DEFAULT 'logout'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_family_id uuid;
    v_revoked_count integer := 0;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN 0;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('rt1:' || p_user_id::text),
        hashtext('rt2:' || p_user_id::text)
    );

    IF p_token_hash IS NOT NULL THEN
        SELECT rt.family_id
          INTO v_family_id
          FROM public.refresh_tokens rt
         WHERE rt.user_id = p_user_id
           AND rt.token_hash = p_token_hash
         LIMIT 1;

        IF v_family_id IS NOT NULL THEN
            UPDATE public.refresh_tokens rt
               SET revoked_at = COALESCE(rt.revoked_at, now()),
                   revocation_reason = COALESCE(rt.revocation_reason, p_reason)
             WHERE rt.user_id = p_user_id
               AND rt.family_id = v_family_id
               AND rt.revoked_at IS NULL;
            GET DIAGNOSTICS v_revoked_count = ROW_COUNT;
        END IF;
    ELSE
        UPDATE public.refresh_tokens rt
           SET revoked_at = COALESCE(rt.revoked_at, now()),
               revocation_reason = COALESCE(rt.revocation_reason, p_reason)
         WHERE rt.user_id = p_user_id
           AND rt.revoked_at IS NULL;
        GET DIAGNOSTICS v_revoked_count = ROW_COUNT;
    END IF;

    RETURN v_revoked_count;
END;
$$;

-- ============================================================================
-- ATOMIC PASSWORD UPDATE + SESSION REVOCATION RPC (PASSWORD CHANGE & RESET)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_password_and_revoke_sessions(
    p_user_id uuid,
    p_password_hash text,
    p_reason varchar DEFAULT 'password_changed',
    p_clear_reset_fields boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_revoked_count integer := 0;
BEGIN
    IF p_user_id IS NULL OR p_password_hash IS NULL OR length(p_password_hash) < 20 THEN
        RAISE EXCEPTION 'Invalid password update arguments' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('rt1:' || p_user_id::text),
        hashtext('rt2:' || p_user_id::text)
    );

    IF p_clear_reset_fields THEN
        UPDATE public.users u
           SET password_hash = p_password_hash,
               password_reset_token = NULL,
               password_reset_expires = NULL,
               updated_at = now()
         WHERE u.id = p_user_id
           AND u.deleted_at IS NULL;
    ELSE
        UPDATE public.users u
           SET password_hash = p_password_hash,
               updated_at = now()
         WHERE u.id = p_user_id
           AND u.deleted_at IS NULL;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active user not found for password update' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.refresh_tokens rt
       SET revoked_at = COALESCE(rt.revoked_at, now()),
           revocation_reason = COALESCE(rt.revocation_reason, p_reason)
     WHERE rt.user_id = p_user_id
       AND rt.revoked_at IS NULL;
    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    RETURN v_revoked_count;
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY & LEAST-PRIVILEGE PERMISSIONS
-- ============================================================================
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.refresh_tokens FROM PUBLIC;
REVOKE ALL ON FUNCTION public.issue_refresh_token(uuid, text, uuid, uuid, timestamptz, varchar, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rotate_refresh_token(text, text, timestamptz, varchar, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_refresh_token_family(uuid, text, varchar) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_password_and_revoke_sessions(uuid, text, varchar, boolean) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.refresh_tokens FROM anon;
        REVOKE ALL ON FUNCTION public.issue_refresh_token(uuid, text, uuid, uuid, timestamptz, varchar, text) FROM anon;
        REVOKE ALL ON FUNCTION public.rotate_refresh_token(text, text, timestamptz, varchar, text) FROM anon;
        REVOKE ALL ON FUNCTION public.revoke_refresh_token_family(uuid, text, varchar) FROM anon;
        REVOKE ALL ON FUNCTION public.update_password_and_revoke_sessions(uuid, text, varchar, boolean) FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.refresh_tokens FROM authenticated;
        REVOKE ALL ON FUNCTION public.issue_refresh_token(uuid, text, uuid, uuid, timestamptz, varchar, text) FROM authenticated;
        REVOKE ALL ON FUNCTION public.rotate_refresh_token(text, text, timestamptz, varchar, text) FROM authenticated;
        REVOKE ALL ON FUNCTION public.revoke_refresh_token_family(uuid, text, varchar) FROM authenticated;
        REVOKE ALL ON FUNCTION public.update_password_and_revoke_sessions(uuid, text, varchar, boolean) FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refresh_tokens TO service_role;
        GRANT EXECUTE ON FUNCTION public.issue_refresh_token(uuid, text, uuid, uuid, timestamptz, varchar, text) TO service_role;
        GRANT EXECUTE ON FUNCTION public.rotate_refresh_token(text, text, timestamptz, varchar, text) TO service_role;
        GRANT EXECUTE ON FUNCTION public.revoke_refresh_token_family(uuid, text, varchar) TO service_role;
        GRANT EXECUTE ON FUNCTION public.update_password_and_revoke_sessions(uuid, text, varchar, boolean) TO service_role;

        DROP POLICY IF EXISTS "Service role full access to refresh_tokens" ON public.refresh_tokens;
        CREATE POLICY "Service role full access to refresh_tokens"
            ON public.refresh_tokens
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;
END
$$;
