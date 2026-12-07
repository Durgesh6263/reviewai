-- ============================================================================
-- ReviewAI - Migration 016: Durable Atomic Razorpay Payment Idempotency
-- ============================================================================
-- Security & Correctness Properties:
-- 1. Persists authoritative Razorpay order & payment lifecycle states outside
--    the bounded 1000-entry admin_settings.limits.payment_history JSON array.
-- 2. Enforces global uniqueness on razorpay_order_id and razorpay_payment_id.
-- 3. Serializes concurrent verification (frontend /verify + webhook delivery)
--    using PostgreSQL transaction advisory locks (pg_advisory_xact_lock) and a
--    short-lived PROCESSING lease so a payment can never activate twice.
-- 4. Prevents late payment.failed events from overwriting SUCCESS or REFUNDED
--    payments/orders.
-- 5. Backfills historical orders, payments, and subscriptions so prior successful
--    payments can never be reprocessed.
-- 6. Enforces strict RLS, FORCE RLS, and least-privilege service_role grants.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.payment_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    razorpay_order_id varchar(128) NOT NULL,
    razorpay_payment_id varchar(128) NULL,
    business_id text NOT NULL,
    user_id text NULL,
    user_email text NULL,
    business_name text NULL,
    plan_id varchar(64) NOT NULL,
    plan_name varchar(128) NOT NULL,
    plan_version_id varchar(128) NOT NULL,
    duration_months integer NOT NULL DEFAULT 1,
    duration_key varchar(64) NULL,
    is_lifetime boolean NOT NULL DEFAULT false,
    amount_inr numeric(12, 2) NOT NULL,
    amount_cents integer NOT NULL,
    currency varchar(10) NOT NULL DEFAULT 'INR',
    status varchar(20) NOT NULL DEFAULT 'PENDING',
    verification_source varchar(32) NULL,
    failure_reason text NULL,
    last_event_type varchar(64) NULL,
    locked_until timestamptz NULL,
    processed_at timestamptz NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payment_transactions_order_id_unique UNIQUE (razorpay_order_id),
    CONSTRAINT payment_transactions_payment_id_unique UNIQUE (razorpay_payment_id),
    CONSTRAINT payment_transactions_status_chk CHECK (
        status IN ('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REFUNDED')
    )
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_business_created
    ON public.payment_transactions (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_pending_lookup
    ON public.payment_transactions (business_id, plan_id, duration_months, created_at DESC)
    WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_payment_transactions_status
    ON public.payment_transactions (status);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
    event_hash char(64) PRIMARY KEY,
    event_type varchar(64) NOT NULL,
    razorpay_order_id varchar(128) NULL,
    razorpay_payment_id varchar(128) NULL,
    outcome varchar(64) NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payment_webhook_events_hash_chk CHECK (event_hash ~ '^[a-f0-9]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_order_id
    ON public.payment_webhook_events (razorpay_order_id)
    WHERE razorpay_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_payment_id
    ON public.payment_webhook_events (razorpay_payment_id)
    WHERE razorpay_payment_id IS NOT NULL;

-- ============================================================================
-- STRICT RLS & LEAST-PRIVILEGE TABLE GRANTS
-- ============================================================================
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payment_transactions FROM PUBLIC;
REVOKE ALL ON TABLE public.payment_webhook_events FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.payment_transactions FROM anon;
        REVOKE ALL ON TABLE public.payment_webhook_events FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.payment_transactions FROM authenticated;
        REVOKE ALL ON TABLE public.payment_webhook_events FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        REVOKE ALL ON TABLE public.payment_transactions FROM service_role;
        REVOKE ALL ON TABLE public.payment_webhook_events FROM service_role;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_transactions TO service_role;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_webhook_events TO service_role;
    END IF;
END
$$;

-- ============================================================================
-- RPC 1: UPSERT PENDING RAZORPAY ORDER (IDEMPOTENT)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.upsert_razorpay_pending_order(
    p_order_id text,
    p_business_id text,
    p_user_id text,
    p_user_email text,
    p_business_name text,
    p_plan_id text,
    p_plan_name text,
    p_plan_version_id text,
    p_duration_months integer,
    p_duration_key text,
    p_is_lifetime boolean,
    p_amount_inr numeric,
    p_amount_cents integer,
    p_currency text DEFAULT 'INR'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id uuid;
    v_existing_status text;
BEGIN
    IF p_order_id IS NULL OR length(trim(p_order_id)) = 0 OR p_business_id IS NULL THEN
        RAISE EXCEPTION 'Invalid pending order arguments' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtext('rzp_ord1:' || p_order_id),
        hashtext('rzp_ord2:' || p_order_id)
    );

    SELECT id, status INTO v_id, v_existing_status
    FROM public.payment_transactions
    WHERE razorpay_order_id = p_order_id;

    IF v_id IS NOT NULL AND v_existing_status IN ('SUCCESS', 'PROCESSING', 'REFUNDED') THEN
        RETURN v_id;
    END IF;

    INSERT INTO public.payment_transactions (
        razorpay_order_id,
        business_id,
        user_id,
        user_email,
        business_name,
        plan_id,
        plan_name,
        plan_version_id,
        duration_months,
        duration_key,
        is_lifetime,
        amount_inr,
        amount_cents,
        currency,
        status
    )
    VALUES (
        p_order_id,
        p_business_id,
        p_user_id,
        p_user_email,
        p_business_name,
        COALESCE(p_plan_id, 'base'),
        COALESCE(p_plan_name, 'Plan'),
        COALESCE(p_plan_version_id, 'v1'),
        COALESCE(p_duration_months, 1),
        p_duration_key,
        COALESCE(p_is_lifetime, false),
        COALESCE(p_amount_inr, 0),
        COALESCE(p_amount_cents, 0),
        COALESCE(NULLIF(trim(p_currency), ''), 'INR'),
        'PENDING'
    )
    ON CONFLICT (razorpay_order_id) DO UPDATE
    SET
        business_id = EXCLUDED.business_id,
        user_id = EXCLUDED.user_id,
        user_email = EXCLUDED.user_email,
        business_name = EXCLUDED.business_name,
        plan_id = EXCLUDED.plan_id,
        plan_name = EXCLUDED.plan_name,
        plan_version_id = EXCLUDED.plan_version_id,
        duration_months = EXCLUDED.duration_months,
        duration_key = EXCLUDED.duration_key,
        is_lifetime = EXCLUDED.is_lifetime,
        amount_inr = EXCLUDED.amount_inr,
        amount_cents = EXCLUDED.amount_cents,
        currency = EXCLUDED.currency,
        updated_at = now()
    WHERE public.payment_transactions.status IN ('PENDING', 'FAILED')
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

-- ============================================================================
-- RPC 2: ACQUIRE ATOMIC PAYMENT PROCESSING LOCK
-- ============================================================================
CREATE OR REPLACE FUNCTION public.acquire_razorpay_payment_lock(
    p_order_id text,
    p_payment_id text,
    p_business_id text,
    p_user_id text,
    p_plan_id text,
    p_plan_name text,
    p_plan_version_id text,
    p_duration_months integer,
    p_duration_key text,
    p_is_lifetime boolean,
    p_amount_inr numeric,
    p_amount_cents integer,
    p_currency text DEFAULT 'INR',
    p_verification_source text DEFAULT 'frontend_verified',
    p_lock_seconds integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing public.payment_transactions%ROWTYPE;
    v_lock_until timestamptz;
BEGIN
    IF p_order_id IS NULL OR length(trim(p_order_id)) = 0
       OR p_payment_id IS NULL OR length(trim(p_payment_id)) = 0 THEN
        RAISE EXCEPTION 'order_id and payment_id are required to acquire payment lock' USING ERRCODE = '22023';
    END IF;

    -- Consistent lock ordering: order first, then payment
    PERFORM pg_advisory_xact_lock(
        hashtext('rzp_ord1:' || p_order_id),
        hashtext('rzp_ord2:' || p_order_id)
    );
    PERFORM pg_advisory_xact_lock(
        hashtext('rzp_pay1:' || p_payment_id),
        hashtext('rzp_pay2:' || p_payment_id)
    );

    -- Check completed or in-progress transaction by payment_id OR order_id
    SELECT * INTO v_existing
    FROM public.payment_transactions
    WHERE razorpay_payment_id = p_payment_id
       OR razorpay_order_id = p_order_id
    ORDER BY
        CASE status
            WHEN 'SUCCESS' THEN 1
            WHEN 'REFUNDED' THEN 2
            WHEN 'PROCESSING' THEN 3
            ELSE 4
        END
    LIMIT 1;

    IF FOUND THEN
        IF v_existing.status IN ('SUCCESS', 'REFUNDED') THEN
            RETURN jsonb_build_object(
                'outcome', 'already_processed',
                'status', v_existing.status,
                'order_id', v_existing.razorpay_order_id,
                'payment_id', COALESCE(v_existing.razorpay_payment_id, p_payment_id)
            );
        END IF;

        IF v_existing.status = 'PROCESSING'
           AND v_existing.locked_until IS NOT NULL
           AND v_existing.locked_until > now() THEN
            RETURN jsonb_build_object(
                'outcome', 'in_progress',
                'status', 'PROCESSING',
                'order_id', v_existing.razorpay_order_id,
                'payment_id', COALESCE(v_existing.razorpay_payment_id, p_payment_id)
            );
        END IF;

        v_lock_until := now() + make_interval(secs => GREATEST(COALESCE(p_lock_seconds, 60), 10));

        UPDATE public.payment_transactions
        SET
            razorpay_payment_id = p_payment_id,
            status = 'PROCESSING',
            verification_source = COALESCE(p_verification_source, verification_source),
            locked_until = v_lock_until,
            updated_at = now()
        WHERE id = v_existing.id
          AND status NOT IN ('SUCCESS', 'REFUNDED');

        RETURN jsonb_build_object(
            'outcome', 'acquired',
            'status', 'PROCESSING',
            'order_id', p_order_id,
            'payment_id', p_payment_id
        );
    END IF;

    v_lock_until := now() + make_interval(secs => GREATEST(COALESCE(p_lock_seconds, 60), 10));

    INSERT INTO public.payment_transactions (
        razorpay_order_id,
        razorpay_payment_id,
        business_id,
        user_id,
        plan_id,
        plan_name,
        plan_version_id,
        duration_months,
        duration_key,
        is_lifetime,
        amount_inr,
        amount_cents,
        currency,
        status,
        verification_source,
        locked_until
    )
    VALUES (
        p_order_id,
        p_payment_id,
        COALESCE(p_business_id, 'unknown_business'),
        p_user_id,
        COALESCE(p_plan_id, 'base'),
        COALESCE(p_plan_name, 'Plan'),
        COALESCE(p_plan_version_id, 'v1'),
        COALESCE(p_duration_months, 1),
        p_duration_key,
        COALESCE(p_is_lifetime, false),
        COALESCE(p_amount_inr, 0),
        COALESCE(p_amount_cents, 0),
        COALESCE(NULLIF(trim(p_currency), ''), 'INR'),
        'PROCESSING',
        p_verification_source,
        v_lock_until
    );

    RETURN jsonb_build_object(
        'outcome', 'acquired',
        'status', 'PROCESSING',
        'order_id', p_order_id,
        'payment_id', p_payment_id
    );
END;
$$;

-- ============================================================================
-- RPC 3: COMPLETE PAYMENT TRANSACTION ATOMICALLY
-- ============================================================================
CREATE OR REPLACE FUNCTION public.complete_razorpay_payment(
    p_order_id text,
    p_payment_id text,
    p_verification_source text DEFAULT 'frontend_verified',
    p_event_type text DEFAULT NULL,
    p_event_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_order_id IS NOT NULL AND length(trim(p_order_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_ord1:' || p_order_id),
            hashtext('rzp_ord2:' || p_order_id)
        );
    END IF;
    IF p_payment_id IS NOT NULL AND length(trim(p_payment_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_pay1:' || p_payment_id),
            hashtext('rzp_pay2:' || p_payment_id)
        );
    END IF;

    UPDATE public.payment_transactions
    SET
        razorpay_payment_id = COALESCE(razorpay_payment_id, p_payment_id),
        status = 'SUCCESS',
        verification_source = COALESCE(verification_source, p_verification_source),
        failure_reason = NULL,
        last_event_type = COALESCE(p_event_type, last_event_type),
        locked_until = NULL,
        processed_at = COALESCE(processed_at, now()),
        updated_at = now()
    WHERE (razorpay_order_id = p_order_id OR razorpay_payment_id = p_payment_id)
      AND status <> 'REFUNDED';

    IF p_event_hash IS NOT NULL AND p_event_hash ~ '^[a-f0-9]{64}$' THEN
        INSERT INTO public.payment_webhook_events (
            event_hash,
            event_type,
            razorpay_order_id,
            razorpay_payment_id,
            outcome
        )
        VALUES (
            p_event_hash,
            COALESCE(p_event_type, 'payment.verified'),
            p_order_id,
            p_payment_id,
            'activated'
        )
        ON CONFLICT (event_hash) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'outcome', 'completed',
        'order_id', p_order_id,
        'payment_id', p_payment_id
    );
END;
$$;

-- ============================================================================
-- RPC 4: RELEASE PROCESSING LOCK ON TRANSIENT ACTIVATION ERROR
-- ============================================================================
CREATE OR REPLACE FUNCTION public.release_razorpay_payment_lock(
    p_order_id text,
    p_payment_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_order_id IS NOT NULL AND length(trim(p_order_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_ord1:' || p_order_id),
            hashtext('rzp_ord2:' || p_order_id)
        );
    END IF;
    IF p_payment_id IS NOT NULL AND length(trim(p_payment_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_pay1:' || p_payment_id),
            hashtext('rzp_pay2:' || p_payment_id)
        );
    END IF;

    UPDATE public.payment_transactions
    SET
        status = 'PENDING',
        locked_until = NULL,
        updated_at = now()
    WHERE (razorpay_order_id = p_order_id OR razorpay_payment_id = p_payment_id)
      AND status = 'PROCESSING';
END;
$$;

-- ============================================================================
-- RPC 5: RECORD PAYMENT FAILURE WITHOUT OVERWRITING SUCCESS/PROCESSING/REFUNDED
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_razorpay_payment_failure(
    p_order_id text,
    p_payment_id text,
    p_business_id text DEFAULT 'unknown_business',
    p_user_id text DEFAULT 'unknown_user',
    p_reason text DEFAULT 'PAYMENT_FAILED',
    p_event_type text DEFAULT 'payment.failed',
    p_event_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing public.payment_transactions%ROWTYPE;
BEGIN
    IF p_order_id IS NOT NULL AND length(trim(p_order_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_ord1:' || p_order_id),
            hashtext('rzp_ord2:' || p_order_id)
        );
    END IF;
    IF p_payment_id IS NOT NULL AND length(trim(p_payment_id)) > 0 THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('rzp_pay1:' || p_payment_id),
            hashtext('rzp_pay2:' || p_payment_id)
        );
    END IF;

    SELECT * INTO v_existing
    FROM public.payment_transactions
    WHERE ((p_order_id IS NOT NULL AND length(trim(p_order_id)) > 0 AND razorpay_order_id = p_order_id)
        OR (p_payment_id IS NOT NULL AND length(trim(p_payment_id)) > 0 AND razorpay_payment_id = p_payment_id))
    ORDER BY
        CASE status
            WHEN 'SUCCESS' THEN 1
            WHEN 'REFUNDED' THEN 2
            WHEN 'PROCESSING' THEN 3
            ELSE 4
        END
    LIMIT 1;

    IF FOUND THEN
        IF v_existing.status IN ('SUCCESS', 'REFUNDED')
           OR (v_existing.status = 'PROCESSING' AND v_existing.locked_until IS NOT NULL AND v_existing.locked_until > now()) THEN
            IF p_event_hash IS NOT NULL AND p_event_hash ~ '^[a-f0-9]{64}$' THEN
                INSERT INTO public.payment_webhook_events (
                    event_hash, event_type, razorpay_order_id, razorpay_payment_id, outcome
                )
                VALUES (
                    p_event_hash, COALESCE(p_event_type, 'payment.failed'), p_order_id, p_payment_id, 'ignored_already_succeeded'
                )
                ON CONFLICT (event_hash) DO NOTHING;
            END IF;

            RETURN jsonb_build_object(
                'outcome', 'ignored_already_succeeded',
                'status', v_existing.status,
                'order_id', v_existing.razorpay_order_id,
                'payment_id', v_existing.razorpay_payment_id
            );
        END IF;

        UPDATE public.payment_transactions
        SET
            status = 'FAILED',
            razorpay_payment_id = COALESCE(razorpay_payment_id, NULLIF(trim(p_payment_id), '')),
            failure_reason = p_reason,
            last_event_type = COALESCE(p_event_type, last_event_type),
            locked_until = NULL,
            updated_at = now()
        WHERE id = v_existing.id
          AND status IN ('PENDING', 'FAILED', 'PROCESSING');

        IF p_event_hash IS NOT NULL AND p_event_hash ~ '^[a-f0-9]{64}$' THEN
            INSERT INTO public.payment_webhook_events (
                event_hash, event_type, razorpay_order_id, razorpay_payment_id, outcome
            )
            VALUES (
                p_event_hash, COALESCE(p_event_type, 'payment.failed'), p_order_id, p_payment_id, 'payment_failed_recorded'
            )
            ON CONFLICT (event_hash) DO NOTHING;
        END IF;

        RETURN jsonb_build_object(
            'outcome', 'payment_failed_recorded',
            'status', 'FAILED',
            'order_id', v_existing.razorpay_order_id,
            'payment_id', COALESCE(v_existing.razorpay_payment_id, p_payment_id)
        );
    END IF;

    IF p_order_id IS NOT NULL AND length(trim(p_order_id)) > 0 THEN
        INSERT INTO public.payment_transactions (
            razorpay_order_id,
            razorpay_payment_id,
            business_id,
            user_id,
            plan_id,
            plan_name,
            plan_version_id,
            duration_months,
            amount_inr,
            amount_cents,
            currency,
            status,
            verification_source,
            failure_reason,
            last_event_type
        )
        VALUES (
            p_order_id,
            NULLIF(trim(p_payment_id), ''),
            COALESCE(NULLIF(trim(p_business_id), ''), 'unknown_business'),
            NULLIF(trim(p_user_id), ''),
            'unknown',
            'Unknown Plan',
            'v1',
            0,
            0,
            0,
            'INR',
            'FAILED',
            'failed',
            p_reason,
            COALESCE(p_event_type, 'payment.failed')
        )
        ON CONFLICT (razorpay_order_id) DO NOTHING;
    END IF;

    IF p_event_hash IS NOT NULL AND p_event_hash ~ '^[a-f0-9]{64}$' THEN
        INSERT INTO public.payment_webhook_events (
            event_hash, event_type, razorpay_order_id, razorpay_payment_id, outcome
        )
        VALUES (
            p_event_hash, COALESCE(p_event_type, 'payment.failed'), p_order_id, p_payment_id, 'payment_failed_recorded'
        )
        ON CONFLICT (event_hash) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'outcome', 'payment_failed_recorded',
        'status', 'FAILED',
        'order_id', p_order_id,
        'payment_id', p_payment_id
    );
END;
$$;

-- ============================================================================
-- LEAST-PRIVILEGE EXECUTE GRANTS ON RPC FUNCTIONS
-- ============================================================================
REVOKE ALL ON FUNCTION public.upsert_razorpay_pending_order(text, text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.acquire_razorpay_payment_lock(text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_razorpay_payment(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_razorpay_payment_lock(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_razorpay_payment_failure(text, text, text, text, text, text, text) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.upsert_razorpay_pending_order(text, text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text) FROM anon;
        REVOKE ALL ON FUNCTION public.acquire_razorpay_payment_lock(text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text, text, integer) FROM anon;
        REVOKE ALL ON FUNCTION public.complete_razorpay_payment(text, text, text, text, text) FROM anon;
        REVOKE ALL ON FUNCTION public.release_razorpay_payment_lock(text, text) FROM anon;
        REVOKE ALL ON FUNCTION public.record_razorpay_payment_failure(text, text, text, text, text, text, text) FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.upsert_razorpay_pending_order(text, text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text) FROM authenticated;
        REVOKE ALL ON FUNCTION public.acquire_razorpay_payment_lock(text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text, text, integer) FROM authenticated;
        REVOKE ALL ON FUNCTION public.complete_razorpay_payment(text, text, text, text, text) FROM authenticated;
        REVOKE ALL ON FUNCTION public.release_razorpay_payment_lock(text, text) FROM authenticated;
        REVOKE ALL ON FUNCTION public.record_razorpay_payment_failure(text, text, text, text, text, text, text) FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.upsert_razorpay_pending_order(text, text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text) TO service_role;
        GRANT EXECUTE ON FUNCTION public.acquire_razorpay_payment_lock(text, text, text, text, text, text, text, integer, text, boolean, numeric, integer, text, text, integer) TO service_role;
        GRANT EXECUTE ON FUNCTION public.complete_razorpay_payment(text, text, text, text, text) TO service_role;
        GRANT EXECUTE ON FUNCTION public.release_razorpay_payment_lock(text, text) TO service_role;
        GRANT EXECUTE ON FUNCTION public.record_razorpay_payment_failure(text, text, text, text, text, text, text) TO service_role;
    END IF;
END
$$;

-- ============================================================================
-- IDEMPOTENT BACKFILL OF HISTORICAL ORDERS, PAYMENTS & SUBSCRIPTIONS
-- ============================================================================
DO $$
DECLARE
    v_rec record;
    v_hist_item jsonb;
    v_sub record;
BEGIN
    -- 1. Backfill from admin_settings.limits->'payment_history' (prioritize SUCCESS/REFUNDED first)
    IF to_regclass('public.admin_settings') IS NOT NULL THEN
        FOR v_rec IN
            SELECT
                NULLIF(trim(elem->>'razorpay_order_id'), '') AS order_id,
                NULLIF(trim(elem->>'razorpay_payment_id'), '') AS payment_id,
                COALESCE(NULLIF(trim(elem->>'business_id'), ''), 'unknown_business') AS business_id,
                NULLIF(trim(elem->>'user_id'), '') AS user_id,
                NULLIF(trim(elem->>'user_email'), '') AS user_email,
                NULLIF(trim(elem->>'business_name'), '') AS business_name,
                COALESCE(NULLIF(trim(elem->>'plan_id'), ''), 'base') AS plan_id,
                COALESCE(NULLIF(trim(elem->>'plan_name'), ''), 'Plan') AS plan_name,
                COALESCE(NULLIF(trim(elem->>'plan_version_id'), ''), 'v1') AS plan_version_id,
                CASE WHEN (elem->>'duration_months') ~ '^-?\d+$' THEN (elem->>'duration_months')::integer ELSE 1 END AS duration_months,
                NULLIF(trim(elem->>'duration_key'), '') AS duration_key,
                COALESCE((elem->>'is_lifetime') = 'true', false) AS is_lifetime,
                CASE WHEN (elem->>'amount_inr') ~ '^-?\d+(\.\d+)?$' THEN (elem->>'amount_inr')::numeric(12,2) ELSE 0 END AS amount_inr,
                CASE WHEN (elem->>'amount_cents') ~ '^-?\d+$' THEN (elem->>'amount_cents')::integer ELSE 0 END AS amount_cents,
                COALESCE(NULLIF(upper(trim(elem->>'currency')), ''), 'INR') AS currency,
                CASE
                    WHEN upper(COALESCE(elem->>'status', '')) IN ('PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'REFUNDED')
                        THEN upper(elem->>'status')
                    WHEN upper(COALESCE(elem->>'status', '')) = 'CREATED'
                        THEN 'PENDING'
                    ELSE 'PENDING'
                END AS normalized_status,
                NULLIF(trim(elem->>'verification_source'), '') AS verification_source,
                CASE
                    WHEN (elem->>'created_at') ~ '^\d{4}-\d{2}-\d{2}' THEN (elem->>'created_at')::timestamptz
                    ELSE now()
                END AS created_ts
            FROM public.admin_settings s,
                 LATERAL jsonb_array_elements(
                     CASE WHEN jsonb_typeof(s.limits->'payment_history') = 'array'
                          THEN s.limits->'payment_history'
                          ELSE '[]'::jsonb
                     END
                 ) AS elem
            WHERE NULLIF(trim(elem->>'razorpay_order_id'), '') IS NOT NULL
            ORDER BY
                CASE upper(COALESCE(elem->>'status', ''))
                    WHEN 'SUCCESS' THEN 1
                    WHEN 'REFUNDED' THEN 2
                    WHEN 'FAILED' THEN 3
                    ELSE 4
                END,
                created_ts DESC
        LOOP
            INSERT INTO public.payment_transactions (
                razorpay_order_id,
                razorpay_payment_id,
                business_id,
                user_id,
                user_email,
                business_name,
                plan_id,
                plan_name,
                plan_version_id,
                duration_months,
                duration_key,
                is_lifetime,
                amount_inr,
                amount_cents,
                currency,
                status,
                verification_source,
                processed_at,
                created_at,
                updated_at
            )
            VALUES (
                v_rec.order_id,
                v_rec.payment_id,
                v_rec.business_id,
                v_rec.user_id,
                v_rec.user_email,
                v_rec.business_name,
                v_rec.plan_id,
                v_rec.plan_name,
                v_rec.plan_version_id,
                v_rec.duration_months,
                v_rec.duration_key,
                v_rec.is_lifetime,
                v_rec.amount_inr,
                v_rec.amount_cents,
                v_rec.currency,
                v_rec.normalized_status,
                v_rec.verification_source,
                CASE WHEN v_rec.normalized_status = 'SUCCESS' THEN v_rec.created_ts ELSE NULL END,
                v_rec.created_ts,
                now()
            )
            ON CONFLICT DO NOTHING;
        END LOOP;
    END IF;

    -- 2. Backfill paid Razorpay references from subscriptions.metadata (covers records evicted past 1000-entry cap)
    IF to_regclass('public.subscriptions') IS NOT NULL THEN
        FOR v_sub IN
            SELECT
                s.business_id::text AS business_id,
                s.owner_id::text AS user_id,
                s.plan_id,
                s.price_cents,
                s.currency,
                s.metadata,
                s.created_at,
                NULLIF(trim(s.metadata->>'razorpay_order_id'), '') AS order_id,
                NULLIF(trim(s.metadata->>'razorpay_payment_id'), '') AS payment_id
            FROM public.subscriptions s
            WHERE s.metadata IS NOT NULL
        LOOP
            IF v_sub.payment_id IS NOT NULL OR v_sub.order_id IS NOT NULL THEN
                INSERT INTO public.payment_transactions (
                    razorpay_order_id,
                    razorpay_payment_id,
                    business_id,
                    user_id,
                    plan_id,
                    plan_name,
                    plan_version_id,
                    duration_months,
                    duration_key,
                    is_lifetime,
                    amount_inr,
                    amount_cents,
                    currency,
                    status,
                    verification_source,
                    processed_at,
                    created_at,
                    updated_at
                )
                VALUES (
                    COALESCE(v_sub.order_id, 'legacy_sub_' || v_sub.payment_id),
                    v_sub.payment_id,
                    v_sub.business_id,
                    v_sub.user_id,
                    COALESCE(v_sub.plan_id, 'base'),
                    COALESCE(NULLIF(trim(v_sub.metadata->>'plan_name'), ''), COALESCE(v_sub.plan_id, 'Plan')),
                    COALESCE(NULLIF(trim(v_sub.metadata->>'plan_version_id'), ''), COALESCE(v_sub.plan_id, 'base') || '_v1'),
                    CASE WHEN (v_sub.metadata->>'duration_months') ~ '^-?\d+$' THEN (v_sub.metadata->>'duration_months')::integer ELSE 1 END,
                    NULLIF(trim(v_sub.metadata->>'duration'), ''),
                    COALESCE((v_sub.metadata->>'is_lifetime') = 'true', false),
                    COALESCE(v_sub.price_cents, 0)::numeric / 100.0,
                    COALESCE(v_sub.price_cents, 0),
                    COALESCE(NULLIF(upper(trim(v_sub.currency)), ''), 'INR'),
                    'SUCCESS',
                    COALESCE(NULLIF(trim(v_sub.metadata->>'assigned_by'), ''), 'legacy_subscription'),
                    COALESCE(v_sub.created_at, now()),
                    COALESCE(v_sub.created_at, now()),
                    now()
                )
                ON CONFLICT DO NOTHING;
            END IF;

            IF jsonb_typeof(v_sub.metadata->'history') = 'array' THEN
                FOR v_hist_item IN SELECT jsonb_array_elements(v_sub.metadata->'history')
                LOOP
                    IF NULLIF(trim(v_hist_item->>'razorpay_payment_id'), '') IS NOT NULL
                       OR NULLIF(trim(v_hist_item->>'razorpay_order_id'), '') IS NOT NULL THEN
                        INSERT INTO public.payment_transactions (
                            razorpay_order_id,
                            razorpay_payment_id,
                            business_id,
                            user_id,
                            plan_id,
                            plan_name,
                            plan_version_id,
                            duration_months,
                            amount_inr,
                            amount_cents,
                            currency,
                            status,
                            verification_source,
                            processed_at,
                            created_at,
                            updated_at
                        )
                        VALUES (
                            COALESCE(NULLIF(trim(v_hist_item->>'razorpay_order_id'), ''), 'legacy_hist_' || trim(v_hist_item->>'razorpay_payment_id')),
                            NULLIF(trim(v_hist_item->>'razorpay_payment_id'), ''),
                            v_sub.business_id,
                            v_sub.user_id,
                            COALESCE(NULLIF(trim(v_hist_item->>'plan_id'), ''), 'base'),
                            COALESCE(NULLIF(trim(v_hist_item->>'plan_name'), ''), 'Plan'),
                            COALESCE(NULLIF(trim(v_hist_item->>'plan_version_id'), ''), 'v1'),
                            CASE WHEN (v_hist_item->>'duration_months') ~ '^-?\d+$' THEN (v_hist_item->>'duration_months')::integer ELSE 1 END,
                            CASE WHEN (v_hist_item->>'price_inr') ~ '^-?\d+(\.\d+)?$' THEN (v_hist_item->>'price_inr')::numeric(12,2) ELSE 0 END,
                            CASE WHEN (v_hist_item->>'price_cents') ~ '^-?\d+$' THEN (v_hist_item->>'price_cents')::integer ELSE 0 END,
                            'INR',
                            'SUCCESS',
                            'legacy_subscription_history',
                            now(),
                            COALESCE(v_sub.created_at, now()),
                            now()
                        )
                        ON CONFLICT DO NOTHING;
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
    END IF;

    -- 3. Backfill paid Razorpay invoices (stripe_invoice_id LIKE 'pay_%') missing from above sources
    IF to_regclass('public.invoices') IS NOT NULL THEN
        FOR v_rec IN
            SELECT
                i.business_id::text AS business_id,
                i.stripe_invoice_id AS payment_id,
                COALESCE(i.amount_cents, 0) AS amount_cents,
                COALESCE(NULLIF(upper(trim(i.currency)), ''), 'INR') AS currency,
                COALESCE(i.paid_at, i.created_at, now()) AS paid_ts
            FROM public.invoices i
            WHERE i.status = 'paid'
              AND i.stripe_invoice_id IS NOT NULL
              AND i.stripe_invoice_id LIKE 'pay_%'
        LOOP
            INSERT INTO public.payment_transactions (
                razorpay_order_id,
                razorpay_payment_id,
                business_id,
                plan_id,
                plan_name,
                plan_version_id,
                duration_months,
                amount_inr,
                amount_cents,
                currency,
                status,
                verification_source,
                processed_at,
                created_at,
                updated_at
            )
            VALUES (
                'legacy_inv_' || v_rec.payment_id,
                v_rec.payment_id,
                v_rec.business_id,
                'legacy',
                'Legacy Plan',
                'v1',
                1,
                v_rec.amount_cents::numeric / 100.0,
                v_rec.amount_cents,
                v_rec.currency,
                'SUCCESS',
                'legacy_invoice',
                v_rec.paid_ts,
                v_rec.paid_ts,
                now()
            )
            ON CONFLICT DO NOTHING;
        END LOOP;
    END IF;
END
$$;

COMMIT;
