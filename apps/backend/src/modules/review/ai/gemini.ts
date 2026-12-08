/**
 * Gemini Provider
 * ReviewAI SaaS Platform
 * Google Gemini implementation for review generation
 */

import { AIProvider, AIProviderConfig, ReviewGenerationInput, ReviewGenerationOutput, TokenUsage } from '../types';
import { ReviewAIProvider } from './factory';
import { buildReviewPrompt, getReviewSystemPrompt } from './prompts';
import {
  FreeQuotaProtector,
  ProviderCircuitBreaker,
  postJsonWithResilience,
} from './resilience';

export class GeminiProvider implements ReviewAIProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseURL: string;
  private readonly timeoutMs: number;
  private readonly circuitBreaker: ProviderCircuitBreaker;
  private readonly quotaProtector: FreeQuotaProtector;

  constructor(config: AIProviderConfig) {
    this.apiKey = (config.apiKey || '').trim();
    this.model = (config.model || 'gemini-3.5-flash-lite').trim().replace(/^models\//, '');
    this.baseURL = (config.baseURL || 'https://generativelanguage.googleapis.com/v1beta').trim().replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.circuitBreaker = new ProviderCircuitBreaker();
    this.quotaProtector = new FreeQuotaProtector(
      config.freeRpmLimit ?? 12,
      config.freeRpdLimit ?? 200
    );
  }

  isAvailable(): boolean {
    return Boolean(this.apiKey) && !this.circuitBreaker.isOpen() && this.quotaProtector.canConsume();
  }

  getModel(): string {
    return this.model;
  }

  getQuotaSnapshot() {
    return this.quotaProtector.getSnapshot();
  }

  async generateReview(input: ReviewGenerationInput): Promise<ReviewGenerationOutput> {
    const startTime = Date.now();
    const prompt = buildReviewPrompt(input);
    const systemPrompt = getReviewSystemPrompt(input.tone || 'friendly');

    const payload = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: `${systemPrompt}\n\n${prompt}` },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        topP: 0.9,
        topK: 40,
        maxOutputTokens: 500,
      },
    });

    const response = await postJsonWithResilience(
      `${this.baseURL}/models/${this.model}:generateContent`,
      {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      payload,
      {
        providerLabel: 'Gemini',
        apiKey: this.apiKey,
        timeoutMs: this.timeoutMs,
        maxRetries: 2,
      },
      this.circuitBreaker,
      this.quotaProtector
    );

    const data = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    const generationTimeMs = Date.now() - startTime;

    const tokenUsage: TokenUsage | undefined = data.usageMetadata ? {
      prompt_tokens: data.usageMetadata.promptTokenCount,
      completion_tokens: data.usageMetadata.candidatesTokenCount,
      total_tokens: data.usageMetadata.totalTokenCount,
      source: 'ai',
      model: this.model,
    } : undefined;

    return {
      text,
      tokenUsage,
      generationTimeMs,
      provider: 'gemini',
      model: this.model,
    };
  }

  getProviderName(): AIProvider {
    return 'gemini';
  }
}
