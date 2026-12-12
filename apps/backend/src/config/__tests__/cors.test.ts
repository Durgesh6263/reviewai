import express from 'express';
import request from 'supertest';
import { createCorsMiddleware, normalizeOrigin, resolveAllowedOrigins } from '../cors';

function buildTestApp(options: { nodeEnv: string; allowedOriginsEnv?: string; frontendUrl?: string }) {
  const app = express();
  app.use(createCorsMiddleware(options));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'healthy' });
  });

  app.post('/api/v1/payments/razorpay/webhook', (_req, res) => {
    res.json({ received: true });
  });

  app.get('/api/v1/protected', (req, res) => {
    if (!req.headers.authorization?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, code: 'UNAUTHORIZED' });
    }
    return res.json({ ok: true });
  });

  app.post('/api/v1/auth/login', (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}

describe('CORS Security Hardening', () => {
  describe('Origin normalization and allowlist resolution', () => {
    it('ignores wildcard, null, http, and localhost entries in production', () => {
      const { origins, warnings } = resolveAllowedOrigins({
        nodeEnv: 'production',
        allowedOriginsEnv: '*, null, http://localhost:3000, http://www.review-pilot.store',
        frontendUrl: 'https://www.review-pilot.store',
      });

      expect(origins.has('https://www.review-pilot.store')).toBe(true);
      expect(origins.has('https://review-pilot.store')).toBe(true);
      expect(origins.has('*')).toBe(false);
      expect(origins.has('http://localhost:3000')).toBe(false);
      expect(origins.has('http://www.review-pilot.store')).toBe(false);
      expect(warnings.length).toBeGreaterThanOrEqual(4);
    });

    it('rejects paths, credentials, trailing slashes, and non-https schemes in production', () => {
      expect(normalizeOrigin('https://www.review-pilot.store', true)).toBe('https://www.review-pilot.store');
      expect(normalizeOrigin('https://review-pilot.store', true)).toBe('https://review-pilot.store');
      expect(normalizeOrigin('https://www.review-pilot.store/', true)).toBeNull();
      expect(normalizeOrigin('https://www.review-pilot.store/path', true)).toBeNull();
      expect(normalizeOrigin('https://user:pass@www.review-pilot.store', true)).toBeNull();
      expect(normalizeOrigin('http://www.review-pilot.store', true)).toBeNull();
      expect(normalizeOrigin('null', true)).toBeNull();
      expect(normalizeOrigin('*', true)).toBeNull();
    });
  });

  describe('Production CORS enforcement', () => {
    const prodApp = buildTestApp({
      nodeEnv: 'production',
      allowedOriginsEnv: '*', // Simulates stale wildcard in Render env; must still enforce strict origins
      frontendUrl: 'https://www.review-pilot.store',
    });

    it.each([
      'https://www.review-pilot.store',
      'https://review-pilot.store',
    ])('allows approved production origin %s on OPTIONS preflight and actual requests without credentials', async (origin) => {
      const preflight = await request(prodApp)
        .options('/api/v1/auth/login')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Content-Type,Authorization');

      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
      expect(preflight.headers['access-control-allow-credentials']).toBeUndefined();
      expect(preflight.headers['access-control-allow-methods']).toContain('POST');
      expect(preflight.headers['access-control-allow-methods']).toContain('PATCH');
      expect(preflight.headers['access-control-allow-methods']).toContain('DELETE');
      expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');
      expect(preflight.headers['access-control-allow-headers']).toContain('Content-Type');
      expect(preflight.headers['vary']).toContain('Origin');

      const postRes = await request(prodApp)
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .send({});
      expect(postRes.status).toBe(200);
      expect(postRes.headers['access-control-allow-origin']).toBe(origin);
      expect(postRes.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it.each([
      ['untrusted external domain', 'https://evil.example.com'],
      ['deceptive suffix domain', 'https://www.review-pilot.store.attacker.com'],
      ['lookalike domain', 'https://evil-review-pilot.store'],
      ['unapproved subdomain', 'https://evil.review-pilot.store'],
      ['non-default port', 'https://www.review-pilot.store:8443'],
      ['insecure http scheme', 'http://www.review-pilot.store'],
      ['null origin', 'null'],
      ['uppercase NULL origin', 'NULL'],
      ['empty origin', ''],
      ['localhost in production', 'http://localhost:3000'],
      ['loopback in production', 'http://127.0.0.1:3000'],
    ])('rejects %s (%s) on both preflight and API requests', async (_label, badOrigin) => {
      const preflight = await request(prodApp)
        .options('/api/v1/auth/login')
        .set('Origin', badOrigin)
        .set('Access-Control-Request-Method', 'POST');

      expect(preflight.status).toBe(403);
      expect(preflight.body.code).toBe('CORS_FORBIDDEN');
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(preflight.headers['vary']).toContain('Origin');

      const getRes = await request(prodApp)
        .get('/health')
        .set('Origin', badOrigin);

      expect(getRes.status).toBe(403);
      expect(getRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('preserves requests without an Origin header (Razorpay webhooks, health checks, server-to-server)', async () => {
      const webhookRes = await request(prodApp)
        .post('/api/v1/payments/razorpay/webhook')
        .send({ event: 'payment.captured' });

      expect(webhookRes.status).toBe(200);
      expect(webhookRes.headers['access-control-allow-origin']).toBeUndefined();

      const healthRes = await request(prodApp).get('/health');
      expect(healthRes.status).toBe(200);
    });

    it('does not treat approved CORS origin as a substitute for authentication', async () => {
      const unauth = await request(prodApp)
        .get('/api/v1/protected')
        .set('Origin', 'https://www.review-pilot.store');

      expect(unauth.status).toBe(401);
      expect(unauth.body.code).toBe('UNAUTHORIZED');
    });
  });

  describe('Development CORS behavior', () => {
    it('allows localhost origins only outside production', async () => {
      const devApp = buildTestApp({
        nodeEnv: 'development',
        frontendUrl: 'http://localhost:3000',
      });

      const localRes = await request(devApp)
        .get('/health')
        .set('Origin', 'http://localhost:3000');

      expect(localRes.status).toBe(200);
      expect(localRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');

      const evilRes = await request(devApp)
        .get('/health')
        .set('Origin', 'https://evil.example.com');

      expect(evilRes.status).toBe(403);
      expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
