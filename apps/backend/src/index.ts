/**
 * ReviewAI Backend Entry Point
 * Express.js application with all modules integrated
 */

import 'dotenv/config';
import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';

import { AppError, errorHandler } from './shared/exceptions';
import { createAuthMiddleware, AuthMiddleware } from './modules/auth/middleware';
import { TokenPayload } from './modules/auth/types';
import { supabaseAdmin, checkSupabaseHealth } from './config/supabase';
import { logger, getRequestLogger } from './shared/logger';
import { requestIdMiddleware, requestLoggingMiddleware } from './shared/middleware/requestId';
import { initSentry, Sentry } from './config/sentry';

// Import module routes
import { createAuthRoutes } from './modules/auth/routes';
import { createBusinessRoutes } from './modules/business/routes';
import { createQRRoutes } from './modules/qr/routes';
import { createReviewRoutes } from './modules/review/routes';
import { createAnalyticsRoutes } from './modules/analytics/routes';
import { createSubscriptionRoutes } from './modules/subscription/routes';
import { createTeamRoutes } from './modules/team/routes';
import { createSettingsRoutes } from './modules/settings/routes';
import adminRoutes from './modules/admin/routes';
import { createPrivacyRoutes } from './modules/privacy/routes';
import { createOnboardingRoutes } from './modules/onboarding/routes';
import { createCustomerRoutes } from './modules/customer/routes';
import { handleCreateRazorpayOrder, handleVerifyRazorpayPayment } from './modules/payment/standard-checkout';

// Import module controllers/services
import { AuthController } from './modules/auth/controller';
import { AuthService } from './modules/auth/service';
import { BusinessController } from './modules/business/controller';
import { BusinessService } from './modules/business/service';
import { QRController } from './modules/qr/controller';
import { QRService } from './modules/qr/service';
import { ReviewController } from './modules/review/controller';
import { ReviewService } from './modules/review/service';
import { AnalyticsController } from './modules/analytics/controller';
import { AnalyticsService } from './modules/analytics/service';
import { SubscriptionController } from './modules/subscription/controller';
import { SubscriptionService } from './modules/subscription/service';
import { AdminController } from './modules/admin/controller';
import { AdminService } from './modules/admin/service';
import { AIProviderFactory } from './modules/review/ai/factory';
import { PrivacyController } from './modules/privacy/controller';
import { PrivacyService } from './modules/privacy/service';
import { OnboardingController } from './modules/onboarding/controller';
import { OnboardingService } from './modules/onboarding/service';
import { CustomerController } from './modules/customer/controller';
import { CustomerService } from './modules/customer/service';

import { env } from './config/env';

const app: Application = express();
// Enable reverse proxy support for accurate IP detection (X-Forwarded-For)
app.set('trust proxy', 1);

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

const PORT = env.PORT;
const API_PREFIX = env.API_PREFIX;

// ============================================================================
// GLOBAL MIDDLEWARE
// ============================================================================

// Security headers with CSP for production
const isProduction = env.NODE_ENV === 'production';
app.use(helmet({
  contentSecurityPolicy: isProduction ? {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], // Tailwind needs unsafe-inline
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: [],
    },
  } : false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  dnsPrefetchControl: { allow: false },
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: isProduction ? {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  } : false,
  ieNoOpen: true,
  noSniff: true,
  originAgentCluster: true,
  permittedCrossDomainPolicies: { permittedPolicies: 'none' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  xssFilter: true,
}));

// Initialize Sentry (must be before other middleware for request tracing)
initSentry();

// CORS configuration (supports single URL or comma-separated ALLOWED_ORIGINS)
const corsOrigins = env.ALLOWED_ORIGINS
  ? env.ALLOWED_ORIGINS.split(',').map((o) => o.trim())
  : [env.FRONTEND_URL];

app.use(cors({
  origin: corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-ID'],
  maxAge: 86400,
}));

// Compression
app.use(compression());

// Request parsing
app.use(express.json({
  limit: '10mb',
  verify: (req: any, _res, buf) => {
    req.rawBodyBuffer = Buffer.from(buf);
    req.rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.text({ type: ['text/plain', 'text/plain;charset=UTF-8'], limit: '1mb' }));

// Safely parse JSON strings received from navigator.sendBeacon
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      // Continue with string if parsing fails
    }
  }
  next();
});

