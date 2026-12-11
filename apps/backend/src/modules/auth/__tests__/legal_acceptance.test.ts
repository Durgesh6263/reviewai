import { registerSchema } from '../validators';
import { AuthService } from '../service';
import { SubscriptionController } from '../../subscription/controller';
import { SubscriptionService } from '../../subscription/service';
import { PrivacyController } from '../../privacy/controller';
import { handleCreateRazorpayOrder, handleVerifyRazorpayPayment } from '../../payment/standard-checkout';
import { supabaseAdmin } from '../../../config/supabase';
import { razorpayService } from '../../payment/razorpay-service';
import { entitlementService } from '../../subscription/entitlement';
import { planConfigService } from '../../admin/plan-config-service';

describe('Legal Acceptance Validation, Persistence & Privacy Disclosures', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.SUPABASE_ANON_KEY = 'dummy-anon-placeholder';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-placeholder';
    process.env.JWT_SECRET = 'test-jwt-secret-key-minimum-32-chars!!';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-minimum-32-chars!';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe('Registration Legal Acceptance (registerSchema & AuthService)', () => {
    const validBaseBody = {
      email: 'owner@example.com',
      password: 'Password@123',
      full_name: 'Devanshi Nema',
    };

    it('rejects registration without accepted_terms, accepted_privacy, and accepted_aup', () => {
      const result = registerSchema.safeParse({ body: validBaseBody });
      expect(result.success).toBe(false);
    });

    it('rejects registration when any acceptance flag is false', () => {
      const result = registerSchema.safeParse({
        body: {
          ...validBaseBody,
          accepted_terms: true,
          accepted_privacy: false,
          accepted_aup: true,
        },
      });
      expect(result.success).toBe(false);
    });

    it('accepts registration when all required legal policies are explicitly accepted', () => {
      const result = registerSchema.safeParse({
        body: {
          ...validBaseBody,
          accepted_terms: true,
          accepted_privacy: true,
          accepted_aup: true,
          policy_version: '1.0',
        },
      });
      expect(result.success).toBe(true);
    });

    it('persists legal.registration_accepted into audit_logs and sanitizes invalid IP for inet column', async () => {
      const auditInserts: any[] = [];
      const mockSupabase: any = {
        rpc: jest.fn().mockResolvedValue({ error: null }),
        from: jest.fn((table: string) => {
          if (table === 'users') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  is: jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({ data: null, error: null }),
                  }),
                }),
                limit: jest.fn().mockResolvedValue({ data: [], error: null }),
              }),
              insert: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: {
                      id: 'user-123',
                      email: 'owner@example.com',
                      full_name: 'Devanshi Nema',
                      role: 'business_owner',
                      email_verified: false,
                      avatar_url: null,
                      last_login_at: null,
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'refresh_tokens') {
            return {
              insert: jest.fn().mockResolvedValue({ error: null }),
            };
          }
          if (table === 'audit_logs') {
            return {
              insert: jest.fn(async (row: any) => {
                auditInserts.push(row);
                return { error: null };
              }),
            };
          }
          return {
            select: jest.fn().mockReturnThis(),
            limit: jest.fn().mockResolvedValue({ data: [], error: null }),
          };
        }),
      };

      const authService = new AuthService(
        mockSupabase,
        process.env.JWT_SECRET!,
        process.env.JWT_REFRESH_SECRET!
      );

      await authService.register(
        {
          ...validBaseBody,
          accepted_terms: true,
          accepted_privacy: true,
          accepted_aup: true,
          policy_version: '1.0',
        },
        { ipAddress: 'unknown', userAgent: 'JestTest/1.0' }
      );

      expect(auditInserts).toHaveLength(1);
      expect(auditInserts[0]).toMatchObject({
        user_id: 'user-123',
        action: 'legal.registration_accepted',
        resource_type: 'user',
        resource_id: 'user-123',
        ip_address: null,
        user_agent: 'JestTest/1.0',
        new_values: expect.objectContaining({
          accepted_terms: true,
          accepted_privacy: true,
          accepted_aup: true,
          policy_version: '1.0',
        }),
      });
    });
  });

  describe('Checkout Legal Acceptance (SubscriptionController)', () => {
    it('blocks createRazorpayOrder when Subscription Agreement or Refund Policy is not accepted', async () => {
      const controller = new SubscriptionController({} as any);
      const next = jest.fn();

      await controller.createRazorpayOrder(
        {
          user: { sub: 'user-1', email: 'owner@example.com', role: 'business_owner' },
          body: {
            business_id: '11111111-1111-1111-1111-111111111111',
            plan_id: 'pro',
            duration_months: 1,
            accepted_subscription_agreement: false,
            accepted_refund_policy: true,
          },
          headers: {},
          socket: {},
        } as any,
        {} as any,
        next
      );

      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err.statusCode).toBe(400);
      expect(err.message).toMatch(/Subscription Agreement/i);
    });

    it('persists legal.checkout_accepted into audit_logs when createRazorpayOrder succeeds', async () => {
      const controller = new SubscriptionController({} as any);
      jest.spyOn(controller as any, 'verifyBusinessAccess').mockResolvedValue(undefined);
      jest.spyOn(razorpayService, 'createOrder').mockResolvedValue({
        order_id: 'order_test_123',
        amount: 149900,
        currency: 'INR',
        key_id: 'rzp_test_123',
        plan_id: 'pro',
        plan_name: 'Pro',
        duration_months: 1,
        duration_key: '1_month',
        is_lifetime: false,
        plan_version_id: 'pro_v1',
        price_inr: 1499,
        created_at: new Date().toISOString(),
      } as any);

      const auditInserts: any[] = [];
      jest.spyOn(supabaseAdmin as any, 'from').mockImplementation((table: any) => {
        if (table === 'audit_logs') {
          return {
            insert: jest.fn(async (row: any) => {
              auditInserts.push(row);
              return { error: null };
            }),
          };
        }
        return { select: jest.fn().mockReturnThis() };
      });

      const jsonMock = jest.fn();
      const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
      const next = jest.fn();

      await controller.createRazorpayOrder(
        {
          user: { sub: 'user-1', email: 'owner@example.com', role: 'business_owner' },
          body: {
            business_id: '11111111-1111-1111-1111-111111111111',
            plan_id: 'pro',
            duration_months: 1,
            duration_key: '1_month',
            accepted_subscription_agreement: true,
            accepted_refund_policy: true,
            legal_policy_version: '1.0',
          },
          ip: '127.0.0.1',
          headers: { 'user-agent': 'JestTest/1.0' },
          socket: {},
        } as any,
        { status: statusMock } as any,
        next
      );

      expect(next).not.toHaveBeenCalled();
      expect(statusMock).toHaveBeenCalledWith(201);
      expect(auditInserts).toHaveLength(1);
      expect(auditInserts[0]).toMatchObject({
        user_id: 'user-1',
        business_id: '11111111-1111-1111-1111-111111111111',
        action: 'legal.checkout_accepted',
        resource_type: 'subscription_order',
        ip_address: '127.0.0.1',
        new_values: expect.objectContaining({
          plan_id: 'pro',
          legal_policy_version: '1.0',
          accepted_subscription_agreement: true,
          accepted_refund_policy: true,
        }),
      });
    });

    it('blocks createUpgradeRequest when Subscription Agreement or Refund Policy is not accepted', async () => {
      const controller = new SubscriptionController({} as any);
      jest.spyOn(controller as any, 'verifyBusinessAccess').mockResolvedValue(undefined);
      const next = jest.fn();

      await controller.createUpgradeRequest(
        {
          user: { sub: 'user-1', email: 'owner@example.com', role: 'business_owner' },
          body: {
            business_id: '11111111-1111-1111-1111-111111111111',
            plan_id: 'pro',
            duration_months: 1,
          },
        } as any,
        {} as any,
        next
      );

      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err.statusCode).toBe(400);
      expect(err.message).toMatch(/Refund & Cancellation Policy/i);
    });
  });

  describe('Privacy Info Endpoint (PrivacyController)', () => {
    it('returns accurate Project Alpha IT Solutions details without Stripe, OpenAI, or GDPR claims', async () => {
      const controller = new PrivacyController({} as any);
      const jsonMock = jest.fn();
      const res = { json: jsonMock } as any;

      await controller.getPrivacyInfo({} as any, res, jest.fn());

      expect(jsonMock).toHaveBeenCalledTimes(1);
      const payload = JSON.stringify(jsonMock.mock.calls[0][0]);
      expect(payload).toContain('Project Alpha IT Solutions');
      expect(payload).toContain('Devanshi Nema');
      expect(payload).toContain('projectalphaitsolution@gmail.com');
      expect(payload).toContain('+91 8839660512');
      expect(payload).toContain('Sarangpur, District Rajgarh, Madhya Pradesh');
      expect(payload).not.toMatch(/Stripe/i);
      expect(payload).not.toMatch(/OpenAI/i);
      expect(payload).not.toMatch(/GDPR/i);
    });
  });

  describe('Fail-Closed Legal Acceptance Audit Persistence', () => {
    it('fails closed (503 AUDIT_PERSISTENCE_FAILED) and rolls back created user when registration audit insert fails', async () => {
      const deletedIds: string[] = [];
      const mockSupabase: any = {
        rpc: jest.fn().mockResolvedValue({ error: null }),
        from: jest.fn((table: string) => {
          if (table === 'users') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  is: jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({ data: null, error: null }),
                  }),
                }),
                limit: jest.fn().mockResolvedValue({ data: [], error: null }),
              }),
              insert: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: {
                      id: 'user-rollback-1',
                      email: 'rollback@example.com',
                      full_name: 'Rollback User',
                      role: 'business_owner',
                      email_verified: false,
                      avatar_url: null,
                      last_login_at: null,
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    },
                    error: null,
                  }),
                }),
              }),
              delete: jest.fn().mockReturnValue({
                eq: jest.fn(async (_col: string, val: string) => {
                  deletedIds.push(val);
                  return { error: null };
                }),
              }),
            };
          }
          if (table === 'audit_logs') {
            return {
              insert: jest.fn().mockResolvedValue({
                error: { message: 'audit_logs write failed' },
              }),
            };
          }
          return { select: jest.fn().mockReturnThis() };
        }),
      };

      const authService = new AuthService(
        mockSupabase,
        process.env.JWT_SECRET!,
        process.env.JWT_REFRESH_SECRET!
      );

      await expect(
        authService.register(
          {
            email: 'rollback@example.com',
            password: 'Password@123',
            full_name: 'Rollback User',
            accepted_terms: true,
            accepted_privacy: true,
            accepted_aup: true,
            policy_version: '1.0',
          },
          { ipAddress: '127.0.0.1', userAgent: 'JestTest/1.0' }
        )
      ).rejects.toMatchObject({
        statusCode: 503,
        code: 'AUDIT_PERSISTENCE_FAILED',
      });

      expect(deletedIds).toEqual(['user-rollback-1']);
    });

    it('fails closed (503 AUDIT_PERSISTENCE_FAILED) when createRazorpayOrder audit insert fails', async () => {
      const controller = new SubscriptionController({} as any);
      jest.spyOn(controller as any, 'verifyBusinessAccess').mockResolvedValue(undefined);
      jest.spyOn(razorpayService, 'createOrder').mockResolvedValue({
        order_id: 'order_fail_123',
        amount: 149900,
        currency: 'INR',
      } as any);

      jest.spyOn(supabaseAdmin as any, 'from').mockImplementation((table: any) => {
        if (table === 'audit_logs') {
          return {
            insert: jest.fn().mockResolvedValue({ error: { message: 'db down' } }),
          };
        }
        return { select: jest.fn().mockReturnThis() };
      });

      const next = jest.fn();
      await controller.createRazorpayOrder(
        {
          user: { sub: 'user-1', email: 'owner@example.com', role: 'business_owner' },
          body: {
            business_id: '11111111-1111-1111-1111-111111111111',
            plan_id: 'pro',
            duration_months: 1,
            accepted_subscription_agreement: true,
            accepted_refund_policy: true,
          },
          headers: {},
          socket: {},
        } as any,
        {} as any,
        next
      );

      expect(next).toHaveBeenCalledTimes(1);
      expect(next.mock.calls[0][0]).toMatchObject({
        statusCode: 503,
        code: 'AUDIT_PERSISTENCE_FAILED',
      });
    });

    it('fails closed (503 AUDIT_PERSISTENCE_FAILED) and rolls back upgrade_requests when upgrade request audit insert fails', async () => {
      const deletedUpgradeIds: string[] = [];
      const mockSubSupabase: any = {
        from: jest.fn((table: string) => {
          if (table === 'upgrade_requests') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  eq: jest.fn().mockReturnValue({
                    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
                  }),
                }),
              }),
              insert: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: { id: 'upg-rollback-1', status: 'pending' },
                    error: null,
                  }),
                }),
              }),
              delete: jest.fn().mockReturnValue({
                eq: jest.fn(async (_col: string, val: string) => {
                  deletedUpgradeIds.push(val);
                  return { error: null };
                }),
              }),
            };
          }
          return { select: jest.fn().mockReturnThis() };
        }),
      };

      const controller = new SubscriptionController({ supabase: mockSubSupabase } as any);
      jest.spyOn(controller as any, 'verifyBusinessAccess').mockResolvedValue(undefined);
      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({
        is_active: false,
        is_trial: true,
        plan_id: 'free_trial',
      } as any);
      jest.spyOn(planConfigService, 'getPlans').mockResolvedValue([
        {
          id: 'pro',
          name: 'Pro Plan',
          is_active: true,
          features: { max_qr_codes: 5 },
          versions: [
            {
              version_number: 1,
              status: 'active',
              durations: [
                {
                  duration_months: 1,
                  duration_key: '1_month',
                  is_enabled: true,
                  is_lifetime: false,
                  price_inr: 1499,
                  monthly_qr_quota: 500,
                  monthly_ai_quota: 500,
                  max_qr_codes: 5,
                },
              ],
            },
          ],
        } as any,
      ]);

      jest.spyOn(supabaseAdmin as any, 'from').mockImplementation((table: any) => {
        if (table === 'audit_logs') {
          return {
            insert: jest.fn().mockResolvedValue({ error: { message: 'audit failure' } }),
          };
        }
        return { select: jest.fn().mockReturnThis() };
      });

      const next = jest.fn();
      await controller.createUpgradeRequest(
        {
          user: { sub: 'user-1', email: 'owner@example.com', role: 'business_owner' },
          body: {
            business_id: '11111111-1111-1111-1111-111111111111',
            plan_id: 'pro',
            duration_months: 1,
            accepted_subscription_agreement: true,
            accepted_refund_policy: true,
            legal_policy_version: '1.0',
          },
          ip: '127.0.0.1',
          headers: { 'user-agent': 'JestTest/1.0' },
          socket: {},
        } as any,
        {} as any,
        next
      );

      expect(next).toHaveBeenCalledTimes(1);
      expect(next.mock.calls[0][0]).toMatchObject({
        statusCode: 503,
        code: 'AUDIT_PERSISTENCE_FAILED',
      });
      expect(deletedUpgradeIds).toEqual(['upg-rollback-1']);
    });
  });

  describe('Payment Security Hardening', () => {
    it('blocks legacy/test Razorpay checkout handlers by default and always in production', async () => {
      for (const envCase of [
        { NODE_ENV: 'test', ENABLE_TEST_CHECKOUT: '' },
        { NODE_ENV: 'production', ENABLE_TEST_CHECKOUT: 'true' },
      ]) {
        process.env.NODE_ENV = envCase.NODE_ENV;
        process.env.ENABLE_TEST_CHECKOUT = envCase.ENABLE_TEST_CHECKOUT;

        const orderJson = jest.fn();
        const orderStatus = jest.fn().mockReturnValue({ json: orderJson });
        await handleCreateRazorpayOrder(
          { body: { amount: 100 } } as any,
          { status: orderStatus } as any
        );
        expect(orderStatus).toHaveBeenCalledWith(403);
        expect(orderJson).toHaveBeenCalledWith(
          expect.objectContaining({ success: false, code: 'ENDPOINT_DISABLED' })
        );

        const verifyJson = jest.fn();
        const verifyStatus = jest.fn().mockReturnValue({ json: verifyJson });
        await handleVerifyRazorpayPayment(
          { body: {} } as any,
          { status: verifyStatus } as any
        );
        expect(verifyStatus).toHaveBeenCalledWith(403);
        expect(verifyJson).toHaveBeenCalledWith(
          expect.objectContaining({ success: false, code: 'ENDPOINT_DISABLED' })
        );
      }
    });

    it('blocks legacy Stripe billing endpoints unless FEATURE_STRIPE_BILLING is explicitly true', async () => {
      delete process.env.FEATURE_STRIPE_BILLING;
      const controller = new SubscriptionController({} as any);

      for (const method of [
        'createSubscription',
        'createCheckoutSession',
        'createBillingPortalSession',
      ] as const) {
        const next = jest.fn();
        await (controller as any)[method]({ body: {}, params: {} }, {}, next);
        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0][0]).toMatchObject({
          statusCode: 403,
          code: 'ENDPOINT_DISABLED',
        });
      }
    });

    it('initializes SubscriptionService safely without STRIPE_SECRET_KEY and preserves Razorpay/DB invoices when FEATURE_STRIPE_BILLING is false', async () => {
      process.env.FEATURE_STRIPE_BILLING = 'false';
      const mockRazorpayInvoice = {
        id: 'inv-uuid-1',
        subscription_id: 'sub-1',
        business_id: 'biz-1',
        stripe_invoice_id: 'pay_rzp_123',
        invoice_number: 'INV-RZP-123456',
        status: 'paid',
        amount_cents: 149900,
        amount_paid_cents: 149900,
        currency: 'INR',
        period_start: '2026-12-01T00:00:00.000Z',
        period_end: '2027-01-01T00:00:00.000Z',
        paid_at: '2026-12-01T00:00:00.000Z',
        invoice_pdf_url: null,
        hosted_invoice_url: null,
        created_at: '2026-12-01T00:00:00.000Z',
      };

      const mockSupabase: any = {
        from: jest.fn((table: string) => {
          if (table === 'invoices') {
            return {
              select: jest.fn().mockReturnThis(),
              eq: jest.fn().mockReturnThis(),
              order: jest.fn().mockReturnThis(),
              limit: jest.fn().mockResolvedValue({ data: [mockRazorpayInvoice], error: null }),
            };
          }
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({
              data: { id: 'sub-1', business_id: 'biz-1', stripe_customer_id: 'cus_123' },
              error: null,
            }),
          };
        }),
      };

      const svc = new SubscriptionService(mockSupabase, undefined);
      expect(svc).toBeInstanceOf(SubscriptionService);

      // Even if a stale key is passed while FEATURE_STRIPE_BILLING=false, Stripe remains disabled
      // AND DB/Razorpay invoices remain accessible via getInvoices()
      const svcWithStaleKey = new SubscriptionService(mockSupabase, 'sk_test_stale_unused');
      const invoices = await svcWithStaleKey.getInvoices('sub-1');
      expect(invoices).toHaveLength(1);
      expect(invoices[0]).toMatchObject({
        id: 'inv-uuid-1',
        subscription_id: 'sub-1',
        invoice_number: 'INV-RZP-123456',
        amount: 149900,
        currency: 'INR',
        status: 'paid',
      });

      await expect(
        svcWithStaleKey.createBillingPortalSession('biz-1')
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'ENDPOINT_DISABLED',
      });
    });
  });
});
