/**
 * Secure Gemini Production Diagnostic Service
 * Super Admin-only, feature-flagged, globally rate-limited synthetic check.
 * Executes a single direct generateContent request with zero retries,
 * zero template fallback, zero DB mutations, and strict secret redaction.
 */

import { AppError, RateLimitError } from '../../shared/exceptions';
import { logger } from '../../shared/logger';
import { sanitizeSecretText } from '../review/ai/resilience';

export const FIXED_GEMINI_DIAGNOSTIC_PROMPT = 'Reply with OK only.';
export const GEMINI_DIAGNOSTIC_COOLDOWN_MS = 10 * 60 * 1000;
const OFFICIAL_GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DIAGNOSTIC_TIMEOUT_MS = 15_000;

export interface GeminiDiagnosticErrorDetails {
  code: number | string | null;
  status: string;
  message: string;
}

export interface GeminiDiagnosticResult {
  provider: 'gemini';
  resolved_model: string;
  endpoint_origin: string;
  http_status: number | null;
  generation_success: boolean;
  fallback_used: false;
  retries_attempted: 0;
  latency_ms: number;
  response_preview: string | null;
  token_usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  } | null;
  error: GeminiDiagnosticErrorDetails | null;
  checked_at: string;
}

export class GeminiDiagnosticService {
  private lastAttemptAt: number | null = null;
  private inFlight = false;

  constructor(
    private readonly nowFn: () => number = () => Date.now(),
    private readonly cooldownMs: number = GEMINI_DIAGNOSTIC_COOLDOWN_MS
  ) {}

  isEnabled(): boolean {
    return process.env.ENABLE_GEMINI_DIAGNOSTIC?.trim().toLowerCase() === 'true';
  }

  /**
   * Resets the global in-memory cooldown state (intended strictly for isolated unit tests).
   */
  resetCooldownForTests(): void {
    this.lastAttemptAt = null;
    this.inFlight = false;
  }