// Request ID middleware (must be first for correlation)
app.use(requestIdMiddleware);

// Request logging middleware (with structured logging)
app.use(requestLoggingMiddleware);

// Attach logger to request for use in controllers
app.use((req: Request, _res: Response, next: NextFunction) => {
  req.logger = getRequestLogger(req);
  next();
});

// Global API rate limiting
// Protects endpoints without blocking health checks, preflight requests, or auth routes (which have dedicated limiters)
const globalLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.NODE_ENV === 'production' ? env.RATE_LIMIT_MAX_REQUESTS : 5000,
  message: { success: false, error: 'Too many requests, please try again later', code: 'RATE_LIMITED' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false, xForwardedForHeader: false },
  keyGenerator: (req: Request) => getClientIp(req),
  skip: (req: Request) => {
    // Never rate limit CORS preflight requests
    if (req.method === 'OPTIONS') return true;
    // Never rate limit health checks
    if (req.path.startsWith('/health')) return true;
    // Auth endpoints (/auth/login, /auth/register, /auth/forgot-password) have their own isolated rate limiters
    if (
      req.path.includes('/auth/login') ||
      req.path.includes('/auth/register') ||
      req.path.includes('/auth/forgot-password')
    ) {
      return true;
    }
    return false;
  },
});
app.use(globalLimiter);

// ============================================================================
// HEALTH CHECK ENDPOINTS
// ============================================================================

// Check external dependency health
async function checkExternalDependencies(): Promise<Record<string, { healthy: boolean; latency?: number; error?: string }>> {
  const results: Record<string, { healthy: boolean; latency?: number; error?: string }> = {};

  // Check Stripe
  if (process.env.STRIPE_SECRET_KEY) {
    const start = Date.now();
    try {
      const { Stripe } = await import('stripe');
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2023-10-16' });
      await stripe.accounts.retrieve();
      results.stripe = { healthy: true, latency: Date.now() - start };
    } catch (error) {
      results.stripe = { healthy: false, latency: Date.now() - start, error: (error as Error).message };
    }
  } else {
    results.stripe = { healthy: true, error: 'not configured' };
  }

  // Check OpenAI
  if (process.env.OPENAI_API_KEY) {
    const start = Date.now();
    try {
      const response = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        signal: AbortSignal.timeout(5000),
      });
      results.openai = { healthy: response.ok, latency: Date.now() - start, error: response.ok ? undefined : `HTTP ${response.status}` };
    } catch (error) {
      results.openai = { healthy: false, latency: Date.now() - start, error: (error as Error).message };
    }
  } else {
    results.openai = { healthy: true, error: 'not configured' };
  }

  // Check Gemini
  if (process.env.GEMINI_API_KEY?.trim()) {
    const geminiKey = process.env.GEMINI_API_KEY.trim();
    const start = Date.now();
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': geminiKey },
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        results.gemini = { healthy: true, latency: Date.now() - start };
      } else {
        const errorBody = await response.json().catch(() => ({})) as {
          error?: { status?: string; message?: string };
        };
        const rawDetail = [errorBody.error?.status, errorBody.error?.message].filter(Boolean).join(': ');
        const sanitizedDetail = rawDetail ? rawDetail.split(geminiKey).join('[REDACTED]') : '';
        results.gemini = {
          healthy: false,
          latency: Date.now() - start,
          error: sanitizedDetail ? `HTTP ${response.status} (${sanitizedDetail})` : `HTTP ${response.status}`,
        };
      }
    } catch (error) {
      const msg = ((error as Error).message || 'Unknown error').split(geminiKey).join('[REDACTED]');
      results.gemini = { healthy: false, latency: Date.now() - start, error: msg };
    }
  } else {
    results.gemini = { healthy: true, error: 'not configured' };
  }

  // Check Resend (email)
  if (process.env.RESEND_API_KEY) {
    const start = Date.now();
    try {
      const response = await fetch('https://api.resend.com/domains', {
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
        signal: AbortSignal.timeout(5000),
      });
      results.resend = { healthy: response.ok, latency: Date.now() - start, error: response.ok ? undefined : `HTTP ${response.status}` };
    } catch (error) {
      results.resend = { healthy: false, latency: Date.now() - start, error: (error as Error).message };
    }
  } else {
    results.resend = { healthy: true, error: 'not configured' };
  }

  return results;
}

