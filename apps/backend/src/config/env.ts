/**
 * Production Environment Configuration & Validation
 * ReviewAI SaaS Platform
 * 
 * Validates required environment variables on startup.
 * Prevents server from starting with missing secrets or invalid configurations.
 * NEVER prints secret values in error logs or exceptions.
 */

import { z } from 'zod';
import { logger } from '../shared/logger';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  API_PREFIX: z.string().default('/api/v1'),
  
  // Supabase Configuration
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid HTTPS URL'),
  SUPABASE_ANON_KEY: z.string().min(10, 'SUPABASE_ANON_KEY must be provided'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10, 'SUPABASE_SERVICE_ROLE_KEY must be provided'),

  // JWT Secrets (must be strong in production)
  JWT_SECRET: z.string().min(1, 'JWT_SECRET must be provided'),
  JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET must be provided'),

  // URLs & CORS
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  ALLOWED_ORIGINS: z.string().optional(),

  // AI Providers (at least one key recommended)
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  GEMINI_BASE_URL: z.string().optional(),
  DEFAULT_AI_PROVIDER: z.enum(['openai', 'gemini']).default('gemini'),
  GEMINI_FREE_RPM_LIMIT: z.coerce.number().int().min(1).optional(),
  GEMINI_FREE_RPD_LIMIT: z.coerce.number().int().min(1).optional(),
  ENABLE_GEMINI_DIAGNOSTIC: z.string().default('false'),

  // Billing (Razorpay active; legacy Stripe disabled by default)
  FEATURE_STRIPE_BILLING: z.string().default('false'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  // Email (optional in dev)
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('Review Pilot <noreply@review-pilot.store>'),
  EMAIL_FROM_NAME: z.string().optional(),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(900000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(1000),

  // Observability
  LOG_LEVEL: z.string().default('info'),
  LOG_FORMAT: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnvironment(): EnvConfig {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errorDetails = result.error.errors.map(err => {
      const field = err.path.join('.');
      return `  - ${field}: ${err.message}`;
    }).join('\n');

    console.error('\n======================================================');
    console.error('FATAL: Environment validation failed on startup:');
    console.error(errorDetails);
    console.error('======================================================\n');

    throw new Error('Environment validation failed. Check your environment variables.');
  }

  const env = result.data;

  // Additional strict checks for production
  if (env.NODE_ENV === 'production') {
    const productionErrors: string[] = [];

    if (env.JWT_SECRET.length < 32) {
      productionErrors.push('  - JWT_SECRET must be at least 32 characters long in production.');
    }
    if (env.JWT_REFRESH_SECRET.length < 32) {
      productionErrors.push('  - JWT_REFRESH_SECRET must be at least 32 characters long in production.');
    }
    if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
      productionErrors.push('  - At least one AI provider key (OPENAI_API_KEY or GEMINI_API_KEY) must be set in production.');
    }

    const insecureRazorpayDefaults = new Set([
      'rzp_test_reviewai_dev',
      'rzp_secret_reviewai_dev_123',
      'rzp_whsec_reviewai_dev_123',
    ]);
    if (!env.RAZORPAY_KEY_ID?.trim() || insecureRazorpayDefaults.has(env.RAZORPAY_KEY_ID.trim())) {
      productionErrors.push('  - RAZORPAY_KEY_ID must be set to a valid non-default credential in production.');
    } else if (env.RAZORPAY_KEY_ID.trim().startsWith('rzp_test_')) {
      logger.warn('Warning: RAZORPAY_KEY_ID starts with rzp_test_ in production mode.');
    }
    if (!env.RAZORPAY_KEY_SECRET?.trim() || insecureRazorpayDefaults.has(env.RAZORPAY_KEY_SECRET.trim())) {
      productionErrors.push('  - RAZORPAY_KEY_SECRET must be set to a valid non-default secret in production.');
    }
    if (!env.RAZORPAY_WEBHOOK_SECRET?.trim() || insecureRazorpayDefaults.has(env.RAZORPAY_WEBHOOK_SECRET.trim())) {
      productionErrors.push('  - RAZORPAY_WEBHOOK_SECRET must be set to a valid non-default secret in production.');
    }

    if (env.FRONTEND_URL.includes('localhost')) {
      logger.warn('Warning: FRONTEND_URL is set to localhost in production mode.');
    }

    if (productionErrors.length > 0) {
      console.error('\n======================================================');
      console.error('FATAL: Production Security Checks Failed:');
      console.error(productionErrors.join('\n'));
      console.error('======================================================\n');
      throw new Error('Production environment validation failed. Refusing to start.');
    }
  }

  return env;
}

export const env = validateEnvironment();
