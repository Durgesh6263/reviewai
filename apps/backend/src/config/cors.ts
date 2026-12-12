/**
 * CORS Security Policy & Middleware
 * Review Pilot (ReviewAI)
 *
 * Restricts browser cross-origin access to explicitly approved origins in production,
 * disables credentials (auth uses Bearer tokens, not cookies), and preserves
 * requests without an Origin header (webhooks, server-to-server, CLI/probes).
 */

import { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { logger } from '../shared/logger';

export const APPROVED_PRODUCTION_ORIGINS = [
  'https://www.review-pilot.store',
  'https://review-pilot.store',
] as const;

export const DEFAULT_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
] as const;

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface CorsResolutionOptions {
  nodeEnv?: string;
  allowedOriginsEnv?: string;
  frontendUrl?: string;
}

/**
 * Normalizes and validates an HTTP(S) origin string (`scheme://host[:port]`).
 * Returns null for wildcards, `'null'`, trailing slashes, paths, credentials, or disallowed production schemes/hosts.
 */
export function normalizeOrigin(raw: string, isProduction: boolean): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  if (trimmed.endsWith('/')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return null;
  }

  if (isProduction) {
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
      return null;
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  return parsed.origin;
}

/**
 * Builds the exact allowed browser origin set for the current environment.
 * Wildcards, null origins, and localhost entries are stripped in production.
 */
export function resolveAllowedOrigins(options: CorsResolutionOptions): {
  origins: Set<string>;
  warnings: string[];
} {
  const isProduction = (options.nodeEnv || 'development') === 'production';
  const warnings: string[] = [];
  const origins = new Set<string>();

  if (options.allowedOriginsEnv && options.allowedOriginsEnv.trim().length > 0) {
    for (const entry of options.allowedOriginsEnv.split(',')) {
      const candidate = entry.trim();
      if (!candidate) continue;
      const normalized = normalizeOrigin(candidate, isProduction);
      if (normalized) {
        origins.add(normalized);
      } else {
        warnings.push(`Ignored invalid or disallowed CORS origin entry: '${candidate}'`);
      }
    }
  }

  if (origins.size === 0) {
    if (isProduction) {
      for (const prodOrigin of APPROVED_PRODUCTION_ORIGINS) {
        origins.add(prodOrigin);
      }
    } else {
      for (const devOrigin of DEFAULT_DEV_ORIGINS) {
        origins.add(devOrigin);
      }
      if (options.frontendUrl) {
        const normalizedFrontend = normalizeOrigin(options.frontendUrl, false);
        if (normalizedFrontend) {
          origins.add(normalizedFrontend);
        }
      }
    }
  } else if (isProduction) {
    // Ensure explicitly approved production domains are validated strictly
    if (options.frontendUrl) {
      const normalizedFrontend = normalizeOrigin(options.frontendUrl, true);
      if (normalizedFrontend) {
        origins.add(normalizedFrontend);
      }
    }
  }

  return { origins, warnings };
}

export function createCorsMiddleware(options: CorsResolutionOptions) {
  const isProduction = (options.nodeEnv || 'development') === 'production';
  const { origins, warnings } = resolveAllowedOrigins(options);

  for (const warning of warnings) {
    logger.warn({ environment: options.nodeEnv || 'development' }, warning);
  }

  const baseCors = cors({
    origin: true,
    // Authentication uses Authorization: Bearer JWT headers and JSON refresh tokens, never cookies
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-ID'],
    optionsSuccessStatus: 204,
    maxAge: 86400,
  });

  return (req: Request, res: Response, next: NextFunction): void => {
    res.vary('Origin');

    const rawOriginHeader = req.headers.origin;
    if (rawOriginHeader === undefined) {
      // Preserve non-browser server-to-server requests, webhooks (Razorpay), and CLI/health probes
      next();
      return;
    }

    const rawOrigin = Array.isArray(rawOriginHeader) ? rawOriginHeader[0] : rawOriginHeader;
    const normalized = normalizeOrigin(rawOrigin, isProduction);

    if (!normalized || !origins.has(normalized)) {
      logger.warn(
        { origin: rawOrigin, path: req.path, method: req.method },
        'Rejected request from untrusted CORS origin'
      );
      res.status(403).json({
        success: false,
        error: 'Origin not allowed by CORS policy',
        code: 'CORS_FORBIDDEN',
      });
      return;
    }

    baseCors(req, res, next);
  };
}
