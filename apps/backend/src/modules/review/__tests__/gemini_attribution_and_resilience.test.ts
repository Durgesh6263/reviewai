import { ReviewService } from '../service';
import { AIProviderFactory } from '../ai/factory';
import { GeminiProvider } from '../ai/gemini';
import { FreeQuotaProtector } from '../ai/resilience';
import { buildReviewPrompt, getReviewSystemPrompt, SUPPORTED_LANGUAGE_NAMES } from '../ai/prompts';
import { AdminService } from '../../admin/service';
import { entitlementService } from '../../subscription/entitlement';

describe('Gemini-only attribution, resilience, and free-quota protection', () => {
  const originalFetch = global.fetch;

  const createMockSupabase = (businessData: Record<string, any> | null = null) => {
    const createBuilder = (table?: string) => {
      const b: any = {
        select: jest.fn().mockReturnThis(),
        insert: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
        upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
        delete: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        neq: jest.fn().mockReturnThis(),
        in: jest.fn().mockReturnThis(),
        gte: jest.fn().mockReturnThis(),
        lte: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: table === 'businesses' ? businessData : null,
          error: null,
        }),
        maybeSingle: jest.fn().mockResolvedValue({
          data: table === 'businesses' ? businessData : null,
          error: null,
        }),
        then: (resolve: any) => resolve({ data: [], count: 0, error: null }),
      };
      return b;
    };

    return {
      from: jest.fn().mockImplementation((table: string) => createBuilder(table)),
      rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
    } as any;
  };

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('trips Gemini circuit breaker immediately on HTTP 400 FAILED_PRECONDITION and attributes template fallback accurately', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      headers: new Headers(),
      json: async () => ({
        error: {
          code: 400,
          status: 'FAILED_PRECONDITION',
          message: 'User location is not supported for the API use.',
        },
      }),
    } as unknown as Response);
    global.fetch = fetchMock;

    const factory = new AIProviderFactory(
      {
        gemini: {
          apiKey: 'test-gemini-placeholder-key',
          model: 'gemini-3.5-flash-lite',
          freeRpmLimit: 12,
          freeRpdLimit: 200,
        },
      },
      'gemini'
    );

    const geminiProvider = factory.getProvider('gemini') as GeminiProvider;
    expect(geminiProvider.isAvailable()).toBe(true);

    const supabase = createMockSupabase({
      name: 'Sunrise Dental Care',
      category: 'dental',
      settings: {},
    });
    const reviewService = new ReviewService(supabase, factory);

    const sessionId = 'session-gemini-400-test';
    jest.spyOn(reviewService, 'getSession').mockResolvedValue({
      id: sessionId,
      business_id: 'biz-test-1',
      qr_id: 'qr-test-1',
      rating: 5,
      language: 'en',
      status: 'language_selected',
      metadata: {
        business_name: 'Sunrise Dental Care',
        business_category: 'dental',
        tags: ['Friendly Staff', 'Clean Clinic'],
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any);
    jest.spyOn(reviewService as any, 'checkReviewGenerationLimit').mockResolvedValue(undefined);
    jest.spyOn(reviewService as any, 'getRecentReviewsForBusiness').mockResolvedValue([]);
    const consumeSpy = jest
      .spyOn(entitlementService, 'consumeServiceQuota')
      .mockResolvedValue({ allowed: true, success: true } as any);

    const generated = await reviewService.generateReview({
      session_id: sessionId,
      rating: 5,
      language: 'en',
      tags: ['Friendly Staff', 'Clean Clinic'],
      customer_text: 'Dr. Sharma was calm and punctual.',
    });

    // Only one upstream call should happen; FAILED_PRECONDITION trips the circuit breaker immediately
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(geminiProvider.isAvailable()).toBe(false);

    // Fallback attribution remains compatible with Postgres ai_provider enum while recording fallback clearly
    expect(generated.ai_provider).toBe('gemini');
    expect(generated.model).toBe('template-fallback');
    expect(generated.token_usage?.source).toBe('fallback');
    expect(generated.token_usage?.model).toBe('template-fallback');
    expect(generated.generated_text).toContain('Sunrise Dental Care');
    expect(generated.generated_text).toContain('Dr. Sharma was calm and punctual.');
    expect(consumeSpy).toHaveBeenCalledTimes(1);

    // Second generation skips blocked provider without hitting Gemini again
    await reviewService.generateReview({
      session_id: sessionId,
      rating: 5,
      language: 'en',
      variation: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('attributes real Gemini AI responses with exact model and consumes service quota only once across duplicate retries', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: 'Freshly brewed espresso and warm lighting made Cafe Aroma our favorite morning spot.' }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 16, totalTokenCount: 56 },
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: 'Rich cappuccino flavor paired with quiet seating and attentive counter service at Cafe Aroma.' }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 45, candidatesTokenCount: 17, totalTokenCount: 62 },
        }),
      } as unknown as Response);
    global.fetch = fetchMock;

    const factory = new AIProviderFactory(
      {
        gemini: {
          apiKey: 'test-gemini-placeholder-key',
          model: 'gemini-3.5-flash-lite',
        },
      },
      'gemini'
    );

    const supabase = createMockSupabase({
      name: 'Cafe Aroma',
      category: 'cafe',
      settings: {},
    });
    const reviewService = new ReviewService(supabase, factory);

    const sessionId = 'session-gemini-ai-retry';
    jest.spyOn(reviewService, 'getSession').mockResolvedValue({
      id: sessionId,
      business_id: 'biz-test-2',
      qr_id: 'qr-test-2',
      rating: 5,
      language: 'en',
      status: 'language_selected',
      metadata: {
        business_name: 'Cafe Aroma',
        business_category: 'cafe',
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any);
    jest.spyOn(reviewService as any, 'checkReviewGenerationLimit').mockResolvedValue(undefined);
    jest
      .spyOn(reviewService as any, 'getRecentReviewsForBusiness')
      .mockResolvedValue([
        'Freshly brewed espresso and warm lighting made Cafe Aroma our favorite morning spot.',
      ]);
    const consumeSpy = jest
      .spyOn(entitlementService, 'consumeServiceQuota')
      .mockResolvedValue({ allowed: true, success: true } as any);

    const generated = await reviewService.generateReview({
      session_id: sessionId,
      rating: 5,
      language: 'en',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(consumeSpy).toHaveBeenCalledTimes(1);
    expect(generated.ai_provider).toBe('gemini');
    expect(generated.model).toBe('gemini-3.5-flash-lite');
    expect(generated.token_usage?.source).toBe('ai');
    expect(generated.token_usage?.model).toBe('gemini-3.5-flash-lite');
    expect(generated.generated_text).toContain('Rich cappuccino flavor');
  });

  it('enforces local FreeQuotaProtector sliding-window RPM and RPD caps without firing excess network calls', () => {
    const protector = new FreeQuotaProtector(2, 3);
    const t0 = 1_700_000_000_000;

    expect(protector.canConsume(t0)).toBe(true);
    expect(protector.tryConsume(t0)).toBe(true);
    expect(protector.tryConsume(t0 + 1_000)).toBe(true);
    // RPM cap of 2 reached
    expect(protector.canConsume(t0 + 2_000)).toBe(false);
    expect(protector.tryConsume(t0 + 2_000)).toBe(false);

    // After 61 seconds minute window resets, 3rd daily call succeeds, 4th hits RPD cap
    expect(protector.tryConsume(t0 + 61_000)).toBe(true);
    expect(protector.canConsume(t0 + 62_000)).toBe(false);
    expect(protector.getSnapshot(t0 + 62_000)).toEqual({
      rpmUsed: 1,
      rpmLimit: 2,
      rpdUsed: 3,
      rpdLimit: 3,
    });
  });

  it('preserves all 11 supported languages, customer notes, and healthcare safety rules in Gemini prompts', () => {
    const systemPrompt = getReviewSystemPrompt('friendly');
    expect(systemPrompt).toContain('HEALTHCARE / DENTAL MANDATE');

    for (const [code, label] of Object.entries(SUPPORTED_LANGUAGE_NAMES)) {
      const prompt = buildReviewPrompt({
        businessName: 'Carewell Clinic',
        businessCategory: 'healthcare',
        rating: 5,
        language: code,
        customerNotes: 'Short wait time at reception.',
        tags: ['Hygienic', 'Courteous Staff'],
      });
      expect(prompt).toContain(`Write a ${label} Google review for "Carewell Clinic"`);
      expect(prompt).toContain('Customer personal note: "Short wait time at reception.".');
      expect(prompt).toContain('Customer-selected highlights: Hygienic, Courteous Staff.');
    }
  });

  it('distinguishes AI, template fallback, and legacy unattributed generations in AdminService.getAIUsage', async () => {
    const mockDrafts = [
      {
        id: 'rev-1',
        business_id: 'biz-1',
        rating: 5,
        ai_provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        token_usage: { source: 'ai', model: 'gemini-3.5-flash-lite', total_tokens: 90 },
        generation_time_ms: 420,
        regeneration_count: 0,
        created_at: new Date().toISOString(),
      },
      {
        id: 'rev-2',
        business_id: 'biz-1',
        rating: 5,
        ai_provider: 'gemini',
        model: 'template-fallback',
        token_usage: { source: 'fallback', model: 'template-fallback', total_tokens: 35 },
        generation_time_ms: 15,
        regeneration_count: 1,
        created_at: new Date().toISOString(),
      },
      {
        id: 'rev-3',
        business_id: 'biz-1',
        rating: 4,
        ai_provider: 'openai',
        model: 'gpt-4o-mini',
        token_usage: null,
        generation_time_ms: 510,
        regeneration_count: 0,
        created_at: new Date().toISOString(),
      },
    ];

    const supabase = {
      from: jest.fn((table: string) => ({
        select: jest.fn().mockReturnThis(),
        gte: jest.fn().mockResolvedValue({
          data: table === 'generated_reviews' ? mockDrafts : [],
          error: null,
        }),
        then: (resolve: any) =>
          resolve({
            data: table === 'businesses' ? [{ id: 'biz-1', name: 'Carewell Clinic', settings: { category: 'healthcare' } }] : [],
            error: null,
          }),
      })),
    } as any;

    const adminService = new AdminService(supabase);
    const usage = await adminService.getAIUsage({ range: '30d' } as any);

    expect(usage.total_generations).toBe(3);
    expect(usage.ai_generations).toBe(1);
    expect(usage.fallback_generations).toBe(1);
    expect(usage.legacy_unattributed_generations).toBe(1);
    expect(usage.source_breakdown).toEqual({
      ai: 1,
      fallback: 1,
      legacy_unattributed: 1,
    });
    expect(usage.model_distribution).toEqual(
      expect.arrayContaining([
        { model: 'gemini (gemini-3.5-flash-lite)', count: 1 },
        { model: 'fallback (template-fallback)', count: 1 },
        { model: 'openai (gpt-4o-mini)', count: 1 },
      ])
    );
  });
});
