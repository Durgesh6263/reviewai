/**
 * Review Module Service
 * ReviewAI SaaS Platform
 * Core business logic for review generation and flow management
 */

import { SupabaseClient } from '@supabase/supabase-js';
import {
  ReviewSession,
  GeneratedReview,
  GenerateReviewRequest,
  UpdateReviewRequest,
  ReviewSessionResponse,
  ReviewFlowStep,
  REVIEW_CONSTANTS,
  isValidStatusTransition,
  SessionStatus,
  AIProvider,
  TokenUsage,
  ReviewGenerationInput,
} from './types';
import { AppError, NotFoundError, ValidationError, ConflictError } from '../../shared/exceptions';
import { logger } from '../../shared/logger';
import { AIProviderFactory } from './ai/factory';
import { sanitizeSecretText } from './ai/resilience';
import { getCategoryById, resolveBusinessCategory } from '../business/categories';
import { buildLocalizedFallbackReview } from './ai/fallback-templates';
import { entitlementService, normalizeBlockReason } from '../subscription/entitlement';

export class ReviewService {
  private fallbackSessions = new Map<string, ReviewSession>();
  private fallbackReviews = new Map<string, GeneratedReview>();
  private inFlightGenerations = new Map<string, Promise<GeneratedReview>>();
  private inFlightRegenerations = new Map<string, Promise<GeneratedReview>>();
  private businessLocks = new Map<string, Promise<any>>();
  private sessionLocks = new Map<string, Promise<any>>();

  constructor(
    private supabase: SupabaseClient,
    private aiFactory: AIProviderFactory
  ) {}

  private resolvePrimaryProvider(): AIProvider {
    const preferred =
      typeof this.aiFactory?.getDefaultProvider === 'function'
        ? this.aiFactory.getDefaultProvider()
        : REVIEW_CONSTANTS.DEFAULT_AI_PROVIDER;
    return this.aiFactory?.hasProvider?.(preferred) ? preferred : REVIEW_CONSTANTS.DEFAULT_AI_PROVIDER;
  }

  private async generateCandidateWithAttribution(
    input: ReviewGenerationInput,
    options: { throwOnAiError?: boolean; attemptIndex: number }
  ): Promise<{
    text: string;
    source: 'ai' | 'fallback';
    dbProvider: AIProvider;
    model: string;
    tokenUsage?: TokenUsage;
  }> {
    const primaryProvider = this.resolvePrimaryProvider();

    if (this.aiFactory?.hasProvider?.(primaryProvider)) {
      try {
        const aiProvider = this.aiFactory.getProvider(primaryProvider);
        if (typeof aiProvider.isAvailable !== 'function' || aiProvider.isAvailable()) {
          const aiResult = await aiProvider.generateReview(input);
          const text = aiResult.text?.trim() || '';
          if (text) {
            const dbProvider = aiResult.provider || primaryProvider;
            const resolvedModel =
              aiResult.model ||
              (typeof aiProvider.getModel === 'function' ? aiProvider.getModel() : undefined) ||
              REVIEW_CONSTANTS.DEFAULT_MODEL;

            const tokenUsage: TokenUsage | undefined = aiResult.tokenUsage
              ? {
                  ...aiResult.tokenUsage,
                  source: 'ai',
                  model: resolvedModel,
                }
              : undefined;

            return {
              text,
              source: 'ai',
              dbProvider,
              model: resolvedModel,
              tokenUsage,
            };
          }
        }
      } catch (err) {
        logger.warn(
          { provider: primaryProvider, error: sanitizeSecretText((err as Error)?.message || 'AI provider error') },
          'AI provider generation failed; using deterministic template fallback'
        );
        if (options.throwOnAiError && options.attemptIndex === 0) {
          throw err;
        }
      }
    }

    const fallbackText = this.generateFallbackReviewText(
      input.businessName,
      input.rating,
      input.language,
      input.variation || 0,
      input.tags,
      input.customerNotes,
      input.businessCategory
    );

    return {
      text: fallbackText,
      source: 'fallback',
      dbProvider: primaryProvider,
      model: 'template-fallback',
      tokenUsage: {
        ...this.estimateTokenUsage(fallbackText),
        source: 'fallback',
        model: 'template-fallback',
      },
    };
  }

  private async executeWithKeyLock<T>(
    lockMap: Map<string, Promise<any>>,
    lockKey: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const key = lockKey || 'default';
    const prevLock = lockMap.get(key) || Promise.resolve();
    let releaseLock: () => void;
    const currentLock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    lockMap.set(key, currentLock);

    try {
      await prevLock;
      return await fn();
    } finally {
      releaseLock!();
      if (lockMap.get(key) === currentLock) {
        lockMap.delete(key);
      }
    }
  }

  private async executeWithBusinessLock<T>(businessId: string, fn: () => Promise<T>): Promise<T> {
    return this.executeWithKeyLock(this.businessLocks, businessId, fn);
  }