const handleHealth = async (_req: Request, res: Response) => {
  const [dbHealth, externalDeps] = await Promise.all([
    checkSupabaseHealth(),
    checkExternalDependencies(),
  ]);

  const allHealthy = dbHealth.healthy && Object.values(externalDeps).every(d => d.healthy);

  res.json({
    status: allHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    database: dbHealth,
    dependencies: externalDeps,
  });
};

const handleHealthReady = async (_req: Request, res: Response) => {
  const [dbHealth, externalDeps] = await Promise.all([
    checkSupabaseHealth(),
    checkExternalDependencies(),
  ]);

  // Ready requires database + configured active payment provider (Stripe only if explicitly enabled; otherwise Razorpay)
  const stripeBillingEnabled = process.env.FEATURE_STRIPE_BILLING === 'true';
  const insecureRazorpayValues = new Set([
    'rzp_test_reviewai_dev',
    'rzp_secret_reviewai_dev_123',
    'rzp_whsec_reviewai_dev_123',
  ]);
  const rzpKeyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const rzpKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const rzpWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  const razorpayConfigured = Boolean(
    rzpKeyId &&
    rzpKeySecret &&
    rzpWebhookSecret &&
    !insecureRazorpayValues.has(rzpKeyId) &&
    !insecureRazorpayValues.has(rzpKeySecret) &&
    !insecureRazorpayValues.has(rzpWebhookSecret)
  );
  const paymentHealthy = stripeBillingEnabled
    ? Boolean(externalDeps.stripe?.healthy)
    : razorpayConfigured;
  const criticalDepsHealthy = dbHealth.healthy && paymentHealthy;

  if (!criticalDepsHealthy) {
    return res.status(503).json({
      status: 'not ready',
      database: dbHealth,
      dependencies: externalDeps,
    });
  }
  res.json({ status: 'ready', dependencies: externalDeps });
};

const handleHealthLive = (_req: Request, res: Response) => {
  res.json({ status: 'alive' });
};

app.get('/health', handleHealth);
app.get('/health/ready', handleHealthReady);
app.get('/health/live', handleHealthLive);
app.get(`${API_PREFIX}/health`, handleHealth);
app.get(`${API_PREFIX}/health/ready`, handleHealthReady);
app.get(`${API_PREFIX}/health/live`, handleHealthLive);

// Detailed health check for debugging
app.get('/health/details', async (_req: Request, res: Response) => {
  const [dbHealth, externalDeps] = await Promise.all([
    checkSupabaseHealth(),
    checkExternalDependencies(),
  ]);

  const memoryUsage = process.memoryUsage();
  const cpuUsage = process.cpuUsage();

  res.json({
    status: dbHealth.healthy && Object.values(externalDeps).every(d => d.healthy) ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: process.env.APP_VERSION || 'unknown',
    database: dbHealth,
    dependencies: externalDeps,
    system: {
      memory: {
        rss: Math.round(memoryUsage.rss / 1024 / 1024),
        heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
        external: Math.round(memoryUsage.external / 1024 / 1024),
      },
      cpu: {
        user: cpuUsage.user,
        system: cpuUsage.system,
      },
      nodeVersion: process.version,
      platform: process.platform,
      pid: process.pid,
    },
  });
});

// ============================================================================
// INITIALIZE SERVICES & CONTROLLERS
// ============================================================================

// Auth module
const authService = new AuthService(
  supabaseAdmin,
  env.JWT_SECRET,
  env.JWT_REFRESH_SECRET
);
const authMiddlewareInstance = createAuthMiddleware(authService);
const authController = new AuthController(authService);

// Business module
const businessService = new BusinessService(supabaseAdmin);
const businessController = new BusinessController(businessService);

// QR Code module
const qrService = new QRService(supabaseAdmin);
const qrController = new QRController(qrService);

