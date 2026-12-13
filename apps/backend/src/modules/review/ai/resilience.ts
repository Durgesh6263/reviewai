/**
 * Shared AI Provider Resilience Utilities
 * Provides error secret redaction, free-quota protection, circuit breaking,
 * bounded retries, and request timeouts across AI providers.
 */

export interface ProviderResilienceConfig {
  providerLabel: string;
  apiKey: string;
  timeoutMs?: number;
  maxRetries?: number;
  freeRpmLimit?: number;
  freeRpdLimit?: number;
  failureThreshold?: number;
  transientCooldownMs?: number;
  blockingCooldownMs?: number;
}

export class ProviderResilienceError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly isCircuitOpen: boolean = false,
    public readonly isQuotaProtected: boolean = false
  ) {
    super(message);
    this.name = 'ProviderResilienceError';
  }
}

/**
 * Strips known secret tokens and common API key patterns from error strings.
 */
export function sanitizeSecretText(text: string, apiKey?: string): string {
  let clean = text || '';
  if (apiKey) {
    clean = clean.split(apiKey).join('[REDACTED]');
  }
  clean = clean.replace(/\b(AIza[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,})\b/g, '[REDACTED]');
  clean = clean.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
  clean = clean.replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
  return clean;
}

/**
 * In-memory per-provider circuit breaker to skip failing/blocked providers fast.
 */
export class ProviderCircuitBreaker {
  private consecutiveFailures = 0;
  private openedUntil = 0;
  private lastReason = '';

  constructor(
    private readonly failureThreshold = 3,
    private readonly transientCooldownMs = 60_000,
    private readonly blockingCooldownMs = 300_000
  ) {}

  isOpen(now = Date.now()): boolean {
    if (this.openedUntil === 0) return false;
    return now < this.openedUntil;
  }

  getLastReason(): string {
    return this.lastReason;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedUntil = 0;
    this.lastReason = '';
  }

  recordFailure(reason: string, statusCode?: number, immediateTrip = false): void {
    this.consecutiveFailures += 1;
    this.lastReason = reason;
    const isPermanentBlock = statusCode === 401 || statusCode === 403 || statusCode === 404 || immediateTrip;

    if (isPermanentBlock) {
      this.openedUntil = Date.now() + this.blockingCooldownMs;
      return;
    }

    if (this.consecutiveFailures >= this.failureThreshold) {
      this.openedUntil = Date.now() + this.transientCooldownMs;
    }
  }
}

/**
 * Sliding-window free-tier request cap protector.
 * Rejects calls locally before hitting paid/over-limit API thresholds.
 */
export class FreeQuotaProtector {
  private readonly minuteTimestamps: number[] = [];
  private readonly dayTimestamps: number[] = [];

  constructor(
    private readonly maxRpm: number,
    private readonly maxRpd: number
  ) {}

  private prune(now: number): void {
    const minuteCutoff = now - 60_000;
    const dayCutoff = now - 86_400_000;
    while (this.minuteTimestamps.length > 0 && this.minuteTimestamps[0] <= minuteCutoff) {
      this.minuteTimestamps.shift();
    }
    while (this.dayTimestamps.length > 0 && this.dayTimestamps[0] <= dayCutoff) {
      this.dayTimestamps.shift();
    }
  }

  canConsume(now = Date.now()): boolean {
    this.prune(now);
    return this.minuteTimestamps.length < this.maxRpm && this.dayTimestamps.length < this.maxRpd;
  }

  tryConsume(now = Date.now()): boolean {
    if (!this.canConsume(now)) return false;
    this.minuteTimestamps.push(now);
    this.dayTimestamps.push(now);
    return true;
  }

  getSnapshot(now = Date.now()): { rpmUsed: number; rpmLimit: number; rpdUsed: number; rpdLimit: number } {
    this.prune(now);
    return {
      rpmUsed: this.minuteTimestamps.length,
      rpmLimit: this.maxRpm,
      rpdUsed: this.dayTimestamps.length,
      rpdLimit: this.maxRpd,
    };
  }
}

