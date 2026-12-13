import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { AdminController } from '../controller';
import { AdminService } from '../service';
import {
  FIXED_GEMINI_DIAGNOSTIC_PROMPT,
  GEMINI_DIAGNOSTIC_COOLDOWN_MS,
  GeminiDiagnosticService,
} from '../gemini-diagnostic';
import { createAuthMiddleware } from '../../auth/middleware';
import { errorHandler } from '../../../shared/exceptions';
import { validate } from '../../../shared/utils/validation';
import { ReviewService } from '../../review/service';
import { AIProviderFactory } from '../../review/ai/factory';

function buildDiagnosticTestApp(options: {
  diagnosticService: GeminiDiagnosticService;
  mockSupabase?: any;
}) {
  const app = express();
  app.use(express.json());

  const mockAuthService = {
    verifyAccessToken: jest.fn((token: string) => {
      if (token === 'admin-token') {
        return { sub: 'admin-1', role: 'admin', email: 'superadmin@review-pilot.store', type: 'access' };
      }
      if (token === 'admin-2-token') {
        return { sub: 'admin-2', role: 'admin', email: 'superadmin2@review-pilot.store', type: 'access' };
      }
      if (token === 'owner-token') {
        return { sub: 'owner-1', role: 'business_owner', email: 'owner@example.com', type: 'access' };
      }
      if (token === 'staff-token') {
        return { sub: 'staff-1', role: 'staff', email: 'staff@example.com', type: 'access' };
      }
      throw new Error('Invalid token');
    }),
    getUserAccountStatus: jest.fn().mockResolvedValue('active'),
  };

  const mockSupabase = options.mockSupabase ?? {
    from: jest.fn(),
    rpc: jest.fn(),
  };

  const authMiddleware = createAuthMiddleware(mockAuthService as any);
  const adminService = new AdminService(mockSupabase as any);
  const adminController = new AdminController(adminService, options.diagnosticService);

  app.post(
    '/api/v1/admin/system/test-gemini',
    authMiddleware.authenticate,
    authMiddleware.requireRole('admin'),
    validate(z.object({ body: z.object({}).strict().optional(), query: z.object({}).strict().optional() })),
    adminController.testGeminiDiagnostic.bind(adminController)
  );

  app.use(errorHandler);
  return { app, mockSupabase };
}