// Review module
const preferredAiProvider =
  process.env.DEFAULT_AI_PROVIDER === 'gemini' || process.env.DEFAULT_AI_PROVIDER === 'openai'
    ? process.env.DEFAULT_AI_PROVIDER
    : undefined;

const aiFactory = new AIProviderFactory({
  openai: process.env.OPENAI_API_KEY?.trim() ? {
    apiKey: process.env.OPENAI_API_KEY.trim(),
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    organizationId: process.env.OPENAI_ORG_ID,
  } : undefined,
  gemini: process.env.GEMINI_API_KEY?.trim() ? {
    apiKey: process.env.GEMINI_API_KEY.trim(),
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    baseURL: process.env.GEMINI_BASE_URL,
    freeRpmLimit: env.GEMINI_FREE_RPM_LIMIT,
    freeRpdLimit: env.GEMINI_FREE_RPD_LIMIT,
  } : undefined,
}, preferredAiProvider);
const reviewService = new ReviewService(supabaseAdmin, aiFactory);
const reviewController = new ReviewController(reviewService);

// Analytics module
const analyticsService = new AnalyticsService(supabaseAdmin);
const analyticsController = new AnalyticsController(analyticsService);

// Subscription module
const subscriptionService = new SubscriptionService(supabaseAdmin, process.env.STRIPE_SECRET_KEY!);
const subscriptionController = new SubscriptionController(subscriptionService);

// Admin module
const adminService = new AdminService(supabaseAdmin);
const adminController = new AdminController(adminService);

// Privacy module (GDPR compliance)
const privacyService = new PrivacyService(supabaseAdmin);
const privacyController = new PrivacyController(privacyService);

// Onboarding module
const onboardingService = new OnboardingService(supabaseAdmin);
const onboardingController = new OnboardingController(onboardingService);

// Customer module
const customerService = new CustomerService(supabaseAdmin);
const customerController = new CustomerController(customerService);

// ============================================================================
// MOUNT ROUTES
// ============================================================================

// Auth routes (public + protected)
app.use(`${API_PREFIX}/auth`, createAuthRoutes(authController, authMiddlewareInstance));

// Review routes (public customer flow + protected for business)
app.use(`${API_PREFIX}/review`, createReviewRoutes(reviewController, authMiddlewareInstance));
app.use(`${API_PREFIX}`, createReviewRoutes(reviewController, authMiddlewareInstance));

// Razorpay Standard Web Checkout endpoints
app.post('/api/create-order', handleCreateRazorpayOrder);
app.post(`${API_PREFIX}/create-order`, handleCreateRazorpayOrder);
app.post('/api/verify-payment', handleVerifyRazorpayPayment);
app.post(`${API_PREFIX}/verify-payment`, handleVerifyRazorpayPayment);

// Razorpay Payment endpoints
app.post(`${API_PREFIX}/payments/razorpay/order`, authMiddlewareInstance.authenticate, subscriptionController.createRazorpayOrder);
app.post(`/api/payments/razorpay/order`, authMiddlewareInstance.authenticate, subscriptionController.createRazorpayOrder);
app.post(`${API_PREFIX}/payments/razorpay/create-order`, authMiddlewareInstance.authenticate, subscriptionController.createRazorpayOrder);
app.post(`${API_PREFIX}/payments/razorpay/verify`, authMiddlewareInstance.authenticate, subscriptionController.verifyRazorpayPayment);
app.post(`/api/payments/razorpay/verify`, authMiddlewareInstance.authenticate, subscriptionController.verifyRazorpayPayment);
app.post(`${API_PREFIX}/payments/razorpay/verify-payment`, authMiddlewareInstance.authenticate, subscriptionController.verifyRazorpayPayment);
app.post(`${API_PREFIX}/payments/razorpay/webhook`, subscriptionController.handleRazorpayWebhook);
app.post(`/api/payments/razorpay/webhook`, subscriptionController.handleRazorpayWebhook);
app.use(`${API_PREFIX}/subscription`, createSubscriptionRoutes(subscriptionController, authMiddlewareInstance));
app.use(`${API_PREFIX}/subscriptions`, createSubscriptionRoutes(subscriptionController, authMiddlewareInstance));

// Business routes (protected)
app.use(`${API_PREFIX}`, createBusinessRoutes(businessController, authMiddlewareInstance));