  private resolveModel(): string {
    const rawModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    return rawModel.trim().replace(/^models\//, '') || DEFAULT_GEMINI_MODEL;
  }

  private resolveOfficialBaseUrl(): string {
    const configured = (process.env.GEMINI_BASE_URL || DEFAULT_GEMINI_BASE_URL).trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(configured);
      if (parsed.origin !== OFFICIAL_GEMINI_ORIGIN) {
        throw new AppError(
          'Configured Gemini base URL must match the official Google Generative Language API origin.',
          500,
          'INVALID_GEMINI_ENDPOINT'
        );
      }
      return configured;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        'Configured Gemini base URL is invalid.',
        500,
        'INVALID_GEMINI_ENDPOINT'
      );
    }
  }

  async runDiagnostic(adminUserId: string): Promise<GeminiDiagnosticResult> {
    if (!this.isEnabled()) {
      throw new AppError(
        'Gemini diagnostic endpoint is disabled. Set ENABLE_GEMINI_DIAGNOSTIC=true temporarily to enable.',
        403,
        'DIAGNOSTIC_DISABLED'
      );
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new AppError(
        'GEMINI_API_KEY is not configured on the server.',
        503,
        'GEMINI_NOT_CONFIGURED'
      );
    }

    const resolvedModel = this.resolveModel();
    const baseURL = this.resolveOfficialBaseUrl();
    const now = this.nowFn();

    if (this.inFlight) {
      const retryAfter = Math.ceil(this.cooldownMs / 1000);
      throw new RateLimitError(
        'A Gemini diagnostic request is already in progress. Only one request is allowed per 10 minutes globally.',
        retryAfter
      );
    }

    if (this.lastAttemptAt !== null) {
      const elapsedMs = now - this.lastAttemptAt;
      if (elapsedMs < this.cooldownMs) {
        const retryAfter = Math.max(1, Math.ceil((this.cooldownMs - elapsedMs) / 1000));
        throw new RateLimitError(
          `Gemini diagnostic rate limit active. Try again in ${retryAfter} seconds (max 1 request per 10 minutes globally).`,
          retryAfter
        );
      }
    }

    // Reserve global slot synchronously before awaiting network I/O
    this.lastAttemptAt = now;
    this.inFlight = true;

    const startTime = this.nowFn();
    const checkedAt = new Date(startTime).toISOString();
    const requestUrl = `${baseURL}/models/${encodeURIComponent(resolvedModel)}:generateContent`;

    try {
      const payload = JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: FIXED_GEMINI_DIAGNOSTIC_PROMPT }],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 16,
        },
      });

      const response = await fetch(requestUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: payload,
        signal: AbortSignal.timeout(DIAGNOSTIC_TIMEOUT_MS),
      });

      const latencyMs = Math.max(0, this.nowFn() - startTime);

      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as {
          error?: { code?: number | string; status?: string; message?: string };
        };
        const rawMessage = errorBody.error?.message || response.statusText || 'Gemini API request failed';
        const sanitizedMessage = sanitizeSecretText(rawMessage, apiKey);
        const errorStatus = sanitizeSecretText(errorBody.error?.status || `HTTP_${response.status}`, apiKey);

        logger.warn(
          {
            admin_user_id: adminUserId,
            resolved_model: resolvedModel,
            http_status: response.status,
            generation_success: false,
            latency_ms: latencyMs,
            error_status: errorStatus,
          },
          'Gemini diagnostic completed with non-2xx upstream response'
        );

        return {
          provider: 'gemini',
          resolved_model: resolvedModel,
          endpoint_origin: OFFICIAL_GEMINI_ORIGIN,
          http_status: response.status,
          generation_success: false,
          fallback_used: false,
          retries_attempted: 0,
          latency_ms: latencyMs,
          response_preview: null,
          token_usage: null,
          error: {
            code: errorBody.error?.code ?? response.status,
            status: errorStatus,
            message: sanitizedMessage,
          },
          checked_at: checkedAt,
        };
      }

      const data = (await response.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
        promptFeedback?: { blockReason?: string };
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };

      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      const sanitizedPreview = rawText ? sanitizeSecretText(rawText.slice(0, 120), apiKey) : null;
      const generationSuccess = Boolean(rawText);
      const blockReason = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason;

      const tokenUsage = data.usageMetadata
        ? {
            prompt_tokens: Number(data.usageMetadata.promptTokenCount ?? 0),
            completion_tokens: Number(data.usageMetadata.candidatesTokenCount ?? 0),
            total_tokens: Number(data.usageMetadata.totalTokenCount ?? 0),
          }
        : null;

      logger.info(
        {
          admin_user_id: adminUserId,
          resolved_model: resolvedModel,
          http_status: response.status,
          generation_success: generationSuccess,
          latency_ms: latencyMs,
        },
        'Gemini diagnostic completed'
      );

      return {
        provider: 'gemini',
        resolved_model: resolvedModel,
        endpoint_origin: OFFICIAL_GEMINI_ORIGIN,
        http_status: response.status,
        generation_success: generationSuccess,
        fallback_used: false,
        retries_attempted: 0,
        latency_ms: latencyMs,
        response_preview: sanitizedPreview,
        token_usage: tokenUsage,
        error: generationSuccess
          ? null
          : {
              code: response.status,
              status: blockReason ? sanitizeSecretText(blockReason, apiKey) : 'EMPTY_RESPONSE',
              message: 'Gemini returned HTTP 200 without generated text.',
            },
        checked_at: checkedAt,
      };
    } catch (err: any) {
      const latencyMs = Math.max(0, this.nowFn() - startTime);
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const sanitizedMessage = sanitizeSecretText(err?.message || 'Unknown network error', apiKey);

      logger.warn(
        {
          admin_user_id: adminUserId,
          resolved_model: resolvedModel,
          http_status: null,
          generation_success: false,
          latency_ms: latencyMs,
          error_status: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        },
        'Gemini diagnostic network failure'
      );

      return {
        provider: 'gemini',
        resolved_model: resolvedModel,
        endpoint_origin: OFFICIAL_GEMINI_ORIGIN,
        http_status: null,
        generation_success: false,
        fallback_used: false,
        retries_attempted: 0,
        latency_ms: latencyMs,
        response_preview: null,
        token_usage: null,
        error: {
          code: null,
          status: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
          message: sanitizedMessage,
        },
        checked_at: checkedAt,
      };
    } finally {
      this.inFlight = false;
    }
  }
}

export const geminiDiagnosticService = new GeminiDiagnosticService();
