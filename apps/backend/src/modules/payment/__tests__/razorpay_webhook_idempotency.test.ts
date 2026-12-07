import crypto from 'crypto';
import { RazorpayService } from '../razorpay-service';
import { SubscriptionController } from '../../subscription/controller';
import { entitlementService, EntitlementService } from '../../subscription/entitlement';
import { planConfigService } from '../../admin/plan-config-service';
import { validateEnvironment } from '../../../config/env';

describe('Razorpay Webhook Security, Raw Body & Atomic DB Idempotency', () => {
  const TEST_WEBHOOK_SECRET = 'whsec_isolated_unit_test_secret_9911';
  const TEST_KEY_SECRET = 'rzp_isolated_unit_key_secret_9911';
  const TEST_KEY_ID = 'rzp_live_isolated_unit_test';

  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.SUPABASE_ANON_KEY = 'dummy-anon-placeholder';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-placeholder';
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.JWT_REFRESH_SECRET = 'b'.repeat(32);
    process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  function createStatefulPaymentSupabase() {
    const transactions = new Map<string, any>();
    const webhookEvents = new Set<string>();
    const paymentHistory: any[] = [];
    const invoices: any[] = [];

    return {
      transactions,
      webhookEvents,
      paymentHistory,
      invoices,
      rpc: jest.fn(async (fn: string, args: any) => {
        if (fn === 'upsert_razorpay_pending_order') {
          const existing = transactions.get(args.p_order_id);
          if (!existing || existing.status === 'PENDING' || existing.status === 'FAILED') {
            transactions.set(args.p_order_id, {
              id: existing?.id || `tx_${args.p_order_id}`,
              razorpay_order_id: args.p_order_id,
              razorpay_payment_id: existing?.razorpay_payment_id || null,
              business_id: args.p_business_id,
              user_id: args.p_user_id,
              plan_id: args.p_plan_id,
              plan_name: args.p_plan_name,
              plan_version_id: args.p_plan_version_id,
              duration_months: args.p_duration_months,
              duration_key: args.p_duration_key,
              is_lifetime: args.p_is_lifetime,
              amount_inr: args.p_amount_inr,
              amount_cents: args.p_amount_cents,
              currency: args.p_currency || 'INR',
              status: 'PENDING',
              created_at: existing?.created_at || new Date().toISOString(),
            });
          }
          return { data: `tx_${args.p_order_id}`, error: null };
        }

        if (fn === 'acquire_razorpay_payment_lock') {
          const existing = Array.from(transactions.values()).find(
            (t) => t.razorpay_payment_id === args.p_payment_id || t.razorpay_order_id === args.p_order_id
          );
          if (existing?.status === 'SUCCESS' || existing?.status === 'REFUNDED') {
            return {
              data: {
                outcome: 'already_processed',
                status: existing.status,
                order_id: existing.razorpay_order_id,
                payment_id: existing.razorpay_payment_id,
              },
              error: null,
            };
          }
          if (existing?.status === 'PROCESSING') {
            return {
              data: {
                outcome: 'in_progress',
                status: 'PROCESSING',
                order_id: existing.razorpay_order_id,
                payment_id: existing.razorpay_payment_id,
              },
              error: null,
            };
          }
          transactions.set(args.p_order_id, {
            ...(existing || {}),
            id: existing?.id || `tx_${args.p_order_id}`,
            razorpay_order_id: args.p_order_id,
            razorpay_payment_id: args.p_payment_id,
            business_id: args.p_business_id,
            status: 'PROCESSING',
            verification_source: args.p_verification_source,
          });
          return {
            data: { outcome: 'acquired', status: 'PROCESSING', order_id: args.p_order_id, payment_id: args.p_payment_id },
            error: null,
          };
        }

        if (fn === 'complete_razorpay_payment') {
          const existing = transactions.get(args.p_order_id);
          if (existing) {
            existing.status = 'SUCCESS';
            existing.razorpay_payment_id = existing.razorpay_payment_id || args.p_payment_id;
            existing.verification_source = existing.verification_source || args.p_verification_source;
          }
          if (args.p_event_hash) webhookEvents.add(args.p_event_hash);
          return { data: { outcome: 'completed' }, error: null };
        }

        if (fn === 'release_razorpay_payment_lock') {
          const existing = transactions.get(args.p_order_id);
          if (existing?.status === 'PROCESSING') existing.status = 'PENDING';
          return { data: null, error: null };
        }

        if (fn === 'record_razorpay_payment_failure') {
          const existing = Array.from(transactions.values()).find(
            (t) =>
              (args.p_order_id && t.razorpay_order_id === args.p_order_id) ||
              (args.p_payment_id && t.razorpay_payment_id === args.p_payment_id)
          );
          if (existing && (existing.status === 'SUCCESS' || existing.status === 'REFUNDED' || existing.status === 'PROCESSING')) {
            return {
              data: { outcome: 'ignored_already_succeeded', status: existing.status },
              error: null,
            };
          }
          if (existing) {
            existing.status = 'FAILED';
            existing.failure_reason = args.p_reason;
          }
          return { data: { outcome: 'payment_failed_recorded', status: 'FAILED' }, error: null };
        }

        return { data: null, error: null };
      }),
      from: (table: string) => {
        const state: any = { table, eqField: null, eqVal: null };
        const builder: any = {
          select: jest.fn().mockReturnThis(),
          update: jest.fn((patch: any) => {
            if (table === 'admin_settings' && patch?.limits?.payment_history) {
              paymentHistory.length = 0;
              paymentHistory.push(...patch.limits.payment_history);
            }
            return builder;
          }),
          insert: jest.fn((row: any) => {
            if (table === 'invoices') invoices.push(row);
            return Promise.resolve({ data: row, error: null });
          }),
          limit: jest.fn().mockReturnThis(),
          eq: jest.fn((field: string, val: any) => {
            state.eqField = field;
            state.eqVal = val;
            return builder;
          }),
          maybeSingle: jest.fn(async () => {
            if (table === 'payment_transactions') {
              const row = Array.from(transactions.values()).find((t) => t[state.eqField] === state.eqVal) || null;
              return { data: row, error: null };
            }
            if (table === 'admin_settings') {
              return { data: { id: 'settings_1', limits: { payment_history: paymentHistory } }, error: null };
            }
            if (table === 'subscriptions') {
              return { data: { id: 'sub_1' }, error: null };
            }
            if (table === 'invoices') {
              const row = invoices.find((inv) => inv[state.eqField] === state.eqVal) || null;
              return { data: row, error: null };
            }
            return { data: null, error: null };
          }),
        };
        return builder;
      },
    };
  }

  it('fails closed in production env validation when Razorpay secrets are missing or insecure defaults', () => {
    process.env.NODE_ENV = 'production';
    process.env.GEMINI_API_KEY = 'dummy-gemini-placeholder';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_whsec_reviewai_dev_123';

    expect(() => validateEnvironment()).toThrow('Production environment validation failed. Refusing to start.');

    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    expect(() => validateEnvironment()).toThrow('Production environment validation failed. Refusing to start.');
  });

  it('fails closed in RazorpayService.handleWebhook when webhook secret is missing', async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const db = createStatefulPaymentSupabase();
    const service = new RazorpayService(db as any);

    await expect(service.handleWebhook('{"event":"payment.captured"}', 'abc')).rejects.toThrow(
      'Razorpay webhook secret is not configured'
    );
  });

  it('controller rejects webhook when original rawBody is missing instead of re-serializing req.body', async () => {
    const controller = new SubscriptionController({} as any);
    const next = jest.fn();
    const req: any = {
      headers: { 'x-razorpay-signature': 'deadbeef' },
      body: { event: 'payment.captured' },
    };

    await controller.handleRazorpayWebhook(req, { status: jest.fn().mockReturnThis(), json: jest.fn() } as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].message).toContain('Missing original raw request body');
  });

  it('verifies signature strictly against exact raw bytes and rejects re-formatted JSON mismatch', async () => {
    const db = createStatefulPaymentSupabase();
    const service = new RazorpayService(db as any);

    // Raw body contains formatting whitespace (as Razorpay wire bytes may)
    const rawBody = '{\n  "event": "payment.failed",\n  "payload": {"payment": {"entity": {"id": "pay_1", "order_id": "ord_1"}}}\n}';
    const validSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawBody, 'utf8').digest('hex');

    // Re-serialized JSON alters formatting and must fail signature verification
    const reformatted = JSON.stringify(JSON.parse(rawBody));
    await expect(service.handleWebhook(reformatted, validSig)).rejects.toThrow('Invalid Razorpay webhook signature');

    const okRes = await service.handleWebhook(rawBody, validSig);
    expect(okRes.status).toBe('payment_failed_recorded');
  });

  it('deduplicates concurrent frontend verify and duplicate webhook events cleanly and ignores late payment.failed', async () => {
    const db = createStatefulPaymentSupabase();
    const service = new RazorpayService(db as any);

    const planStub = [
      {
        id: 'pro',
        name: 'Pro',
        is_active: true,
        features: { ai_reviews: true },
        versions: [
          {
            version_number: 1,
            status: 'active',
            durations: {
              monthly: {
                duration_months: 1,
                price_inr: 499,
                monthly_qr_quota: 200,
                monthly_ai_quota: 100,
                max_qr_codes: 5,
                is_enabled: true,
              },
            },
          },
        ],
      },
    ];

    jest.spyOn(planConfigService, 'getPlans').mockResolvedValue(planStub as any);
    const activateSpy = jest.spyOn(entitlementService, 'activatePlan').mockResolvedValue({
      business_id: 'biz_1',
      plan_id: 'pro',
      status: 'active',
    } as any);
    jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({
      business_id: 'biz_1',
      plan_id: 'pro',
      status: 'active',
    } as any);

    await service.recordPendingOrder({
      user_id: 'user_1',
      business_id: 'biz_1',
      plan_id: 'pro',
      plan_name: 'Pro',
      plan_version_id: 'pro_v1',
      duration_months: 1,
      duration_key: 'monthly',
      amount_inr: 499,
      amount_cents: 49900,
      currency: 'INR',
      razorpay_order_id: 'order_atomic_1',
    });

    const frontendSig = crypto
      .createHmac('sha256', TEST_KEY_SECRET)
      .update('order_atomic_1|pay_atomic_1')
      .digest('hex');

    const capturedPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_atomic_1', order_id: 'order_atomic_1', amount: 49900, currency: 'INR' },
        },
      },
    });
    const capturedSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(capturedPayload).digest('hex');

    const orderPaidPayload = JSON.stringify({
      event: 'order.paid',
      payload: {
        payment: {
          entity: { id: 'pay_atomic_1', order_id: 'order_atomic_1', amount: 49900, currency: 'INR' },
        },
        order: { entity: { id: 'order_atomic_1', currency: 'INR' } },
      },
    });
    const orderPaidSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(orderPaidPayload).digest('hex');

    // Concurrent frontend verification + both webhooks
    const [feRes, whCapRes, whOrdRes] = await Promise.all([
      service.verifyPayment({
        business_id: 'biz_1',
        user_id: 'user_1',
        razorpay_order_id: 'order_atomic_1',
        razorpay_payment_id: 'pay_atomic_1',
        razorpay_signature: frontendSig,
      }),
      service.handleWebhook(capturedPayload, capturedSig),
      service.handleWebhook(orderPaidPayload, orderPaidSig),
    ]);

    expect(activateSpy).toHaveBeenCalledTimes(1);
    expect([feRes.already_processed, whCapRes.status === 'already_processed', whOrdRes.status === 'already_processed'].filter(Boolean).length).toBe(2);

    // Late payment.failed event for same order must NOT overwrite SUCCESS
    const failedPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_retry_failed_0',
            order_id: 'order_atomic_1',
            error_description: 'Delayed failure from earlier attempt',
          },
        },
      },
    });
    const failedSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(failedPayload).digest('hex');
    const lateFailRes = await service.handleWebhook(failedPayload, failedSig);

    expect(lateFailRes.status).toBe('ignored_already_succeeded');
    expect(db.transactions.get('order_atomic_1')?.status).toBe('SUCCESS');
    expect(db.paymentHistory.find((p) => p.razorpay_order_id === 'order_atomic_1')?.status).toBe('SUCCESS');
    expect(db.invoices.length).toBe(1);
  });

  it('recovers cleanly from crash between subscription activation and completion without duplicating activation or invoices', async () => {
    const db = createStatefulPaymentSupabase();

    // Simulate state after a mid-flight crash:
    // 1) Order is stuck in PROCESSING with an expired lock (locked_until elapsed),
    // 2) EntitlementService.activatePlan already wrote subscription metadata,
    // 3) recordPayment already created the invoice row,
    // 4) complete_razorpay_payment had NOT run before process crash.
    db.transactions.set('order_crash_1', {
      id: 'tx_crash_1',
      razorpay_order_id: 'order_crash_1',
      razorpay_payment_id: 'pay_crash_1',
      business_id: 'biz_crash_1',
      user_id: 'user_crash_1',
      plan_id: 'pro',
      plan_name: 'Pro',
      plan_version_id: 'pro_v1',
      duration_months: 1,
      duration_key: 'monthly',
      is_lifetime: false,
      amount_inr: 499,
      amount_cents: 49900,
      currency: 'INR',
      status: 'PENDING',
      created_at: new Date().toISOString(),
    });
    db.invoices.push({ id: 'inv_existing_1', stripe_invoice_id: 'pay_crash_1', business_id: 'biz_crash_1' });

    const planStub = [
      {
        id: 'pro',
        name: 'Pro',
        is_active: true,
        features: { ai_reviews: true },
        versions: [
          {
            version_number: 1,
            status: 'active',
            durations: {
              monthly: {
                duration_months: 1,
                price_inr: 499,
                monthly_qr_quota: 200,
                monthly_ai_quota: 100,
                max_qr_codes: 5,
                is_enabled: true,
              },
            },
          },
        ],
      },
    ];
    jest.spyOn(planConfigService, 'getPlans').mockResolvedValue(planStub as any);

    const subscriptionRow = {
      id: 'sub_crash_1',
      business_id: 'biz_crash_1',
      owner_id: 'user_crash_1',
      plan_id: 'pro',
      status: 'active',
      billing_cycle: 'monthly',
      price_cents: 49900,
      currency: 'INR',
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(Date.now() + 30 * 86400000).toISOString(),
      metadata: {
        plan_id: 'pro',
        plan_name: 'Pro',
        plan_version_id: 'pro_v1',
        duration_months: 1,
        monthly_qr_quota: 200,
        monthly_ai_quota: 100,
        razorpay_order_id: 'order_crash_1',
        razorpay_payment_id: 'pay_crash_1',
        payment_status: 'SUCCESS',
        history: [],
      },
    };
    const subUpsertMock = jest.fn();
    const subSupabase: any = {
      from: (table: string) => ({
        select: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
        upsert: subUpsertMock,
        eq: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        maybeSingle: jest.fn(async () => {
          if (table === 'subscriptions') return { data: subscriptionRow, error: null };
          return { data: null, error: null };
        }),
      }),
    };

    const realEntitlement = new EntitlementService(subSupabase);
    jest.spyOn(entitlementService, 'activatePlan').mockImplementation((args) => realEntitlement.activatePlan(args));
    jest.spyOn(entitlementService, 'getBusinessEntitlement').mockImplementation(async () =>
      (realEntitlement as any).parseSubscriptionRecord(subscriptionRow)
    );

    const service = new RazorpayService(db as any);
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_crash_1', order_id: 'order_crash_1', amount: 49900, currency: 'INR' },
        },
      },
    });
    const webhookSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(webhookBody).digest('hex');

    const retry1 = await service.handleWebhook(webhookBody, webhookSig);
    expect(retry1.status).toBe('activated');
    // Crash-recovery idempotency guard skips subscription re-upsert & invoice duplication
    expect(subUpsertMock).not.toHaveBeenCalled();
    expect(db.invoices.length).toBe(1);
    expect(db.transactions.get('order_crash_1')?.status).toBe('SUCCESS');

    const retry2 = await service.handleWebhook(webhookBody, webhookSig);
    expect(retry2.status).toBe('already_processed');
    expect(subUpsertMock).not.toHaveBeenCalled();
    expect(db.invoices.length).toBe(1);
  });
});