// QR Code routes (protected)
app.use(`${API_PREFIX}/qr-codes`, createQRRoutes(qrController, authMiddlewareInstance));
app.use(`${API_PREFIX}`, createQRRoutes(qrController, authMiddlewareInstance));

// Analytics routes (protected)
app.use(`${API_PREFIX}/analytics`, createAnalyticsRoutes(analyticsController, authMiddlewareInstance));
app.use(`${API_PREFIX}`, createAnalyticsRoutes(analyticsController, authMiddlewareInstance));

// Legacy subscription root fallback
app.use(`${API_PREFIX}`, createSubscriptionRoutes(subscriptionController, authMiddlewareInstance));

// Team routes (protected)
app.use(`${API_PREFIX}/team`, createTeamRoutes(supabaseAdmin, authMiddlewareInstance));

// Settings routes (protected)
app.use(`${API_PREFIX}/settings`, createSettingsRoutes(supabaseAdmin, authMiddlewareInstance));

// Admin routes (admin only)
const adminAuthMiddleware = createAuthMiddleware(authService);
app.use(`${API_PREFIX}/admin`, adminAuthMiddleware.authenticate, adminAuthMiddleware.requireRole('admin'), adminRoutes);

// Privacy routes (GDPR compliance - all require authentication)
app.use(`${API_PREFIX}/privacy`, createPrivacyRoutes(privacyController, authMiddlewareInstance));

// Onboarding routes (protected)
app.use(`${API_PREFIX}/onboarding`, createOnboardingRoutes(supabaseAdmin, authService));
app.use(`${API_PREFIX}`, createOnboardingRoutes(supabaseAdmin, authService));

// Customer routes (protected)
app.use(`${API_PREFIX}/customers`, createCustomerRoutes(customerController, authMiddlewareInstance));
app.use(`${API_PREFIX}`, createCustomerRoutes(customerController, authMiddlewareInstance));

// ============================================================================
// 404 HANDLER
// ============================================================================

app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(new AppError('Route not found', 404, 'NOT_FOUND'));
});

// ============================================================================
// SENTRY ERROR HANDLER (before global error handler)
// ============================================================================

Sentry.setupExpressErrorHandler(app);

// ============================================================================
// GLOBAL ERROR HANDLER
// ============================================================================

app.use(errorHandler);

// ============================================================================
// START SERVER
// ============================================================================

function startServer(): void {
  try {
    app.listen(PORT, () => {
      console.log(`
╔══════════════════════════════════════════════════════════════╗
║  ReviewAI Backend Server                                    ║
║  Running on http://localhost:${PORT}                          ║
║  API Prefix: ${API_PREFIX}                                    ║
║  Environment: ${process.env.NODE_ENV || 'development'}              ║
╚══════════════════════════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Handle process-level errors safely without crashing the server
process.on('unhandledRejection', (reason: unknown) => {
  logger.warn({ reason }, 'Unhandled promise rejection intercepted by process handler');
});

process.on('uncaughtException', (error: Error) => {
  logger.error({ error: error.message, stack: error.stack }, 'Uncaught exception intercepted by process handler');
});

// Handle graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  process.exit(0);
});

// Production Render Free-Tier Keep-Alive
// In Render free tier, web services spin down after 15 minutes of inactivity, causing ~55s cold-boot 502 outages.
// An internal HTTP ping to /health/live every 8 minutes maintains active ingress without DB load.
if (process.env.NODE_ENV === 'production') {
  const publicBackendUrl = process.env.PUBLIC_BACKEND_URL || 'https://reviewai-4g7n.onrender.com';
  const keepAliveInterval = setInterval(async () => {
    try {
      await fetch(`${publicBackendUrl}/health/live`, {
        signal: AbortSignal.timeout(10000),
      });
      logger.info('Keep-alive ping to Render public host succeeded');
    } catch (err: any) {
      logger.warn({ error: err.message }, 'Keep-alive ping failed (non-fatal)');
    }
  }, 8 * 60 * 1000); // 8 minutes (inactivity threshold is 15 minutes)

  keepAliveInterval.unref();
}

// Start the server
startServer();

export { app };