import express from 'express';
import request from 'supertest';
import { resolveBusinessCategory } from '../../business/categories';
import { QRController } from '../../qr/controller';
import { ReviewService } from '../service';
import { ReviewController } from '../controller';
import { AIProviderFactory } from '../ai/factory';
import { entitlementService } from '../../subscription/entitlement';
import { errorHandler } from '../../../shared/exceptions';

describe('Step 8.2 — QR Review Journey Fixes (Category, Regeneration, 9-Language Fallback, Equal Access)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('1. Shared Business Category Resolution', () => {
    it('prefers valid settings.category when top-level category is generic other and preserves explicit categories', () => {
      const gym = resolveBusinessCategory('other', 'gym-fitness');
      expect(gym.id).toBe('gym-fitness');
      expect(gym.name).toBe('Gym & Fitness');
      expect(gym.defaultTags).toContain('Equipment');

      const cafe = resolveBusinessCategory('other', 'cafe-coffee-shop');
      expect(cafe.id).toBe('cafe-coffee-shop');
      expect(cafe.name).toBe('Café & Coffee Shop');
      expect(cafe.defaultTags).toContain('Coffee Quality');

      const explicit = resolveBusinessCategory('restaurant', 'gym-fitness');
      expect(explicit.id).toBe('restaurant');
      expect(explicit.name).toBe('Restaurant');

      const generic = resolveBusinessCategory('other', 'other');
      expect(generic.id).toBe('other');
      expect(generic.name).toBe('Other');
    });

    it('applies resolveBusinessCategory in QRController while preserving custom tags', async () => {
      const mockQRService = {
        supabase: { from: jest.fn() },
        getQRCodeBySlug: jest.fn().mockResolvedValue({
          id: 'qr-1',
          business_id: 'biz-cat-1',
          slug: 'cafe-qr',
          is_active: true,
          design: { primary_color: '#111111', google_review_url: 'https://g.page/r/cafe/review' },
          businesses: {
            id: 'biz-cat-1',
            name: 'Haven Cafe',
            slug: 'haven-cafe',
            status: 'active',
            category: 'other',
            google_review_url: 'https://g.page/r/cafe/review',
            settings: {
              category: 'cafe-coffee-shop',
              custom_tags: ['Latte Art', 'Cozy Seating'],
            },
          },
        }),
      } as any;

      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      const controller = new QRController(mockQRService);
      const app = express();
      app.get('/api/v1/r/:slug', controller.getBusinessByQRSlug);
      app.use(errorHandler);

      const res = await request(app).get('/api/v1/r/cafe-qr').set('x-scan-id', 'existing-scan-id-123');
      expect(res.status).toBe(200);
      expect(res.body.data.business.category).toBe('cafe-coffee-shop');
      expect(res.body.data.business.category_name).toBe('Café & Coffee Shop');
      expect(res.body.data.business.tags).toEqual(['Latte Art', 'Cozy Seating']);
    });

    it('passes resolved settings.category into Gemini prompts during generation and regeneration', async () => {
      const mockSupabase = {
        from: jest.fn((table: string) => {
          const chain: any = {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            in: jest.fn().mockReturnThis(),
            order: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            update: jest.fn().mockReturnThis(),
            upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
            maybeSingle: jest.fn().mockResolvedValue({
              data:
                table === 'businesses'
                  ? {
                      id: 'biz-cat-2',
                      name: 'Haven Cafe',
                      category: 'other',
                      settings: { category: 'cafe-coffee-shop', review_tone: 'casual' },
                    }
                  : table === 'review_sessions'
                    ? {
                        id: 'sess-cat-1',
                        qr_code_id: 'qr-1',
                        business_id: 'biz-cat-2',
                        scan_log_id: 'scan-1',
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
      } as any;

      const generateMock = jest.fn().mockResolvedValue({
        text: 'Freshly brewed coffee and calm ambience at Haven Cafe.',
        generationTimeMs: 25,
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        tokenUsage: { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32, source: 'ai', model: 'gemini-3.5-flash-lite' },
      });

      const fakeFactory = {
        getDefaultProvider: () => 'gemini',
        hasProvider: () => true,
        getProvider: () => ({
          isAvailable: () => true,
          getModel: () => 'gemini-3.5-flash-lite',
          generateReview: generateMock,
        }),
      } as unknown as AIProviderFactory;

      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({ is_expired: false, status: 'active' } as any);
      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      const service = new ReviewService(mockSupabase, fakeFactory);
      await service.generateReview({ session_id: 'sess-cat-1', rating: 5, language: 'en' });
      expect(generateMock.mock.calls[0][0].businessCategory).toBe('cafe-coffee-shop');
      expect(generateMock.mock.calls[0][0].businessCategoryName).toBe('Café & Coffee Shop');

      await service.regenerateReview('sess-cat-1');
      expect(generateMock.mock.calls[1][0].businessCategory).toBe('cafe-coffee-shop');
      expect(generateMock.mock.calls[1][0].businessCategoryName).toBe('Café & Coffee Shop');
    });
  });

  describe('2. Dedicated Regeneration Contract, Limits & Quota Safety', () => {
    it('enforces max 5 regenerations, deducts quota once per success, and deduplicates concurrent clicks', async () => {
      const mockSupabase = {
        from: jest.fn((table: string) => {
          const chain: any = {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            in: jest.fn().mockReturnThis(),
            order: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
            update: jest.fn().mockReturnThis(),
            maybeSingle: jest.fn().mockResolvedValue({
              data:
                table === 'businesses'
                  ? { id: 'biz-regen-1', name: 'Apex Gym', category: 'gym-fitness', settings: {} }
                  : table === 'review_sessions'
                    ? {
                        id: 'sess-regen-1',
                        qr_code_id: 'qr-1',
                        business_id: 'biz-regen-1',
                        scan_log_id: 'scan-1',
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
      } as any;

      let callCounter = 0;
      const generateMock = jest.fn().mockImplementation(async () => {
        callCounter += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          text: `Unique AI variation #${callCounter} for Apex Gym workout.`,
          generationTimeMs: 20,
          provider: 'gemini',
          model: 'gemini-3.5-flash-lite',
          tokenUsage: { prompt_tokens: 15, completion_tokens: 10, total_tokens: 25, source: 'ai', model: 'gemini-3.5-flash-lite' },
        };
      });

      const fakeFactory = {
        getDefaultProvider: () => 'gemini',
        hasProvider: () => true,
        getProvider: () => ({
          isAvailable: () => true,
          getModel: () => 'gemini-3.5-flash-lite',
          generateReview: generateMock,
        }),
      } as unknown as AIProviderFactory;

      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({ is_expired: false, status: 'active' } as any);
      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      const consumeSpy = jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      const service = new ReviewService(mockSupabase, fakeFactory);
      await service.generateReview({ session_id: 'sess-regen-1', rating: 5, language: 'en' });
      expect(consumeSpy).toHaveBeenCalledTimes(1);

      // Rapid concurrent clicks deduplicate cleanly and deduct quota only once
      const [c1, c2] = await Promise.all([
        service.regenerateReview('sess-regen-1', { language: 'fr', tags: ['Equipment'] }),
        service.regenerateReview('sess-regen-1', { language: 'fr', tags: ['Equipment'] }),
      ]);
      expect(c1.regeneration_count).toBe(1);
      expect(c2.regeneration_count).toBe(1);
      expect(c1.language).toBe('fr');
      expect(consumeSpy).toHaveBeenCalledTimes(2); // 1 initial + 1 deduplicated regen

      // Complete regenerations 2 through 5
      for (let i = 2; i <= 5; i++) {
        const res = await service.regenerateReview('sess-regen-1');
        expect(res.regeneration_count).toBe(i);
      }
      expect(consumeSpy).toHaveBeenCalledTimes(6); // 1 initial + 5 regens

      // 6th regeneration is rejected WITHOUT consuming extra quota
      await expect(service.regenerateReview('sess-regen-1')).rejects.toMatchObject({
        statusCode: 429,
        code: 'MAX_REGENERATIONS_EXCEEDED',
      });
      expect(consumeSpy).toHaveBeenCalledTimes(6);

      // Verify HTTP route /review/sessions/regenerate returns 429 cleanly
      const controller = new ReviewController(service);
      const app = express();
      app.use(express.json());
      app.post('/api/v1/review/sessions/regenerate', controller.regenerateReview);
      app.use(errorHandler);
      const httpRes = await request(app)
        .post('/api/v1/review/sessions/regenerate')
        .send({ session_id: 'sess-regen-1' });
      expect(httpRes.status).toBe(429);
      expect(httpRes.body.code).toBe('MAX_REGENERATIONS_EXCEEDED');

      // Repeated /review/sessions/generate calls CANNOT bypass regeneration limit either
      await expect(
        service.generateReview({ session_id: 'sess-regen-1', rating: 5, language: 'es', variation: 1 })
      ).rejects.toMatchObject({ statusCode: 429, code: 'MAX_REGENERATIONS_EXCEEDED' });
      expect(consumeSpy).toHaveBeenCalledTimes(6);
    });

    it('persists regeneration counter across simulated backend restarts and serializes concurrent generate + regenerate calls', async () => {
      let persistedReview: any = null;
      const persistedSession: any = {
        id: 'sess-restart-1',
        qr_code_id: 'qr-1',
        business_id: 'biz-restart-1',
        scan_log_id: 'scan-1',
        language: 'en',
        rating: 5,
        status: 'rating_selected',
        started_at: new Date().toISOString(),
        completed_at: null,
        abandoned_at: null,
        metadata: {},
      };

      const makeRestartMockSupabase = () =>
        ({
          from: jest.fn((table: string) => {
            const chain: any = {
              select: jest.fn().mockReturnThis(),
              eq: jest.fn().mockReturnThis(),
              in: jest.fn().mockReturnThis(),
              order: jest.fn().mockReturnThis(),
              limit: jest.fn().mockReturnThis(),
              upsert: jest.fn().mockImplementation(async (row: any) => {
                persistedReview = {
                  ...row,
                  id: persistedReview?.id || 'rev-db-1',
                  final_text: row.edited_text || row.generated_text,
                  created_at: persistedReview?.created_at || new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                };
                return { data: null, error: null };
              }),
              update: jest.fn().mockImplementation((patch: any) => {
                if (table === 'review_sessions') {
                  Object.assign(persistedSession, patch);
                }
                return chain;
              }),
              maybeSingle: jest.fn().mockImplementation(async () => ({
                data:
                  table === 'businesses'
                    ? { id: 'biz-restart-1', name: 'Vertex Studio', category: 'gym-fitness', settings: {} }
                    : table === 'review_sessions'
                      ? { ...persistedSession }
                      : table === 'generated_reviews'
                        ? persistedReview
                          ? { ...persistedReview }
                          : null
                        : null,
                error: null,
              })),
              then: (resolve: any) => resolve({ data: [], error: null }),
            };
            return chain;
          }),
          rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
        }) as any;

      let aiCount = 0;
      const makeAiFactory = () =>
        ({
          getDefaultProvider: () => 'gemini',
          hasProvider: () => true,
          getProvider: () => ({
            isAvailable: () => true,
            getModel: () => 'gemini-3.5-flash-lite',
            generateReview: jest.fn().mockImplementation(async () => {
              aiCount += 1;
              await new Promise((r) => setTimeout(r, 15));
              return {
                text: `Vertex Studio authentic review #${aiCount}`,
                generationTimeMs: 15,
                provider: 'gemini',
                model: 'gemini-3.5-flash-lite',
                tokenUsage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18, source: 'ai', model: 'gemini-3.5-flash-lite' },
              };
            }),
          }),
        }) as unknown as AIProviderFactory;

      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({ is_expired: false, status: 'active' } as any);
      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      const consumeSpy = jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      // Instance 1: generate initial review + 2 regenerations + overlapping concurrent generate/regenerate
      const svc1 = new ReviewService(makeRestartMockSupabase(), makeAiFactory());
      const initRev = await svc1.generateReview({ session_id: 'sess-restart-1', rating: 5, language: 'en' });
      expect(initRev.regeneration_count).toBe(0);

      const [rA, rB] = await Promise.all([
        svc1.generateReview({ session_id: 'sess-restart-1', rating: 5, language: 'es', variation: 1 }),
        svc1.regenerateReview('sess-restart-1'),
      ]);
      expect(new Set([rA.regeneration_count, rB.regeneration_count])).toEqual(new Set([1, 2]));
      expect(persistedReview.regeneration_count).toBe(2);
      expect(consumeSpy).toHaveBeenCalledTimes(3);

      // Simulate backend restart: brand-new ReviewService instance with empty in-memory maps
      const svc2 = new ReviewService(makeRestartMockSupabase(), makeAiFactory());
      for (let expected = 3; expected <= 5; expected++) {
        const reg = await svc2.regenerateReview('sess-restart-1');
        expect(reg.regeneration_count).toBe(expected);
      }
      expect(persistedReview.regeneration_count).toBe(5);
      expect(consumeSpy).toHaveBeenCalledTimes(6);

      // After restart, neither regenerateReview nor generateReview can bypass max 5 cap
      await expect(svc2.regenerateReview('sess-restart-1')).rejects.toMatchObject({
        statusCode: 429,
        code: 'MAX_REGENERATIONS_EXCEEDED',
      });
      await expect(
        svc2.generateReview({ session_id: 'sess-restart-1', rating: 4, language: 'de', variation: 2 })
      ).rejects.toMatchObject({
        statusCode: 429,
        code: 'MAX_REGENERATIONS_EXCEEDED',
      });
      expect(consumeSpy).toHaveBeenCalledTimes(6);
    });
  });

  describe('3. All 9 Selectable Languages Fallback & Attribution (Zero Silent English Substitution)', () => {
    const service = new ReviewService({ from: jest.fn(), rpc: jest.fn() } as any, new AIProviderFactory({}));
    const nonEnglishUiLanguages = ['hi', 'hinglish', 'es', 'fr', 'de', 'pt', 'it', 'ja'] as const;
    const englishClauses = ['I had a positive experience', 'Pleasant visit to', 'My visit to', 'did not meet expectations'];

    it.each(nonEnglishUiLanguages)(
      'produces native %s fallback across ratings 5, 3, and 1 with and without tags/notes without falling back to English',
      (lang) => {
        for (const rating of [5, 3, 1]) {
          const plain = service.generateFallbackReviewText('Bistro Alpha', rating, lang, 0);
          const withTags = service.generateFallbackReviewText('Bistro Alpha', rating, lang, 1, ['Coffee', 'Staff']);
          const withNotes = service.generateFallbackReviewText('Bistro Alpha', rating, lang, 0, ['Coffee'], 'Quick note');

          for (const out of [plain, withTags, withNotes]) {
            expect(out).toContain('Bistro Alpha');
            for (const eng of englishClauses) {
              expect(out).not.toContain(eng);
            }
          }
          expect(withNotes).toContain('Quick note');
          expect(withTags).toContain('Coffee');
        }
      }
    );

    it('preserves template-fallback attribution when Gemini is unavailable for French 5-star review', async () => {
      const review = await service.generateReview({
        session_id: 'guest-lang-fr',
        rating: 5,
        language: 'fr',
        tags: ['Accueil'],
      });
      expect(review.model).toBe('template-fallback');
      expect(review.token_usage?.source).toBe('fallback');
      expect(review.generated_text).toContain('Accueil');
      expect(review.generated_text).not.toContain('I had a positive experience');
    });
  });

  describe('4. Equal Google Review Access Across All 5 Ratings', () => {
    it('allows all ratings 1 through 5 to generate a review and resolve the business Google Review URL equally', async () => {
      const makeService = () => {
        const mockSupabase = {
          from: jest.fn((table: string) => ({
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            in: jest.fn().mockReturnThis(),
            order: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
            update: jest.fn().mockReturnThis(),
            maybeSingle: jest.fn().mockResolvedValue({
              data:
                table === 'businesses'
                  ? {
                      id: 'biz-equal-1',
                      name: 'Sunrise Bistro',
                      category: 'restaurant',
                      google_review_url: 'https://g.page/r/sunrise-bistro/review',
                      settings: {},
                    }
                  : null,
              error: null,
            }),
            then: (resolve: any) => resolve({ data: [], error: null }),
          })),
          rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
        } as any;
        return new ReviewService(mockSupabase, new AIProviderFactory({}));
      };

      jest.spyOn(entitlementService, 'getBusinessEntitlement').mockResolvedValue({ is_expired: false, status: 'active' } as any);
      jest.spyOn(entitlementService, 'canUseService').mockResolvedValue({ allowed: true } as any);
      jest.spyOn(entitlementService, 'consumeServiceQuota').mockResolvedValue({ allowed: true, success: true } as any);

      for (const star of [1, 2, 3, 4, 5]) {
        const svc = makeService();
        const sessionId = `sess-star-${star}`;
        (svc as any).fallbackSessions.set(sessionId, {
          id: sessionId,
          qr_code_id: 'qr-1',
          business_id: 'biz-equal-1',
          scan_log_id: 'scan-1',
          language: 'en',
          rating: star,
          status: 'rating_selected',
          started_at: new Date().toISOString(),
          completed_at: null,
          abandoned_at: null,
          metadata: {},
        });

        const draft = await svc.generateReview({ session_id: sessionId, rating: star, language: 'en' });
        expect(draft.generated_text.length).toBeGreaterThan(10);

        const redirect = await svc.completeReview(sessionId);
        expect(redirect.redirect_url).toBe('https://g.page/r/sunrise-bistro/review');
      }
    });
  });
});