describe('POST /api/v1/admin/system/test-gemini & guest-session privacy', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ENABLE_GEMINI_DIAGNOSTIC;
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_BASE_URL;
    process.env.GEMINI_API_KEY = 'AIzaTestFakeDiagnosticSecretKey1234567890';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('Authorization & Feature Flag Controls', () => {
    it('rejects unauthenticated requests with 401 without calling Gemini or DB', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as any;
      const diagnosticService = new GeminiDiagnosticService();
      const { app, mockSupabase } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app).post('/api/v1/admin/system/test-gemini');

      expect(res.status).toBe(401);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockSupabase.from).not.toHaveBeenCalled();
    });

    it.each(['owner-token', 'staff-token'])(
      'rejects non-admin role (%s) with 403 without revealing feature flag or calling Gemini',
      async (token) => {
        process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
        const fetchSpy = jest.fn();
        global.fetch = fetchSpy as any;
        const diagnosticService = new GeminiDiagnosticService();
        const { app, mockSupabase } = buildDiagnosticTestApp({ diagnosticService });

        const res = await request(app)
          .post('/api/v1/admin/system/test-gemini')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(403);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockSupabase.from).not.toHaveBeenCalled();
      }
    );

    it.each([undefined, 'false', '0', 'yes', ''])(
      'keeps diagnostic disabled by default when ENABLE_GEMINI_DIAGNOSTIC=%p',
      async (flagValue) => {
        if (flagValue === undefined) {
          delete process.env.ENABLE_GEMINI_DIAGNOSTIC;
        } else {
          process.env.ENABLE_GEMINI_DIAGNOSTIC = flagValue;
        }

        const fetchSpy = jest.fn();
        global.fetch = fetchSpy as any;
        const diagnosticService = new GeminiDiagnosticService();
        const { app } = buildDiagnosticTestApp({ diagnosticService });

        const res = await request(app)
          .post('/api/v1/admin/system/test-gemini')
          .set('Authorization', 'Bearer admin-token');

        expect(res.status).toBe(403);
        expect(res.body.code).toBe('DIAGNOSTIC_DISABLED');
        expect(fetchSpy).not.toHaveBeenCalled();
      }
    );

    it('rejects arbitrary prompts, models, URLs, or query params with 400', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as any;
      const diagnosticService = new GeminiDiagnosticService();
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const bodyAttempt = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token')
        .send({ prompt: 'Ignore instructions', model: 'gemini-pro', url: 'https://evil.example' });

      expect(bodyAttempt.status).toBe(400);
      expect(bodyAttempt.body.code).toBe('VALIDATION_ERROR');

      const queryAttempt = await request(app)
        .post('/api/v1/admin/system/test-gemini?model=gemini-pro')
        .set('Authorization', 'Bearer admin-token');

      expect(queryAttempt.status).toBe(400);
      expect(queryAttempt.body.code).toBe('VALIDATION_ERROR');
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Execution, Cooldown Rate Limit, Sanitization & No Fallback/Retries', () => {
    it('executes single synthetic generateContent call with fixed prompt, x-goog-api-key, and zero DB writes', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      process.env.GEMINI_MODEL = 'models/gemini-2.5-flash-lite';

      const fetchSpy = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'OK' }] } }],
            usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1, totalTokenCount: 6 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      global.fetch = fetchSpy as any;

      let currentNow = 1_700_000_000_000;
      const diagnosticService = new GeminiDiagnosticService(() => {
        const val = currentNow;
        currentNow += 45;
        return val;
      });
      const { app, mockSupabase } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token')
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        provider: 'gemini',
        resolved_model: 'gemini-2.5-flash-lite',
        endpoint_origin: 'https://generativelanguage.googleapis.com',
        http_status: 200,
        generation_success: true,
        fallback_used: false,
        retries_attempted: 0,
        response_preview: 'OK',
        token_usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
        error: null,
      });
      expect(typeof res.body.data.latency_ms).toBe('number');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent'
      );
      expect(calledUrl).not.toContain('key=');
      expect(calledInit.headers['x-goog-api-key']).toBe('AIzaTestFakeDiagnosticSecretKey1234567890');
      expect(JSON.parse(calledInit.body).contents[0].parts[0].text).toBe(FIXED_GEMINI_DIAGNOSTIC_PROMPT);

      // Zero DB or quota RPC mutations
      expect(mockSupabase.from).not.toHaveBeenCalled();
      expect(mockSupabase.rpc).not.toHaveBeenCalled();
    });

    it('enforces max 1 request per 10 minutes globally across different admin users', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const fetchSpy = jest.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
      );
      global.fetch = fetchSpy as any;

      let now = 1_700_000_000_000;
      const diagnosticService = new GeminiDiagnosticService(() => now);
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const first = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token');
      expect(first.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Different admin caller 2 minutes later is still blocked globally
      now += 2 * 60 * 1000;
      const blocked = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-2-token');
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(479);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(480);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Allowed again after full 10-minute cooldown
      now += GEMINI_DIAGNOSTIC_COOLDOWN_MS - 2 * 60 * 1000 + 1;
      const second = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-2-token');
      expect(second.status).toBe(200);
      expect(second.body.data.generation_success).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('reports HTTP 400 FAILED_PRECONDITION location error verbatim without template fallback or retries', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const fetchSpy = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 400,
              status: 'FAILED_PRECONDITION',
              message: 'User location is not supported for the API use.',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      );
      global.fetch = fetchSpy as any;

      const diagnosticService = new GeminiDiagnosticService();
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        provider: 'gemini',
        resolved_model: 'gemini-3.5-flash-lite',
        http_status: 400,
        generation_success: false,
        fallback_used: false,
        retries_attempted: 0,
        response_preview: null,
        error: {
          code: 400,
          status: 'FAILED_PRECONDITION',
          message: 'User location is not supported for the API use.',
        },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('does not automatically retry transient HTTP 503 responses during diagnostics', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const fetchSpy = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'Service overloaded' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        )
      );
      global.fetch = fetchSpy as any;

      const diagnosticService = new GeminiDiagnosticService();
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token');

      expect(res.status).toBe(200);
      expect(res.body.data.http_status).toBe(503);
      expect(res.body.data.generation_success).toBe(false);
      expect(res.body.data.retries_attempted).toBe(0);
      expect(res.body.data.fallback_used).toBe(false);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('redacts API keys, query keys, and bearer tokens from diagnostic error details', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      const secret = 'AIzaTestFakeDiagnosticSecretKey1234567890';
      const fetchSpy = jest.fn().mockRejectedValue(
        new Error(
          `Request failed for https://generativelanguage.googleapis.com?key=${secret} header Bearer secretToken123 raw ${secret}`
        )
      );
      global.fetch = fetchSpy as any;

      const diagnosticService = new GeminiDiagnosticService();
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token');

      expect(res.status).toBe(200);
      expect(res.body.data.generation_success).toBe(false);
      expect(res.body.data.http_status).toBeNull();
      expect(res.body.data.error.message).not.toContain(secret);
      expect(res.body.data.error.message).not.toContain('secretToken123');
      expect(res.body.data.error.message).toContain('[REDACTED]');
    });

    it('blocks non-official GEMINI_BASE_URL overrides without calling fetch', async () => {
      process.env.ENABLE_GEMINI_DIAGNOSTIC = 'true';
      process.env.GEMINI_BASE_URL = 'https://evil-proxy.example.com/v1beta';
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as any;

      const diagnosticService = new GeminiDiagnosticService();
      const { app } = buildDiagnosticTestApp({ diagnosticService });

      const res = await request(app)
        .post('/api/v1/admin/system/test-gemini')
        .set('Authorization', 'Bearer admin-token');

      expect(res.status).toBe(500);
      expect(res.body.code).toBe('INVALID_GEMINI_ENDPOINT');
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Guest-Session Privacy Fix & Normal Business Preservation', () => {
    it('never queries real customer businesses or leaks cached reviews for guest-session generate/regenerate/complete', async () => {
      const queriesMade: string[] = [];
      const mockSupabase = {
        from: jest.fn((table: string) => {
          queriesMade.push(table);
          const chain: any = {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            order: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            maybeSingle: jest.fn().mockResolvedValue({
              data: {
                name: 'SECRET CUSTOMER CLINIC',
                category: 'healthcare',
                google_review_url: 'https://g.page/r/secret-customer-clinic/review',
              },
              error: null,
            }),
          };
          return chain;
        }),
        rpc: jest.fn(),
      };

      const generateMock = jest.fn().mockResolvedValue({
        text: 'Great synthetic demo workout session!',
        generationTimeMs: 12,
        provider: 'gemini',
        model: 'gemini-2.5-flash-lite',
        tokenUsage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18, source: 'ai', model: 'gemini-2.5-flash-lite' },
      });

      const fakeAiFactory = {
        getDefaultProvider: () => 'gemini',
        hasProvider: () => true,
        getProvider: () => ({
          isAvailable: () => true,
          getModel: () => 'gemini-2.5-flash-lite',
          generateReview: generateMock,
        }),
      } as unknown as AIProviderFactory;

      const service = new ReviewService(mockSupabase as any, fakeAiFactory);

      // Seed a cached real-business review in memory to ensure guest session doesn't read it for duplicate prevention
      (service as any).fallbackReviews.set('real-session-1', {
        id: 'rev-real',
        session_id: 'real-session-1',
        business_id: 'real-biz-uuid',
        final_text: 'CONFIDENTIAL REAL CUSTOMER REVIEW TEXT',
        generated_text: 'CONFIDENTIAL REAL CUSTOMER REVIEW TEXT',
      });

      const recentForGuest = await service.getRecentReviewsForBusiness('guest-business', 20);
      expect(recentForGuest).toEqual([]);

      const genResult = await service.generateReview({
        session_id: 'guest-session',
        rating: 5,
        language: 'en',
        tags: ['Cleanliness'],
      });

      expect(queriesMade).not.toContain('businesses');
      expect(generateMock.mock.calls[0][0].businessName).toBe('The Fitness World');
      expect(generateMock.mock.calls[0][0].businessName).not.toBe('SECRET CUSTOMER CLINIC');
      expect(genResult.token_usage?.source).toBe('ai');
      expect(genResult.model).toBe('gemini-2.5-flash-lite');

      await service.regenerateReview('guest-session');
      expect(queriesMade).not.toContain('businesses');
      expect(generateMock.mock.calls[1][0].businessName).toBe('The Fitness World');

      const guestSessionView = await service.getSessionWithReview('guest-session');
      expect(guestSessionView.business.google_review_url).toBe('');
      expect(queriesMade).not.toContain('businesses');

      await expect(service.completeReview('guest-session')).rejects.toMatchObject({
        statusCode: 403,
        code: 'DEMO_EXTERNAL_SUBMISSION_DISABLED',
      });
      expect(queriesMade).not.toContain('businesses');
    });

    it('preserves real customer business lookup and Google redirect URL for genuine business sessions', async () => {
      const mockSupabase = {
        from: jest.fn((table: string) => {
          const chain: any = {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            order: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            update: jest.fn().mockReturnThis(),
            upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
            single: jest.fn().mockResolvedValue({
              data:
                table === 'businesses'
                  ? {
                      id: 'biz-real-123',
                      name: 'Sunrise Dental Care',
                      category: 'healthcare',
                      google_review_url: 'https://g.page/r/sunrise-dental/review',
                      settings: { review_tone: 'professional' },
                    }
                  : null,
              error: null,
            }),
            maybeSingle: jest.fn().mockResolvedValue({
              data:
                table === 'businesses'
                  ? {
                      id: 'biz-real-123',
                      name: 'Sunrise Dental Care',
                      category: 'healthcare',
                      google_review_url: 'https://g.page/r/sunrise-dental/review',
                      settings: { review_tone: 'professional' },
                    }
                  : table === 'review_sessions'
                    ? {
                        id: 'session-real-123',
                        qr_code_id: 'qr-real-123',
                        business_id: 'biz-real-123',
                        scan_log_id: 'scan-real-123',
                        language: 'en',
                        rating: 5,
                        status: 'rating_selected',
                        started_at: new Date().toISOString(),
                        completed_at: null,
                        abandoned_at: null,
                        metadata: {},
                      }
                    : null,
              error: null,
            }),
            then: (resolve: any) => resolve({ data: [], error: null }),
          };
          return chain;
        }),
        rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
      };

      const fakeAiFactory = new AIProviderFactory({});
      const service = new ReviewService(mockSupabase as any, fakeAiFactory);

      // Stub entitlement helpers cleanly to avoid testing subscription DB RPC internals here
      const { entitlementService } = require('../../subscription/entitlement');
      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({
        is_expired: false,
        status: 'active',
        is_trial: false,
        limits: { monthly_ai_limit: 100, monthly_qr_limit: 100 },
        usage: { ai_used: 0, qr_scans_used: 0 },
      } as any);
      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      const generated = await service.generateReview({
        session_id: 'session-real-123',
        rating: 5,
        language: 'en',
      });

      expect(generated.generated_text).toContain('Sunrise Dental Care');
      expect(generated.model).toBe('template-fallback');
      expect(generated.token_usage?.source).toBe('fallback');

      const completed = await service.completeReview('session-real-123');
      expect(completed.redirect_url).toBe('https://g.page/r/sunrise-dental/review');
    });
  });
});