  private async executeWithSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    return this.executeWithKeyLock(this.sessionLocks, sessionId, fn);
  }

  async findGeneratedReview(sessionId: string): Promise<GeneratedReview | null> {
    const cached = this.fallbackReviews.get(sessionId);
    if (cached) return cached;
    try {
      const { data } = await this.supabase
        .from('generated_reviews')
        .select('*')
        .eq('session_id', sessionId)
        .maybeSingle();
      if (data) {
        this.fallbackReviews.set(sessionId, data);
        return data;
      }
    } catch {
      // Fallback
    }
    return null;
  }

  private createFallbackSession(id: string): ReviewSession {
    const session: ReviewSession = {
      id: id || 'guest-session',
      qr_code_id: 'test-qr-code',
      business_id: 'guest-business',
      scan_log_id: 'test-scan-log',
      language: 'en',
      rating: 5,
      status: 'started',
      started_at: new Date().toISOString(),
      completed_at: null,
      abandoned_at: null,
      metadata: {},
    };
    this.fallbackSessions.set(session.id, session);
    return session;
  }

  private async validateSessionEntitlement(session: ReviewSession): Promise<void> {
    if (session.business_id && session.business_id !== 'guest-business' && session.business_id !== 'test-business') {
      const entitlement = await entitlementService.getBusinessEntitlement(session.business_id);
      if (entitlement.is_expired || entitlement.status === 'expired' || entitlement.status === 'canceled' || entitlement.status === 'suspended') {
        const reason = entitlement.is_trial ? 'TRIAL_EXPIRED' : 'SUBSCRIPTION_EXPIRED';
        throw new AppError(
          entitlementService.getReasonMessage(reason),
          403,
          reason
        );
      }
    }
  }

  /**
   * Create and persist a new review session in review_sessions table
   */
  async createSession(data: {
    qr_code_id: string;
    business_id: string;
    scan_log_id?: string | null;
    language?: string;
    rating?: number;
    metadata?: Record<string, any>;
  }): Promise<ReviewSession> {
    // If business_id is missing but qr_code_id is provided, resolve business_id to prevent entitlement bypass
    if (!data.business_id && data.qr_code_id && data.qr_code_id !== 'test-qr-code') {
      try {
        const { data: qr } = await this.supabase
          .from('qr_codes')
          .select('business_id')
          .eq('id', data.qr_code_id)
          .maybeSingle();
        if (qr?.business_id) {
          data.business_id = qr.business_id;
        }
      } catch {}
    }

    // Authoritative Entitlement Check: Verify subscription or trial is currently entitled to QR service
    if (data.business_id && data.business_id !== 'guest-business' && data.business_id !== 'test-business') {
      const entitlementCheck = await entitlementService.canUseService(data.business_id, 'qr_scan');
      if (!entitlementCheck.allowed) {
        const reason = normalizeBlockReason(entitlementCheck.reason);
        throw new AppError(
          entitlementCheck.message || entitlementService.getReasonMessage(reason),
          403,
          reason
        );
      }
    }

    // Ensure scan_log_id exists to satisfy database NOT NULL constraint
    let resolvedScanLogId = data.scan_log_id;
    if (!resolvedScanLogId && data.qr_code_id && data.business_id && data.qr_code_id !== 'test-qr-code') {
      try {
        const { data: scanLog } = await this.supabase
          .from('scan_logs')
          .insert({
            business_id: data.business_id,
            qr_code_id: data.qr_code_id,
            scanned_at: new Date().toISOString(),
          })
          .select('id')
          .single();
        if (scanLog?.id) {
          resolvedScanLogId = scanLog.id;
        }
      } catch {}
    }

    const sessionData: any = {
      qr_code_id: data.qr_code_id,
      business_id: data.business_id,
      scan_log_id: resolvedScanLogId || undefined,
      language: data.language || 'en',
      rating: Math.max(1, Math.min(5, Number(data.rating) || 5)),
      status: 'started',
      started_at: new Date().toISOString(),
      metadata: data.metadata || {},
    };

    try {
      const { data: session, error } = await this.supabase
        .from('review_sessions')
        .insert(sessionData)
        .select()
        .single();

      if (session) {
        this.fallbackSessions.set(session.id, session);
        return session;
      }
      if (error) {
        console.error('Supabase error creating review session:', error.message);
      }
    } catch (err) {
      console.error('Failed to create review session in DB:', err);
    }

    const fallbackId = `sess_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const fallback = this.createFallbackSession(fallbackId);
    fallback.qr_code_id = data.qr_code_id;
    fallback.business_id = data.business_id;
    fallback.scan_log_id = data.scan_log_id || 'test-scan-log';
    fallback.rating = data.rating || 5;
    fallback.language = data.language || 'en';
    fallback.metadata = data.metadata || {};
    this.fallbackSessions.set(fallbackId, fallback);
    return fallback;
  }

  /**
   * Normalizes review text for similarity comparison
   */
  normalizeReviewText(text: string): string {
    return (text || '')
      .toLowerCase()
      .replace(/[^\w\s\u0900-\u097F]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Calculates similarity between two review drafts (0.0 to 1.0)
   * Uses combined word-level Jaccard and character bigram Dice coefficient
   */
  calculateReviewSimilarity(textA: string, textB: string): number {
    const normA = this.normalizeReviewText(textA);
    const normB = this.normalizeReviewText(textB);
    if (!normA || !normB) return 0;
    if (normA === normB) return 1.0;

    // Word-level Jaccard
    const wordsA = new Set(normA.split(' ').filter(w => w.length > 2));
    const wordsB = new Set(normB.split(' ').filter(w => w.length > 2));
    let wordJaccard = 0;
    if (wordsA.size > 0 && wordsB.size > 0) {
      let intersection = 0;
      for (const w of wordsA) {
        if (wordsB.has(w)) intersection++;
      }
      const union = new Set([...wordsA, ...wordsB]).size;
      wordJaccard = union > 0 ? intersection / union : 0;
    }

    // Character bigram Dice coefficient
    const getBigrams = (str: string) => {
      const s = str.replace(/\s+/g, '');
      const bigrams = new Map<string, number>();
      for (let i = 0; i < s.length - 1; i++) {
        const bg = s.slice(i, i + 2);
        bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
      }
      return bigrams;
    };

    const bigramsA = getBigrams(normA);
    const bigramsB = getBigrams(normB);
    let totalA = 0;
    for (const c of bigramsA.values()) totalA += c;
    let totalB = 0;
    for (const c of bigramsB.values()) totalB += c;

    let shared = 0;
    for (const [bg, countA] of bigramsA.entries()) {
      const countB = bigramsB.get(bg) || 0;
      shared += Math.min(countA, countB);
    }

    const dice = (totalA + totalB) > 0 ? (2 * shared) / (totalA + totalB) : 0;
    return Math.max(wordJaccard, dice);
  }

  /**
   * Check if a candidate review is an exact duplicate or highly similar to previous reviews of the same business
   */
  checkDuplicate(candidate: string, existingReviews: string[], threshold = 0.75): {
    isDuplicate: boolean;
    maxSimilarity: number;
    matchedSnippet?: string;
  } {
    let maxSim = 0;
    let matchedSnippet: string | undefined;

    for (const existing of existingReviews) {
      const sim = this.calculateReviewSimilarity(candidate, existing);
      if (sim > maxSim) {
        maxSim = sim;
        matchedSnippet = existing.slice(0, 100);
      }
    }

    return {
      isDuplicate: maxSim >= threshold,
      maxSimilarity: maxSim,
      matchedSnippet,
    };
  }

  /**
   * Retrieve recent generated reviews for a business to check for duplicates
   */
  async getRecentReviewsForBusiness(businessId: string, limit = 20): Promise<string[]> {
    const list: string[] = [];
    if (!businessId || businessId === 'guest-business' || businessId === 'test-business') {
      for (const rev of this.fallbackReviews.values()) {
        if (
          rev.business_id === 'guest-business' ||
          rev.business_id === 'test-business' ||
          rev.session_id === 'guest-session' ||
          rev.session_id?.startsWith('guest-')
        ) {
          if (rev.final_text) list.push(rev.final_text);
          else if (rev.generated_text) list.push(rev.generated_text);
        }
      }
      return Array.from(new Set(list));
    }

    try {
      const { data } = await this.supabase
        .from('generated_reviews')
        .select('generated_text, final_text')
        .eq('business_id', businessId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (data && Array.isArray(data)) {
        for (const row of data) {
          if (row.final_text) list.push(row.final_text);
          else if (row.generated_text) list.push(row.generated_text);
        }
      }
    } catch {
      // Non-blocking
    }

    for (const rev of this.fallbackReviews.values()) {
      if (rev.business_id === businessId) {
        if (rev.final_text) list.push(rev.final_text);
        else if (rev.generated_text) list.push(rev.generated_text);
      }
    }

    return Array.from(new Set(list));
  }

  /**
   * Generates natural, authentic contextual review text across supported languages
   */
  generateFallbackReviewText(
    businessName: string,
    rating: number,
    language: string,
    variation = 0,
    tags?: string[],
    customerNotes?: string,
    businessCategory?: string
  ): string {
    return buildLocalizedFallbackReview({
      businessName,
      rating,
      language,
      variation,
      tags,
      customerNotes,
      businessCategory,
    });
  }

  /**
   * Get review session by ID
   */
  async getSession(sessionId: string, requireExists = false): Promise<ReviewSession> {
    if (!sessionId || sessionId === 'guest-session' || sessionId.startsWith('guest-')) {
      const key = sessionId || 'guest-session';
      return this.fallbackSessions.get(key) || this.createFallbackSession(key);
    }

    if (this.fallbackSessions.has(sessionId)) {
      return this.fallbackSessions.get(sessionId)!;
    }

    try {
      const { data: session } = await this.supabase
        .from('review_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (session) {
        this.fallbackSessions.set(session.id, session);
        return session;
      }
    } catch {
      // Ignore database lookup error and fall back to memory
    }

    if (requireExists) {
      throw new NotFoundError('Review session');
    }

    return this.createFallbackSession(sessionId);
  }

  /**
   * Get review session with generated review
   */
  async getSessionWithReview(sessionId: string): Promise<ReviewSessionResponse> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    let review: GeneratedReview | null = this.fallbackReviews.get(sessionId) || null;
    if (!review) {
      try {
        const { data } = await this.supabase
          .from('generated_reviews')
          .select('*')
          .eq('session_id', sessionId)
          .maybeSingle();
        review = data;
      } catch {
        // Fallback review lookup
      }
    }

    let businessName = 'The Fitness World';
    let googleReviewUrl = '';
    let settings: any = {};

    try {
      if (session.business_id && session.business_id !== 'guest-business' && session.business_id !== 'test-business') {
        const { data: business } = await this.supabase
          .from('businesses')
          .select('id, name, slug, google_review_url, settings')
          .eq('id', session.business_id)
          .maybeSingle();

        if (business) {
          businessName = business.name;
          googleReviewUrl = business.google_review_url || googleReviewUrl;
          settings = business.settings || {};
        }
      }
    } catch {
      // Use defaults
    }

    return {
      session,
      review,
      business: {
        id: session.business_id,
        name: businessName,
        slug: 'test-qr-code',
        google_review_url: googleReviewUrl,
        settings,
      },
    };
  }

  /**
   * Select language for review session
   */
  async selectLanguage(sessionId: string, language: string): Promise<ReviewSession> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    if (session.status === 'abandoned') {
      throw new ValidationError('Cannot update an abandoned review session');
    }
    if (session.status === 'redirected') {
      throw new ValidationError('Cannot update an already completed review session');
    }
    if (!isValidStatusTransition(session.status, 'language_selected')) {
      throw new ValidationError(`Cannot transition session from ${session.status} to language_selected`);
    }

    const validLanguage = REVIEW_CONSTANTS.SUPPORTED_LANGUAGES.find(
      l => l.code.toLowerCase() === language.toLowerCase() || l.name.toLowerCase() === language.toLowerCase()
    );
    const resolvedLanguage = validLanguage ? validLanguage.code : (language || 'en');

    session.language = resolvedLanguage;
    session.status = 'language_selected';
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({
            language: resolvedLanguage,
            status: 'language_selected',
          })
          .eq('id', sessionId);
      } catch {
        // Non-blocking database update
      }
    }

    return session;
  }

  /**
   * Select rating for review session
   */
  async selectRating(sessionId: string, rating: number): Promise<ReviewSession> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    if (session.status === 'abandoned') {
      throw new ValidationError('Cannot update an abandoned review session');
    }
    if (session.status === 'redirected') {
      throw new ValidationError('Cannot update an already completed review session');
    }
    if (!isValidStatusTransition(session.status, 'rating_selected')) {
      throw new ValidationError(`Cannot transition session from ${session.status} to rating_selected`);
    }

    const validRating = Math.max(1, Math.min(5, Number(rating) || 5));

    session.rating = validRating;
    session.status = 'rating_selected';
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({
            rating: validRating,
            status: 'rating_selected',
          })
          .eq('id', sessionId);
      } catch {
        // Non-blocking database update
      }
    }

    return session;
  }

  /**
   * Select experience tags for review session
   */
  async selectTags(sessionId: string, tags: string[]): Promise<ReviewSession> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);
    session.metadata = {
      ...(session.metadata || {}),
      tags,
    };
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({ metadata: session.metadata })
          .eq('id', sessionId);
      } catch {
        // Non-blocking
      }
    }

    return session;
  }

  /**
   * Record customer copying review to clipboard
   */
  async recordCopy(sessionId: string): Promise<{ success: boolean; copy_count: number }> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    // Idempotency: debounce rapid duplicate clicks or multiple transport triggers (keepalive + sendBeacon)
    // within 3 seconds for the same session.
    const lastCopied = session.metadata?.copied_at ? new Date(session.metadata.copied_at).getTime() : 0;
    const now = Date.now();
    const currentCount = (session.metadata?.copy_count as number) || 0;

    if (lastCopied > 0 && now - lastCopied < 3000) {
      return { success: true, copy_count: currentCount || 1 };
    }

    const count = currentCount + 1;
    session.metadata = {
      ...(session.metadata || {}),
      copied_at: new Date(now).toISOString(),
      copy_count: count,
    };
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({ metadata: session.metadata })
          .eq('id', sessionId);
      } catch {
        // Non-blocking
      }
    }

    return { success: true, copy_count: count };
  }

  /**
   * Record customer starting private feedback flow (1-3 stars)
   */
  async recordFeedbackStart(sessionId: string): Promise<{ success: boolean }> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);
    if (!session.metadata?.feedback_started_at) {
      session.metadata = {
        ...(session.metadata || {}),
        feedback_started_at: new Date().toISOString(),
      };
      this.fallbackSessions.set(session.id, session);

      if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
        try {
          await this.supabase
            .from('review_sessions')
            .update({ metadata: session.metadata })
            .eq('id', sessionId);
        } catch {}
      }
    }
    return { success: true };
  }

  /**
   * Record customer skipping private feedback and proceeding directly to Google
   */
  async recordFeedbackSkip(sessionId: string): Promise<{ success: boolean }> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);
    session.metadata = {
      ...(session.metadata || {}),
      feedback_skipped_at: new Date().toISOString(),
    };
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({ metadata: session.metadata })
          .eq('id', sessionId);
      } catch {}
    }
    return { success: true };
  }

  /**
   * Resolves business metadata for review prompts without ever querying or leaking
   * real customer businesses for guest or synthetic demo sessions.
   */
  private async resolveBusinessContext(businessId?: string): Promise<{
    businessName: string;
    businessCategory: string;
    reviewTone: 'professional' | 'casual' | 'enthusiastic' | 'detailed';
  }> {
    const validTones = ['professional', 'casual', 'enthusiastic', 'detailed'] as const;
    let businessName = 'The Fitness World';
    let businessCategory = 'gym-fitness';
    let reviewTone: 'professional' | 'casual' | 'enthusiastic' | 'detailed' = 'enthusiastic';

    if (!businessId || businessId === 'guest-business' || businessId === 'test-business') {
      return { businessName, businessCategory, reviewTone };
    }

    try {
      const { data: business } = await this.supabase
        .from('businesses')
        .select('name, category, settings')
        .eq('id', businessId)
        .maybeSingle();

      if (business) {
        businessName = business.name || businessName;
        businessCategory = resolveBusinessCategory(business.category, business.settings?.category).id;
        if (business.settings?.review_tone && validTones.includes(business.settings.review_tone)) {
          reviewTone = business.settings.review_tone;
        }
      }
    } catch {
      // Keep default context
    }

    return { businessName, businessCategory, reviewTone };
  }

  /**
   * Generate AI review
   */
  async generateReview(data: GenerateReviewRequest): Promise<GeneratedReview> {
    const rawSessionId = data.session_id || 'guest-session';
    const inFlightKey = `${rawSessionId}_${data.rating || ''}_${data.language || ''}_${data.variation || 0}`;
    const existingInFlight = this.inFlightGenerations.get(inFlightKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const generationPromise = this.executeWithSessionLock(rawSessionId, async () => {
      const session = await this.getSession(data.session_id);

      if (session.status === 'abandoned') {
        throw new ValidationError('Cannot generate review for an abandoned session');
      }
      if (session.status === 'redirected') {
        throw new ValidationError('Cannot generate review for an already completed session');
      }
      if (!isValidStatusTransition(session.status, 'review_generated')) {
        throw new ValidationError(`Cannot generate review for session in status: ${session.status}`);
      }

      // Always preserve customer input (tags, customer_text) before generation attempt
      session.metadata = {
        ...(session.metadata || {}),
        ...(data.tags && data.tags.length > 0 ? { tags: data.tags } : {}),
        ...(data.customer_text ? { customer_text: data.customer_text } : {}),
      };
      this.fallbackSessions.set(session.id, session);

      const requestedLanguage = data.language || session.language || 'en';
      const requestedRating = data.rating || session.rating || 5;

      const targetBusinessId = (session.business_id && session.business_id !== 'guest-business' && session.business_id !== 'test-business')
        ? session.business_id
        : (data.business_id && data.business_id !== 'guest-business' && data.business_id !== 'test-business' ? data.business_id : null);

      return this.executeWithBusinessLock(targetBusinessId || session.business_id, async () => {
        // Check persisted or cached review inside locks to prevent restart bypass or race conditions
        const existingReview =
          this.fallbackReviews.get(session.id) ||
          (data.session_id ? this.fallbackReviews.get(data.session_id) : undefined) ||
          await this.findGeneratedReview(session.id);

        // Idempotency: If review already generated for same rating/language and not a variation request, return existing
        if (
          (data.variation === undefined || data.variation === 0) &&
          existingReview &&
          existingReview.rating === requestedRating &&
          existingReview.language === requestedLanguage
        ) {
          return existingReview;
        }

        // Enforce maximum regeneration limit across repeated /sessions/generate calls too (before quota deduction)
        if (existingReview && existingReview.regeneration_count >= REVIEW_CONSTANTS.MAX_REGENERATIONS) {
          throw new AppError(
            `Maximum review regenerations reached for this session (${REVIEW_CONSTANTS.MAX_REGENERATIONS} max).`,
            429,
            'MAX_REGENERATIONS_EXCEEDED'
          );
        }

        let quotaConsumed = false;
        // Enforce subscription usage limit inside the business lock to prevent concurrent bypass
        if (targetBusinessId) {
          session.business_id = targetBusinessId;
          await this.checkReviewGenerationLimit(targetBusinessId);

          const consumeRes = await entitlementService.consumeServiceQuota(targetBusinessId, 'ai_generation', 1);
          if (!consumeRes.allowed || !consumeRes.success) {
            const reason = normalizeBlockReason(consumeRes.reason || 'AI_QUOTA_EXHAUSTED');
            throw new AppError(
              entitlementService.getReasonMessage(reason),
              403,
              reason
            );
          }
          quotaConsumed = true;
        }

        try {
        // Check simulated error if requested in tests
      if (data.simulatedError) {
        if (data.simulatedError === 'timeout') {
          throw new AppError('AI provider request timed out. Please try again.', 504, 'AI_TIMEOUT');
        }
        if (data.simulatedError === 'rate_limit') {
          throw new AppError('AI provider rate limit reached. Please try again shortly.', 429, 'AI_RATE_LIMIT');
        }
        if (data.simulatedError === 'api_error') {
          throw new AppError('AI provider service error. Please try again.', 502, 'AI_SERVICE_ERROR');
        }
        if (data.simulatedError === 'malformed_response') {
          throw new AppError('Malformed response from AI provider. Please try again.', 502, 'AI_MALFORMED_RESPONSE');
        }
      }

      const language = requestedLanguage;
      const rating = requestedRating;

      const { businessName, businessCategory, reviewTone } = await this.resolveBusinessContext(session.business_id);

      const catObj = getCategoryById(businessCategory);
      const businessCategoryName = catObj?.name || businessCategory;

      // Duplicate prevention: query recent generated reviews for this business
      const recentReviews = await this.getRecentReviewsForBusiness(session.business_id, 20);

      const MAX_DUPLICATE_RETRIES = 2;
      let attempts = 0;
      let duplicatePreventionPrompt: string | undefined = undefined;
      let bestCandidate = '';
      let lowestSimilarity = 1.0;
      let generationStartTime = Date.now();
      let bestSource: 'ai' | 'fallback' = 'fallback';
      let bestDbProvider: AIProvider = this.resolvePrimaryProvider();
      let bestModel = 'template-fallback';
      let bestTokenUsage: TokenUsage | undefined = undefined;

      while (attempts <= MAX_DUPLICATE_RETRIES) {
        const candidateResult = await this.generateCandidateWithAttribution(
          {
            businessName,
            businessCategory,
            businessCategoryName,
            rating,
            language,
            tone: reviewTone,
            tags: data.tags || session.metadata?.tags,
            customerNotes: data.customer_text || session.metadata?.customer_text || session.metadata?.customer_notes,
            variation: (data.variation || 0) + attempts,
            duplicatePreventionPrompt,
          },
          { throwOnAiError: data.throwOnAiError, attemptIndex: attempts }
        );
        const candidateText = candidateResult.text;

        // Check for duplicates/high similarity
        const dupCheck = this.checkDuplicate(candidateText, recentReviews, 0.75);
        if (!dupCheck.isDuplicate || recentReviews.length === 0) {
          bestCandidate = candidateText;
          lowestSimilarity = dupCheck.maxSimilarity;
          bestSource = candidateResult.source;
          bestDbProvider = candidateResult.dbProvider;
          bestModel = candidateResult.model;
          bestTokenUsage = candidateResult.tokenUsage;
          break;
        }

        if (dupCheck.maxSimilarity < lowestSimilarity || !bestCandidate) {
          bestCandidate = candidateText;
          lowestSimilarity = dupCheck.maxSimilarity;
          bestSource = candidateResult.source;
          bestDbProvider = candidateResult.dbProvider;
          bestModel = candidateResult.model;
          bestTokenUsage = candidateResult.tokenUsage;
        }

        attempts++;
        if (attempts <= MAX_DUPLICATE_RETRIES) {
          duplicatePreventionPrompt = `A previous draft for this business had high similarity (${Math.round(dupCheck.maxSimilarity * 100)}%) with: "${dupCheck.matchedSnippet}...". You must use completely different phrasing, varied sentence openings, and distinct descriptive terms while remaining truthful to customer tags/notes.`;
        }
      }

      const generatedText = bestCandidate;
      const generationTimeMs = Date.now() - generationStartTime;
      const tokenUsage: TokenUsage = bestTokenUsage || {
        ...this.estimateTokenUsage(generatedText),
        source: bestSource,
        model: bestModel,
      };

      let review: GeneratedReview;

      if (existingReview) {
        existingReview.language = language;
        existingReview.rating = rating;
        existingReview.ai_provider = bestDbProvider;
        existingReview.model = bestModel;
        existingReview.token_usage = tokenUsage;
        existingReview.generated_text = generatedText;
        existingReview.edited_text = null;
        existingReview.final_text = generatedText;
        existingReview.regeneration_count += 1;
        existingReview.generation_time_ms = generationTimeMs;
        review = existingReview;
      } else {
        review = {
          id: `rev_${Date.now()}`,
          session_id: data.session_id || session.id,
          business_id: session.business_id,
          language,
          rating,
          ai_provider: bestDbProvider,
          model: bestModel,
          prompt_version: REVIEW_CONSTANTS.PROMPT_VERSION,
          generated_text: generatedText,
          edited_text: null,
          final_text: generatedText,
          generation_time_ms: generationTimeMs,
          token_usage: tokenUsage,
          regeneration_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        this.fallbackReviews.set(data.session_id, review);
        this.fallbackReviews.set(session.id, review);
      }

      // Preserve generation history so regenerations never destroy prior suggestions
      const historyItem = {
        variation: review.regeneration_count,
        text: generatedText,
        generated_at: new Date().toISOString(),
        provider: bestSource === 'fallback' ? 'fallback' : bestDbProvider,
        model: bestModel,
        source: bestSource,
      };
      const existingHistory = Array.isArray(session.metadata?.generation_history)
        ? session.metadata.generation_history
        : [];
      session.metadata = {
        ...(session.metadata || {}),
        generation_history: [...existingHistory, historyItem],
      };

      session.language = language;
      session.rating = rating;
      session.status = 'review_generated';
      this.fallbackSessions.set(session.id, session);

      // Save to Supabase if session exists in DB
      if (data.session_id && data.session_id !== 'guest-session' && !data.session_id.startsWith('guest-')) {
        try {
          await this.supabase
            .from('generated_reviews')
            .upsert({
              session_id: data.session_id,
              business_id: session.business_id,
              language,
              rating,
              ai_provider: bestDbProvider,
              model: bestModel,
              prompt_version: REVIEW_CONSTANTS.PROMPT_VERSION,
              generated_text: generatedText,
              edited_text: null,
              generation_time_ms: generationTimeMs,
              token_usage: tokenUsage,
              regeneration_count: review.regeneration_count,
            }, { onConflict: 'session_id' });

          await this.supabase
            .from('review_sessions')
            .update({
              language,
              rating,
              status: 'review_generated',
              metadata: session.metadata,
            })
            .eq('id', data.session_id);
        } catch {
          // Non-blocking DB save
        }
      }

        // Only record legacy usage log on genuine successful generation
        if (session.business_id && session.business_id !== 'guest-business') {
          try {
            await this.trackUsage(session.business_id, 'review_generations');
          } catch (trackErr) {
            console.warn('Failed to track usage for review generation:', trackErr);
          }
        }

        return review;
      } catch (err) {
        if (quotaConsumed && targetBusinessId) {
          try {
            await entitlementService.refundServiceQuota(targetBusinessId, 'ai_generation', 1);
          } catch (refundErr) {
            console.error('Failed to refund AI quota:', refundErr);
          }
        }
        throw err;
      }
      });
    });

    this.inFlightGenerations.set(inFlightKey, generationPromise);
    try {
      return await generationPromise;
    } finally {
      this.inFlightGenerations.delete(inFlightKey);
    }
  }

  /**
   * Update/edit review
   */
  async updateReview(sessionId: string, data: UpdateReviewRequest): Promise<GeneratedReview> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    if (session.status === 'abandoned') {
      throw new ValidationError('Cannot edit review for an abandoned session');
    }
    if (session.status === 'redirected') {
      throw new ValidationError('Cannot edit review for an already completed session');
    }
    if (!isValidStatusTransition(session.status, 'review_edited')) {
      throw new ValidationError(`Cannot transition session from ${session.status} to review_edited`);
    }

    let review = this.fallbackReviews.get(sessionId) || await this.findGeneratedReview(sessionId);
    if (!review) {
      throw new ValidationError('Cannot edit review before generating a review');
    }

    review.edited_text = data.edited_text;
    review.final_text = data.edited_text;
    review.updated_at = new Date().toISOString();
    this.fallbackReviews.set(sessionId, review);

    session.status = 'review_edited';
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('generated_reviews')
          .update({
            edited_text: data.edited_text,
          })
          .eq('session_id', sessionId);

        await this.supabase
          .from('review_sessions')
          .update({ status: 'review_edited' })
          .eq('id', sessionId);
      } catch {
        // Non-blocking DB update
      }
    }

    return review;
  }

  /**
   * Regenerate review
   */
  async regenerateReview(
    sessionId: string,
    options?: {
      rating?: number;
      language?: string;
      tags?: string[];
      customer_text?: string;
    }
  ): Promise<GeneratedReview> {
    const existingInFlight = this.inFlightRegenerations.get(sessionId);
    if (existingInFlight) {
      return existingInFlight;
    }

    const regenerationPromise = this.executeWithSessionLock(sessionId, async () => {
      const session = await this.getSession(sessionId);
      await this.validateSessionEntitlement(session);

      if (session.status === 'abandoned') {
        throw new ValidationError('Cannot regenerate review for an abandoned session');
      }
      if (session.status === 'redirected') {
        throw new ValidationError('Cannot regenerate review for an already completed session');
      }
      if (!isValidStatusTransition(session.status, 'review_generated')) {
        throw new ValidationError(`Cannot regenerate review for session in status: ${session.status}`);
      }

      if (typeof options?.rating === 'number' && options.rating >= 1 && options.rating <= 5) {
        session.rating = Math.round(options.rating);
      }
      if (options?.language) {
        session.language = options.language;
      }
      if (options?.tags !== undefined || options?.customer_text !== undefined) {
        session.metadata = {
          ...(session.metadata || {}),
          ...(options.tags !== undefined ? { tags: options.tags } : {}),
          ...(options.customer_text !== undefined ? { customer_text: options.customer_text } : {}),
        };
      }
      this.fallbackSessions.set(session.id, session);

      return this.executeWithBusinessLock(session.business_id, async () => {
      const existing = this.fallbackReviews.get(sessionId) || await this.findGeneratedReview(sessionId);
      const nextVariation = (existing?.regeneration_count || 0) + 1;
      if (nextVariation > REVIEW_CONSTANTS.MAX_REGENERATIONS) {
        throw new AppError(
          `Maximum review regenerations reached for this session (${REVIEW_CONSTANTS.MAX_REGENERATIONS} max).`,
          429,
          'MAX_REGENERATIONS_EXCEEDED'
        );
      }

      let quotaConsumed = false;
      // Enforce subscription usage limit inside the lock
      if (session.business_id && session.business_id !== 'guest-business') {
        await this.checkReviewGenerationLimit(session.business_id);

        const consumeRes = await entitlementService.consumeServiceQuota(session.business_id, 'ai_generation', 1);
        if (!consumeRes.allowed || !consumeRes.success) {
          const reason = normalizeBlockReason(consumeRes.reason || 'AI_QUOTA_EXHAUSTED');
          throw new AppError(
            entitlementService.getReasonMessage(reason),
            403,
            reason
          );
        }
        quotaConsumed = true;
      }

      try {

      const { businessName, businessCategory, reviewTone } = await this.resolveBusinessContext(session.business_id);

      const catObj = getCategoryById(businessCategory);
      const businessCategoryName = catObj?.name || businessCategory;

      // Duplicate prevention: query recent generated reviews for this business
      const recentReviews = await this.getRecentReviewsForBusiness(session.business_id, 20);

      const customerNotes = session.metadata?.customer_text || session.metadata?.customer_notes;
      const tags = session.metadata?.tags;
      const startTime = Date.now();

      const MAX_DUPLICATE_RETRIES = 2;
      let attempts = 0;
      let duplicatePreventionPrompt: string | undefined = undefined;
      let bestCandidate = '';
      let lowestSimilarity = 1.0;
      let bestSource: 'ai' | 'fallback' = 'fallback';
      let bestDbProvider: AIProvider = this.resolvePrimaryProvider();
      let bestModel = 'template-fallback';
      let bestTokenUsage: TokenUsage | undefined = undefined;

      while (attempts <= MAX_DUPLICATE_RETRIES) {
        const candidateResult = await this.generateCandidateWithAttribution(
          {
            businessName,
            businessCategory,
            businessCategoryName,
            rating: session.rating || 5,
            language: session.language || 'en',
            tone: reviewTone,
            tags,
            customerNotes,
            variation: nextVariation + attempts,
            duplicatePreventionPrompt,
          },
          { throwOnAiError: false, attemptIndex: attempts }
        );
        const candidateText = candidateResult.text;

        const dupCheck = this.checkDuplicate(candidateText, recentReviews, 0.75);
        if (!dupCheck.isDuplicate || recentReviews.length === 0) {
          bestCandidate = candidateText;
          lowestSimilarity = dupCheck.maxSimilarity;
          bestSource = candidateResult.source;
          bestDbProvider = candidateResult.dbProvider;
          bestModel = candidateResult.model;
          bestTokenUsage = candidateResult.tokenUsage;
          break;
        }

        if (dupCheck.maxSimilarity < lowestSimilarity || !bestCandidate) {
          bestCandidate = candidateText;
          lowestSimilarity = dupCheck.maxSimilarity;
          bestSource = candidateResult.source;
          bestDbProvider = candidateResult.dbProvider;
          bestModel = candidateResult.model;
          bestTokenUsage = candidateResult.tokenUsage;
        }

        attempts++;
        if (attempts <= MAX_DUPLICATE_RETRIES) {
          duplicatePreventionPrompt = `A previous draft had high similarity (${Math.round(dupCheck.maxSimilarity * 100)}%) with: "${dupCheck.matchedSnippet}...". Vary sentence structure, opening sentence, and vocabulary.`;
        }
      }

      const generatedText = bestCandidate;
      const generationTimeMs = Math.max(120, Date.now() - startTime);
      const tokenUsage: TokenUsage = bestTokenUsage || {
        ...this.estimateTokenUsage(generatedText),
        source: bestSource,
        model: bestModel,
      };

      const review: GeneratedReview = {
        id: existing?.id || `rev_${Date.now()}`,
        session_id: sessionId,
        business_id: session.business_id,
        language: session.language || 'en',
        rating: session.rating || 5,
        ai_provider: bestDbProvider,
        model: bestModel,
        prompt_version: REVIEW_CONSTANTS.PROMPT_VERSION,
        generated_text: generatedText,
        edited_text: null,
        final_text: generatedText,
        generation_time_ms: generationTimeMs,
        token_usage: tokenUsage,
        regeneration_count: nextVariation,
        created_at: existing?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      this.fallbackReviews.set(sessionId, review);

      // Preserve generation history
      const historyItem = {
        variation: nextVariation,
        text: generatedText,
        generated_at: new Date().toISOString(),
        provider: bestSource === 'fallback' ? 'fallback' : bestDbProvider,
        model: bestModel,
        source: bestSource,
      };
      const existingHistory = Array.isArray(session.metadata?.generation_history)
        ? session.metadata.generation_history
        : [];
      session.metadata = {
        ...(session.metadata || {}),
        generation_history: [...existingHistory, historyItem],
      };
      session.status = 'review_generated';
      this.fallbackSessions.set(session.id, session);

      // Persist to DB
      if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
        try {
          await this.supabase
            .from('generated_reviews')
            .upsert({
              session_id: sessionId,
              business_id: session.business_id,
              language: session.language || 'en',
              rating: session.rating || 5,
              ai_provider: bestDbProvider,
              model: bestModel,
              prompt_version: REVIEW_CONSTANTS.PROMPT_VERSION,
              generated_text: generatedText,
              edited_text: null,
              generation_time_ms: generationTimeMs,
              token_usage: review.token_usage,
              regeneration_count: nextVariation,
            }, { onConflict: 'session_id' });

          await this.supabase
            .from('review_sessions')
            .update({
              language: session.language || 'en',
              rating: session.rating || 5,
              status: 'review_generated',
              metadata: session.metadata,
            })
            .eq('id', sessionId);
        } catch {}
      }

        // Track legacy usage log on successful regeneration
        if (session.business_id && session.business_id !== 'guest-business') {
          try {
            await this.trackUsage(session.business_id, 'review_generations');
          } catch (trackErr) {
            console.warn('Failed to track usage for review regeneration:', trackErr);
          }
        }

        return review;
      } catch (err) {
        if (quotaConsumed && session.business_id && session.business_id !== 'guest-business') {
          try {
            await entitlementService.refundServiceQuota(session.business_id, 'ai_generation', 1);
          } catch (refundErr) {
            console.error('Failed to refund AI quota:', refundErr);
          }
        }
        throw err;
      }
      });
    });

    this.inFlightRegenerations.set(sessionId, regenerationPromise);
    try {
      return await regenerationPromise;
    } finally {
      this.inFlightRegenerations.delete(sessionId);
    }
  }

  /**
   * Complete review (redirect to Google)
   */
  async completeReview(sessionId: string): Promise<{ redirect_url: string }> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    const isSyntheticDemoSession =
      !session.business_id ||
      session.business_id === 'guest-business' ||
      session.business_id === 'test-business' ||
      !session.id ||
      session.id === 'guest-session' ||
      session.id.startsWith('guest-');

    if (isSyntheticDemoSession) {
      throw new AppError(
        'External Google review submission is disabled for synthetic demo or guest sessions.',
        403,
        'DEMO_EXTERNAL_SUBMISSION_DISABLED'
      );
    }

    // Resolve target redirect URL without leaking another customer's URL
    let redirectUrl = 'https://search.google.com/local/writereview';
    try {
      if (session.qr_code_id && session.qr_code_id !== 'test-qr-code') {
        const { data: qr } = await this.supabase
          .from('qr_codes')
          .select('design')
          .eq('id', session.qr_code_id)
          .maybeSingle();

        if (qr?.design?.google_review_url) {
          redirectUrl = qr.design.google_review_url;
        }
      }

      if (redirectUrl === 'https://search.google.com/local/writereview' && session.business_id) {
        const { data: business } = await this.supabase
          .from('businesses')
          .select('google_review_url')
          .eq('id', session.business_id)
          .maybeSingle();

        if (business?.google_review_url) {
          redirectUrl = business.google_review_url;
        }
      }
    } catch {
      // Use fallback URL
    }

    // Idempotency: if already redirected, safely return redirect URL without re-writing state
    if (session.status === 'redirected') {
      return { redirect_url: redirectUrl };
    }

    if (session.status === 'abandoned') {
      throw new ValidationError('Cannot complete an abandoned session');
    }

    // State machine check: cannot complete review before selecting rating
    if (session.status === 'started' || session.status === 'language_selected') {
      throw new ValidationError('Cannot complete review before selecting rating');
    }

    // Rating >= 4: require valid generated or edited review
    if (session.rating >= 4) {
      const review = this.fallbackReviews.get(session.id) || await this.findGeneratedReview(session.id);
      if (!review || (!review.final_text && !review.generated_text)) {
        throw new ValidationError('Cannot redirect to Google before a valid review is generated');
      }
    }

    // Rating <= 3: customer must either submit private feedback or skip it
    if (session.rating <= 3) {
      const hasFeedback = session.status === 'private_feedback_submitted' || session.metadata?.feedback_submitted_at;
      const hasSkipped = !!session.metadata?.feedback_skipped_at;
      if (!hasFeedback && !hasSkipped) {
        session.metadata = {
          ...(session.metadata || {}),
          feedback_skipped_at: new Date().toISOString(),
        };
      }
    }

    session.status = 'redirected';
    session.completed_at = session.completed_at || new Date().toISOString();
    session.metadata = {
      ...(session.metadata || {}),
      google_redirected_at: session.metadata?.google_redirected_at || new Date().toISOString(),
    };
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({
            status: 'redirected',
            completed_at: new Date().toISOString(),
            metadata: session.metadata,
          })
          .eq('id', sessionId);
      } catch {
        // Non-blocking update
      }
    }

    return { redirect_url: redirectUrl };
  }

  /**
   * Submit private feedback for 1-3 star ratings
   */
  async submitPrivateFeedback(
    sessionId: string,
    feedbackText: string,
    rating?: number
  ): Promise<{ success: boolean; message: string }> {
    if (!feedbackText || !feedbackText.trim()) {
      throw new ValidationError('Feedback text is required');
    }

    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);

    // Idempotency: debounce rapid duplicate clicks or multiple submissions within 10s
    const isDuplicate = session.status === 'private_feedback_submitted' &&
      (session.metadata?.feedback_text === feedbackText.trim() ||
       (session.metadata?.feedback_submitted_at && Date.now() - new Date(session.metadata.feedback_submitted_at).getTime() < 10000));

    if (isDuplicate) {
      return {
        success: true,
        message: 'Thank you for your feedback. We appreciate your input!',
      };
    }

    if (session.status === 'abandoned') {
      throw new ValidationError('Cannot submit feedback for an abandoned session');
    }

    if (!isValidStatusTransition(session.status, 'private_feedback_submitted')) {
      throw new ValidationError(`Cannot submit feedback for session in status: ${session.status}`);
    }

    const resolvedRating = rating ? Math.max(1, Math.min(5, Number(rating))) : (session.rating || 3);
    session.rating = resolvedRating;
    session.status = 'private_feedback_submitted';
    session.completed_at = new Date().toISOString();
    session.metadata = {
      ...(session.metadata || {}),
      rating: resolvedRating,
      feedback_text: feedbackText.trim(),
      is_private_feedback: true,
      feedback_submitted_at: new Date().toISOString(),
    };
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      try {
        await this.supabase
          .from('review_sessions')
          .update({
            rating: resolvedRating,
            status: 'private_feedback_submitted',
            completed_at: new Date().toISOString(),
            metadata: session.metadata,
          })
          .eq('id', sessionId);
      } catch (err) {
        console.error('Failed to update session with private feedback:', err);
      }
    }

    // Persist into pilot_feedback table if business_id is known
    try {
      if (session.business_id && session.business_id !== 'guest-business') {
        const { data: b } = await this.supabase
          .from('businesses')
          .select('owner_id')
          .eq('id', session.business_id)
          .maybeSingle();

        if (b?.owner_id) {
          await this.supabase.from('pilot_feedback').insert({
            business_id: session.business_id,
            user_id: b.owner_id,
            rating: rating || session.rating || 3,
            category: 'overall',
            feedback_text: feedbackText.trim(),
            metadata: { session_id: sessionId, qr_code_id: session.qr_code_id },
            created_at: new Date().toISOString(),
          });
        }
      }
    } catch (fbErr) {
      console.error('Failed to insert into pilot_feedback:', fbErr);
    }

    return {
      success: true,
      message: 'Thank you for your feedback. We appreciate your input!',
    };
  }

  /**
   * Abandon review session
   */
  async abandonSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);

    if (session.status === 'redirected' || session.status === 'abandoned') {
      throw new ValidationError('Session already completed or abandoned');
    }

    session.status = 'abandoned';
    session.abandoned_at = new Date().toISOString();
    this.fallbackSessions.set(session.id, session);

    if (sessionId && sessionId !== 'guest-session' && !sessionId.startsWith('guest-')) {
      await this.supabase
        .from('review_sessions')
        .update({
          status: 'abandoned',
          abandoned_at: new Date().toISOString(),
        })
        .eq('id', sessionId);
    }
  }

  /**
   * Get review flow step for frontend
   */
  async getFlowStep(sessionId: string): Promise<ReviewFlowStep> {
    const session = await this.getSession(sessionId);
    await this.validateSessionEntitlement(session);
    let review: GeneratedReview | undefined;

    if (['review_generated', 'review_edited', 'redirected'].includes(session.status)) {
      const { data } = await this.supabase
        .from('generated_reviews')
        .select('*')
        .eq('session_id', sessionId)
        .single();
      review = data;
    }

    return {
      step: this.getStepFromStatus(session.status),
      session,
      review,
    };
  }

  /**
   * Map session status to flow step
   */
  private getStepFromStatus(status: SessionStatus): ReviewFlowStep['step'] {
    switch (status) {
      case 'started':
      case 'language_selected':
        return 'language';
      case 'rating_selected':
        return 'rating';
      case 'review_generated':
        return 'review';
      case 'review_edited':
      case 'redirected':
        return 'redirect';
      case 'abandoned':
      case 'private_feedback_submitted':
        return 'redirect'; // Show redirect page with abandonment message
      default:
        return 'language';
    }
  }

  /**
   * Check review generation limit for business using Central Entitlement Service
   * Enforces multi-condition expiry (time, QR quota, AI quota) with NO monthly reset
   */
  private async checkReviewGenerationLimit(businessId: string): Promise<void> {
    const check = await entitlementService.canUseService(businessId, 'ai_generation');
    if (!check.allowed) {
      const reason = normalizeBlockReason(check.reason);
      throw new AppError(
        check.message || entitlementService.getReasonMessage(reason),
        403,
        reason
      );
    }
  }

  /**
   * Estimate token usage from text
   */
  private estimateTokenUsage(text: string): { prompt_tokens: number; completion_tokens: number; total_tokens: number } {
    // Rough estimation: 1 token ≈ 4 characters for English
    const completionTokens = Math.ceil(text.length / 4);
    const promptTokens = 200; // Estimated prompt size
    return {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    };
  }

  /**
   * Track usage for billing
   */
  private async trackUsage(businessId: string, metric: string): Promise<void> {
    // Record into legacy usage_logs for reporting compatibility if active subscription exists
    try {
      const { data: subscription } = await this.supabase
        .from('subscriptions')
        .select('id')
        .eq('business_id', businessId)
        .in('status', ['active', 'trialing'])
        .maybeSingle();

      if (subscription) {
        await this.supabase.rpc('track_usage', {
          p_subscription_id: subscription.id,
          p_metric: metric,
          p_count: 1,
        });
      }
    } catch {
      // Legacy reporting fallback
    }
  }
}