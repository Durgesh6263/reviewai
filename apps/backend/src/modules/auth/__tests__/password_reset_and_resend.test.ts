import crypto from 'crypto';
import bcrypt from 'bcrypt';
import express from 'express';
import request from 'supertest';
import { AuthService } from '../service';
import { AuthController } from '../controller';
import { createAuthRoutes } from '../routes';
import { createAuthMiddleware } from '../middleware';
import { ResendEmailService, extractSenderDomain } from '../../../shared/email/resend-service';
import { errorHandler } from '../../../shared/exceptions';

describe('Forgot Password, Reset Password & Resend Email Delivery', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.SUPABASE_ANON_KEY = 'dummy-anon-placeholder';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-placeholder';
    process.env.JWT_SECRET = 'test-jwt-secret-key-minimum-32-chars!!';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-minimum-32-chars!';
    process.env.FRONTEND_URL = 'https://www.review-pilot.store';
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_FROM_NAME;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('ResendEmailService diagnostics & free-tier sending', () => {
    it('replaces legacy reviewai.com sender default with review-pilot.store and avoids duplicate sender names', () => {
      const svc = new ResendEmailService();
      expect(svc.getConfiguredFrom()).toBe('Review Pilot <noreply@review-pilot.store>');

      process.env.EMAIL_FROM = 'noreply@reviewai.com';
      expect(svc.getConfiguredFrom()).toBe('Review Pilot <noreply@review-pilot.store>');

      process.env.EMAIL_FROM = 'Review Pilot <noreply@review-pilot.store>';
      process.env.EMAIL_FROM_NAME = 'Review Pilot';
      expect(svc.getConfiguredFrom()).toBe('Review Pilot <noreply@review-pilot.store>');

      process.env.EMAIL_FROM = 'noreply@review-pilot.store';
      process.env.EMAIL_FROM_NAME = 'Review Pilot';
      expect(svc.getConfiguredFrom()).toBe('Review Pilot <noreply@review-pilot.store>');

      process.env.EMAIL_FROM = 'Support <support@review-pilot.store>';
      expect(svc.getConfiguredFrom()).toBe('Support <support@review-pilot.store>');
      expect(extractSenderDomain(svc.getConfiguredFrom())).toBe('review-pilot.store');
    });

    it('reports Resend HTTP 400 validation detail safely without exposing RESEND_API_KEY', async () => {
      process.env.RESEND_API_KEY = '  "re_secret_bad_key_12345"  ';
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          name: 'validation_error',
          message: 'API key re_secret_bad_key_12345 is invalid',
        }),
      } as any);

      const svc = new ResendEmailService();
      const health = await svc.checkHealth();

      expect(health.healthy).toBe(false);
      expect(health.error).toContain('HTTP 400');
      expect(health.error).toContain('validation_error');
      expect(health.error).not.toContain('re_secret_bad_key_12345');
      expect(health.error).toContain('[REDACTED]');
    });

    it('treats sending-only 401 restricted_api_key cleanly and checks verified domain on 200', async () => {
      process.env.RESEND_API_KEY = 're_sending_only_123';
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({
          name: 'restricted_api_key',
          message: 'This API key is restricted to only send emails.',
        }),
      } as any);

      const svc = new ResendEmailService();
      const restrictedHealth = await svc.checkHealth();
      expect(restrictedHealth.healthy).toBe(true);
      expect(restrictedHealth.domain_check).toBe('skipped_sending_only_key');
      expect(restrictedHealth.note).toMatch(/sending-only/i);

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ name: 'review-pilot.store', status: 'pending' }],
        }),
      } as any);
      const pendingDomainHealth = await svc.checkHealth();
      expect(pendingDomainHealth.healthy).toBe(false);
      expect(pendingDomainHealth.error).toContain("DNS status is 'pending'");

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ name: 'review-pilot.store', status: 'verified' }],
        }),
      } as any);
      const verifiedHealth = await svc.checkHealth();
      expect(verifiedHealth.healthy).toBe(true);
    });

    it('sends password reset email via Resend REST API and does not leak secrets on error', async () => {
      process.env.RESEND_API_KEY = 're_live_mock_key_999';
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'email_123' }),
      } as any);
      global.fetch = fetchMock;

      const svc = new ResendEmailService();
      const res = await svc.sendPasswordResetEmail({
        toEmail: 'owner@example.com',
        resetUrl: 'https://www.review-pilot.store/reset-password?token=' + 'a'.repeat(64),
        recipientName: 'Devanshi <Owner>',
        expiresMinutes: 30,
      });

      expect(res).toEqual({ sent: true, messageId: 'email_123' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.resend.com/emails');
      expect(init.headers.Authorization).toBe('Bearer re_live_mock_key_999');
      const payload = JSON.parse(init.body);
      expect(payload.from).toBe('Review Pilot <noreply@review-pilot.store>');
      expect(payload.to).toEqual(['owner@example.com']);
      expect(payload.html).toContain('Devanshi &lt;Owner&gt;');
      expect(payload.html).toContain('30 minutes');
    });
  });

  describe('AuthService forgotPassword, verifyResetToken & resetPassword', () => {
    function buildInMemoryAuthDb(initialUsers: any[]) {
      const users = initialUsers.map((u) => ({ ...u }));
      const sessions = [
        { id: 'sess-1', user_id: initialUsers[0]?.id, revoked_at: null as string | null, revocation_reason: null as string | null },
      ];

      const mockSupabase: any = {
        from: jest.fn((table: string) => {
          if (table !== 'users') {
            return { select: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue({ data: [], error: null }) };
          }
          const filters: Array<(u: any) => boolean> = [];
          const builder: any = {
            select: jest.fn(() => builder),
            eq: jest.fn((col: string, val: any) => {
              filters.push((u) => u[col] === val);
              return builder;
            }),
            is: jest.fn((col: string, val: any) => {
              filters.push((u) => (val === null ? u[col] == null : u[col] === val));
              return builder;
            }),
            gt: jest.fn((col: string, val: any) => {
              filters.push((u) => u[col] && new Date(u[col]).getTime() > new Date(val).getTime());
              return builder;
            }),
            limit: jest.fn(async () => ({ data: users.filter((u) => filters.every((f) => f(u))), error: null })),
            maybeSingle: jest.fn(async () => {
              const found = users.find((u) => filters.every((f) => f(u))) || null;
              return { data: found ? { ...found } : null, error: null };
            }),
            single: jest.fn(async () => {
              const found = users.find((u) => filters.every((f) => f(u))) || null;
              return { data: found ? { ...found } : null, error: found ? null : { message: 'Not found' } };
            }),
            update: jest.fn((patch: any) => {
              const updFilters: Array<(u: any) => boolean> = [];
              let selectMode = false;
              const applyUpdate = () => {
                const updatedRows: any[] = [];
                for (const u of users) {
                  if (updFilters.every((f) => f(u))) {
                    Object.assign(u, patch);
                    updatedRows.push({ ...u });
                  }
                }
                return updatedRows;
              };
              const updBuilder: any = {
                eq: jest.fn((col: string, val: any) => {
                  updFilters.push((u) => u[col] === val);
                  return updBuilder;
                }),
                is: jest.fn((col: string, val: any) => {
                  updFilters.push((u) => (val === null ? u[col] == null : u[col] === val));
                  return updBuilder;
                }),
                gt: jest.fn((col: string, val: any) => {
                  updFilters.push((u) => u[col] && new Date(u[col]).getTime() > new Date(val).getTime());
                  return updBuilder;
                }),
                select: jest.fn(() => {
                  selectMode = true;
                  return updBuilder;
                }),
                maybeSingle: jest.fn(async () => {
                  const rows = applyUpdate();
                  return { data: rows[0] || null, error: null };
                }),
                then: (resolve: any) => {
                  const rows = applyUpdate();
                  return Promise.resolve({ data: selectMode ? rows : null, error: null }).then(resolve);
                },
              };
              return updBuilder;
            }),
          };
          return builder;
        }),
        rpc: jest.fn(async (fnName: string, args: any) => {
          if (fnName === 'update_password_and_revoke_sessions') {
            const u = users.find((row) => row.id === args.p_user_id && row.deleted_at == null);
            if (!u) return { data: null, error: { message: 'User not found' } };
            u.password_hash = args.p_password_hash;
            if (args.p_clear_reset_fields) {
              u.password_reset_token = null;
              u.password_reset_expires = null;
            }
            for (const s of sessions) {
              if (s.user_id === u.id && !s.revoked_at) {
                s.revoked_at = new Date().toISOString();
                s.revocation_reason = args.p_reason;
              }
            }
            return { data: 1, error: null };
          }
          return { data: null, error: null };
        }),
      };

      return { mockSupabase, users, sessions };
    }

    it('prevents account enumeration, hashes reset token, enforces cooldown, resets password, revokes sessions, and enforces single-use', async () => {
      process.env.RESEND_API_KEY = 're_test_key_abc';
      const sentEmails: any[] = [];
      global.fetch = jest.fn(async (_url: any, init: any) => {
        sentEmails.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ id: 'msg_1' }) } as any;
      });

      const oldHash = await bcrypt.hash('OldPassword@123', 4);
      const { mockSupabase, users, sessions } = buildInMemoryAuthDb([
        {
          id: '11111111-1111-4111-8111-111111111111',
          email: 'owner@example.com',
          full_name: 'Test Owner',
          password_hash: oldHash,
          password_reset_token: null,
          password_reset_expires: null,
          deleted_at: null,
        },
      ]);

      const authService = new AuthService(mockSupabase, process.env.JWT_SECRET!, process.env.JWT_REFRESH_SECRET!);

      // 1. Non-existent email returns cleanly with zero emails sent
      await expect(authService.forgotPassword('missing@example.com')).resolves.toBeUndefined();
      expect(sentEmails).toHaveLength(0);

      // 2. Existing email stores SHA-256 hash (not raw token) and sends raw token link
      await authService.forgotPassword('  OWNER@example.com  ');
      expect(sentEmails).toHaveLength(1);
      const linkMatch = sentEmails[0].text.match(/https:\/\/www\.review-pilot\.store\/reset-password\?token=([a-f0-9]{64})/);
      expect(linkMatch).not.toBeNull();
      const rawToken = linkMatch![1];

      const storedHash = users[0].password_reset_token;
      expect(storedHash).not.toBe(rawToken);
      expect(storedHash).toBe(crypto.createHash('sha256').update(rawToken).digest('hex'));

      // 3. Immediate duplicate request hits 60s cooldown and does not send another email
      await authService.forgotPassword('owner@example.com');
      expect(sentEmails).toHaveLength(1);

      // 4. verifyResetToken validates good token and rejects tampered token
      await expect(authService.verifyResetToken(rawToken)).resolves.toBeUndefined();
      await expect(authService.verifyResetToken('b'.repeat(64))).rejects.toThrow(/Invalid or expired reset token/);

      // 5. resetPassword updates password, revokes sessions, and invalidates token (single-use)
      await authService.resetPassword(rawToken, 'NewStrongPass@123');
      expect(await bcrypt.compare('NewStrongPass@123', users[0].password_hash)).toBe(true);
      expect(users[0].password_reset_token).toBeNull();
      expect(users[0].password_reset_expires).toBeNull();
      expect(sessions[0].revoked_at).not.toBeNull();
      expect(sessions[0].revocation_reason).toBe('password_reset');

      // 6. Token replay is blocked
      await expect(authService.verifyResetToken(rawToken)).rejects.toThrow(/Invalid or expired reset token/);
      await expect(authService.resetPassword(rawToken, 'AnotherPass@123')).rejects.toThrow(/Invalid or expired reset token/);
    });

    it('atomically consumes reset token so concurrent reset requests cannot reuse it', async () => {
      process.env.RESEND_API_KEY = 're_test_key_abc';
      const sentEmails: any[] = [];
      global.fetch = jest.fn(async (_url: any, init: any) => {
        sentEmails.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ id: 'msg_concurrent' }) } as any;
      });

      const oldHash = await bcrypt.hash('OldPassword@123', 4);
      const { mockSupabase } = buildInMemoryAuthDb([
        {
          id: '11111111-1111-4111-8111-111111111111',
          email: 'concurrent@example.com',
          full_name: 'Concurrent Owner',
          password_hash: oldHash,
          password_reset_token: null,
          password_reset_expires: null,
          deleted_at: null,
        },
      ]);

      const authService = new AuthService(mockSupabase, process.env.JWT_SECRET!, process.env.JWT_REFRESH_SECRET!);
      await authService.forgotPassword('concurrent@example.com');
      const rawToken = sentEmails[0].text.match(/token=([a-f0-9]{64})/)![1];

      const results = await Promise.allSettled([
        authService.resetPassword(rawToken, 'WinnerPass@123'),
        authService.resetPassword(rawToken, 'LoserPass@123'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason?.message).toMatch(/Invalid or expired reset token/);
    });

    it('clears unused reset token when Resend delivery fails so user is not trapped in cooldown', async () => {
      process.env.RESEND_API_KEY = 're_bad_key';
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ name: 'validation_error', message: 'Domain not verified' }),
      } as any);

      const { mockSupabase, users } = buildInMemoryAuthDb([
        {
          id: '11111111-1111-4111-8111-111111111111',
          email: 'owner@example.com',
          full_name: 'Test Owner',
          password_hash: 'hash',
          password_reset_token: null,
          password_reset_expires: null,
          deleted_at: null,
        },
      ]);

      const authService = new AuthService(mockSupabase, process.env.JWT_SECRET!, process.env.JWT_REFRESH_SECRET!);
      await expect(authService.forgotPassword('owner@example.com')).resolves.toBeUndefined();
      expect(users[0].password_reset_token).toBeNull();
      expect(users[0].password_reset_expires).toBeNull();
    });
  });

  describe('Auth HTTP endpoints (/forgot-password, /verify-reset-token, /reset-password)', () => {
    it('returns identical 200 anti-enumeration response, verifies token route exists, and enforces rate limit in production', async () => {
      process.env.NODE_ENV = 'production';
      const fakeService: any = {
        forgotPassword: jest.fn().mockResolvedValue(undefined),
        verifyResetToken: jest.fn().mockResolvedValue(undefined),
        resetPassword: jest.fn().mockResolvedValue(undefined),
      };
      const controller = new AuthController(fakeService);
      const middleware = createAuthMiddleware(fakeService);

      const app = express();
      app.use(express.json());
      app.use('/api/v1/auth', createAuthRoutes(controller, middleware));
      app.use(errorHandler);

      // Verify /verify-reset-token exists and validates hex format
      const badVerify = await request(app)
        .post('/api/v1/auth/verify-reset-token')
        .send({ token: 'not-a-valid-hex-token' });
      expect(badVerify.status).toBe(400);

      const goodVerify = await request(app)
        .post('/api/v1/auth/verify-reset-token')
        .send({ token: 'c'.repeat(64) });
      expect(goodVerify.status).toBe(200);
      expect(goodVerify.body.success).toBe(true);

      // Verify /forgot-password still increments rate limiter despite HTTP 200
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/v1/auth/forgot-password')
          .send({ email: 'abuse-check@example.com' });
        expect(res.status).toBe(200);
      }
      const blocked = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'abuse-check@example.com' });
      expect(blocked.status).toBe(429);
    });
  });
});