const TRANSIENT_STATUS_CODES = new Set([429, 502, 503, 504]);
const MAX_RETRY_DELAY_MS = 4000;

function computeRetryDelayMs(attempt: number, retryAfterHeader: string | null): { delayMs: number; exceedCap: boolean } {
  if (retryAfterHeader) {
    const parsedSeconds = Number(retryAfterHeader);
    if (Number.isFinite(parsedSeconds) && parsedSeconds >= 0) {
      const ms = Math.round(parsedSeconds * 1000);
      return { delayMs: Math.min(ms, MAX_RETRY_DELAY_MS), exceedCap: ms > 5000 };
    }
  }
  const baseMs = 500 * Math.pow(2, attempt);
  const jitterMs = Math.floor(Math.random() * 250);
  return { delayMs: Math.min(baseMs + jitterMs, MAX_RETRY_DELAY_MS), exceedCap: false };
}

/**
 * Executes a JSON POST request with free-quota checks, circuit breaker, timeout,
 * bounded transient retries, and sanitized error messages.
 */
export async function postJsonWithResilience(
  url: string,
  headers: Record<string, string>,
  body: string,
  config: ProviderResilienceConfig,
  circuitBreaker: ProviderCircuitBreaker,
  quotaProtector: FreeQuotaProtector
): Promise<Response> {
  const timeoutMs = config.timeoutMs ?? 15_000;
  const maxRetries = config.maxRetries ?? 2;

  if (!config.apiKey) {
    throw new ProviderResilienceError(`${config.providerLabel} API key is not configured`, undefined, true, false);
  }

  if (circuitBreaker.isOpen()) {
    throw new ProviderResilienceError(
      `${config.providerLabel} circuit breaker is open (${circuitBreaker.getLastReason() || 'cooldown active'})`,
      undefined,
      true,
      false
    );
  }

  if (!quotaProtector.tryConsume()) {
    throw new ProviderResilienceError(
      `${config.providerLabel} free-tier quota guard reached`,
      429,
      false,
      true
    );
  }

  let lastError: ProviderResilienceError | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const sanitizedMsg = sanitizeSecretText((err as Error).message || 'Unknown request error', config.apiKey);
      const wrapped = new ProviderResilienceError(`${config.providerLabel} request error: ${sanitizedMsg}`);
      lastError = wrapped;

      if (attempt === maxRetries) {
        circuitBreaker.recordFailure(wrapped.message);
        throw wrapped;
      }

      const { delayMs } = computeRetryDelayMs(attempt, null);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }

    if (response.ok) {
      circuitBreaker.recordSuccess();
      return response;
    }

    const errorBody = await response.json().catch(() => ({})) as {
      error?: { code?: number | string; status?: string; message?: string };
    };
    const apiStatus = errorBody.error?.status ? ` ${errorBody.error.status}` : '';
    const apiMessage = sanitizeSecretText(errorBody.error?.message || response.statusText || 'Error', config.apiKey);
    const errMsg = `${config.providerLabel} API error: ${response.status}${apiStatus} - ${apiMessage}`;
    const error = new ProviderResilienceError(errMsg, response.status);

    const isLocationOrPermanentBlock =
      response.status === 400 &&
      (apiMessage.toLowerCase().includes('location is not supported') || errorBody.error?.status === 'FAILED_PRECONDITION');

    if (!TRANSIENT_STATUS_CODES.has(response.status)) {
      circuitBreaker.recordFailure(errMsg, response.status, isLocationOrPermanentBlock);
      throw error;
    }

    const { delayMs, exceedCap } = computeRetryDelayMs(attempt, response.headers.get('retry-after'));
    if (exceedCap || attempt === maxRetries) {
      circuitBreaker.recordFailure(errMsg, response.status, response.status === 429 && exceedCap);
      throw error;
    }

    lastError = error;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  circuitBreaker.recordFailure(lastError?.message || `${config.providerLabel} retries exhausted`);
  throw lastError || new ProviderResilienceError(`${config.providerLabel} retries exhausted`);
}
