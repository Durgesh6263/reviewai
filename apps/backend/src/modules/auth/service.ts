/**
 * Authentication Module Service
 * ReviewAI SaaS Platform
 * Core authentication business logic
 */

import { SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import net from 'net';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import {
  User,
  UserRole,
  AuthTokens,
  TokenPayload,
  RegisterRequest,
  LoginRequest,
  AuthResponse,
  AUTH_CONSTANTS,
  PERMISSIONS,
  hasPermission,
  Permission,
} from './types';
import { AppError, AuthenticationError, ValidationError, NotFoundError, ConflictError } from '../../shared/exceptions';
import { logger } from '../../shared/logger';
import { resendEmailService } from '../../shared/email/resend-service';

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000; // 60 seconds per-account cooldown

export class AuthService {
  static instance: AuthService | null = null;
  private accountStatusCache = new Map<string, { status: 'active' | 'deactivated'; expiresAt: number }>();
  private loginAttemptsMap = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private supabase: SupabaseClient,
    private jwtSecret: string,
    private jwtRefreshSecret: string
  ) {
    AuthService.instance = this;
    void this.warmUpAuthDependencies();
  }

  private async warmUpAuthDependencies(): Promise<void> {
    try {
      await this.supabase.from('users').select('id').limit(1);
    } catch {
      // Non-fatal startup TLS connection warmup
    }
  }

  static invalidateUserCache(userId?: string): void {
    AuthService.instance?.invalidateAccountStatusCache(userId);
  }

  invalidateAccountStatusCache(userId?: string): void {
    if (userId) {
      this.accountStatusCache.delete(userId);
    } else {
      this.accountStatusCache.clear();
    }
  }

  /**
   * Register a new user
   */
  async register(
    data: RegisterRequest,
    meta?: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthResponse> {
    const { email, password, full_name } = data;

    // Check if user already exists
    const { data: existingUser } = await this.supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .is('deleted_at', null)
      .single();

    if (existingUser) {
      throw new ConflictError('Email already registered');
    }

    // Hash password
    const password_hash = await bcrypt.hash(password, AUTH_CONSTANTS.BCRYPT_ROUNDS);

    // Generate email verification token
    const email_verification_token = crypto.randomBytes(32).toString('hex');

    // Create user
    const { data: user, error } = await this.supabase
      .from('users')
      .insert({
        email,
        password_hash,
        full_name,
        role: 'business_owner',
        email_verification_token,
        email_verified: false,
      })
      .select()
      .single();

    if (error || !user) {
      throw new AppError('Failed to create user', 500, 'USER_CREATION_FAILED');
    }

    // TODO: Send verification email
    // await this.emailService.sendVerificationEmail(email, email_verification_token);

    // Create new token family & session identifiers
    const familyId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const tokens = this.generateTokens(user as User, { familyId, sessionId });

    // Persist hashed refresh token strictly (fail closed if DB persistence fails)
    await this.storeRefreshToken(user.id, tokens.refresh_token, {
      familyId,
      sessionId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    // Record legal acceptance evidence in audit_logs (fail closed: no registration without durable evidence)
    const safeIp = meta?.ipAddress && net.isIP(meta.ipAddress) ? meta.ipAddress : null;
    const { error: auditError } = await this.supabase.from('audit_logs').insert({
      user_id: user.id,
      action: 'legal.registration_accepted',
      resource_type: 'user',
      resource_id: user.id,
      new_values: {
        accepted_terms: Boolean(data.accepted_terms),
        accepted_privacy: Boolean(data.accepted_privacy),
        accepted_aup: Boolean(data.accepted_aup),
        policy_version: data.policy_version || '1.0',
        accepted_at: new Date().toISOString(),
      },
      ip_address: safeIp,
      user_agent: meta?.userAgent || null,
    });
    if (auditError) {
      logger.error({ err: auditError.message, userId: user.id }, 'Failed to persist registration legal acceptance audit log');
      try {
        await this.supabase.from('users').delete().eq('id', user.id);
      } catch {
        // Best-effort cleanup of unaccepted user record
      }
      throw new AppError('Unable to record legal acceptance. Please try again.', 503, 'AUDIT_PERSISTENCE_FAILED');
    }

    return {
      user: this.sanitizeUser(user as User),
      tokens,
    };
  }

  /**
   * Login user with email and password
   */
  async login(data: LoginRequest, ipAddress?: string, userAgent?: string): Promise<AuthResponse> {
    const email = data.email.trim().toLowerCase();
    const { password } = data;

    // Check if account is temporarily locked due to excessive failed attempts
    if (this.isAccountLocked(email)) {
      throw new AuthenticationError('Account temporarily locked due to too many failed attempts. Please try again in 15 minutes.');
    }

    // Get user by email with case-insensitive lookup
    const { data: users, error } = await this.supabase
      .from('users')
      .select('*')
      .ilike('email', email)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1);

    if (error) {
      logger.error({ err: error.message, code: (error as any).code }, 'Database error during user login query');
      throw new AppError('Authentication service temporarily unavailable. Please verify database connection.', 503, 'SERVICE_UNAVAILABLE');
    }

    const user = users && users.length > 0 ? users[0] : null;
    if (!user) {
      this.incrementLoginAttempts(email);
      throw new AuthenticationError('Invalid email or password');
    }

    // Check if account has been deactivated by administrator
    const isDeactivated = (user as any).account_status === 'deactivated' || user.pilot_cohort === 'status:deactivated';
    if (isDeactivated) {
      throw new AppError('Your account has been deactivated by an administrator. Please contact support.', 403, 'ACCOUNT_DEACTIVATED');
    }

    // Verify password
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      this.incrementLoginAttempts(email);
      throw new AuthenticationError('Invalid email or password');
    }

    // Check if email verification is required (admins bypass requirement)
    if (user.role !== 'admin' && !user.email_verified && process.env.REQUIRE_EMAIL_VERIFICATION === 'true') {
      throw new AppError('Please verify your email address before signing in. Check your inbox for the verification link.', 403, 'EMAIL_NOT_VERIFIED');
    }

    // Reset login attempts upon successful password verification
    this.resetLoginAttempts(email);

    // Create new session and token family for this login
    const familyId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const tokens = this.generateTokens(user, { familyId, sessionId });

    // Store hashed refresh token strictly (fail closed on DB failure)
    await this.storeRefreshToken(user.id, tokens.refresh_token, {
      familyId,
      sessionId,
      ipAddress,
      userAgent,
    });

    // Run post-login updates asynchronously without blocking response
    (async () => {
      try {
        await this.supabase
          .from('users')
          .update({ last_login_at: new Date().toISOString() })
          .eq('id', user.id);
      } catch (err: any) {
        logger.warn({ err: err?.message, userId: user.id }, 'Non-fatal: Failed to update last_login_at');
      }
    })();

    // Cache active account status
    this.accountStatusCache.set(user.id, { status: 'active', expiresAt: Date.now() + 60_000 });

    return {
      user: this.sanitizeUser(user),
      tokens,
    };
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshToken(
    refreshToken: string,
    meta?: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthTokens> {
    // 1. Verify cryptographic JWT signature and token type
    let payload: TokenPayload;
    try {
      payload = jwt.verify(refreshToken, this.jwtRefreshSecret) as TokenPayload;
    } catch {
      throw new AuthenticationError('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new AuthenticationError('Invalid token type');
    }

    // 2. Load active user and verify account status
    const { data: user, error: userErr } = await this.supabase
      .from('users')
      .select('*')
      .eq('id', payload.sub)
      .is('deleted_at', null)
      .single();

    if (userErr && userErr.code !== 'PGRST116') {
      logger.error({ code: userErr.code, err: userErr.message }, 'Database error verifying user during refresh');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }

    if (!user) {
      throw new AuthenticationError('User not found');
    }

    const isDeactivated = (user as any).account_status === 'deactivated' || user.pilot_cohort === 'status:deactivated';
    if (isDeactivated) {
      throw new AppError('Your account has been deactivated by an administrator. Please contact support.', 403, 'ACCOUNT_DEACTIVATED');
    }

    // 3. Generate unique replacement tokens preserving session/family context
    const tokens = this.generateTokens(user as User, {
      familyId: payload.fid,
      sessionId: payload.sid,
    });
    const oldHash = this.hashToken(refreshToken);
    const newHash = this.hashToken(tokens.refresh_token);
    const decodedNew = jwt.decode(tokens.refresh_token) as { exp?: number } | null;
    const newExpiresAt = decodedNew?.exp
      ? new Date(decodedNew.exp * 1000).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    // 4. Atomically validate, consume old token, detect replay, and insert child hash (fail closed)
    const { data: rpcData, error: rpcError } = await this.supabase.rpc('rotate_refresh_token', {
      p_old_hash: oldHash,
      p_new_hash: newHash,
      p_new_expires_at: newExpiresAt,
      p_ip_address: meta?.ipAddress ?? null,
      p_user_agent: meta?.userAgent ?? null,
    });

    if (rpcError) {
      logger.error({ code: rpcError.code, err: rpcError.message }, 'Database error during atomic refresh token rotation');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }

    const outcome = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (!outcome || !outcome.status) {
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }

    if (outcome.status === 'REPLAY_DETECTED') {
      logger.warn(
        { userId: payload.sub, familyId: outcome.family_id },
        'Refresh token reuse detected; entire token family revoked'
      );
      throw new AuthenticationError('Refresh token reuse detected. Session revoked.');
    }

    if (outcome.status !== 'ROTATED') {
      throw new AuthenticationError('Invalid or expired refresh token');
    }

    if (outcome.user_id && outcome.user_id !== payload.sub) {
      logger.error({ tokenSub: payload.sub, dbUserId: outcome.user_id }, 'Refresh token subject mismatch');
      throw new AuthenticationError('Invalid refresh token');
    }

    return tokens;
  }

  /**
   * Logout user - revoke session token family (or all user sessions if no token specified)
   */
  async logout(userId: string, refreshToken?: string): Promise<void> {
    const tokenHash = refreshToken ? this.hashToken(refreshToken) : undefined;
    const reason = refreshToken ? 'logout' : 'logout_all';
    await this.revokeUserSessions(userId, reason, tokenHash);
  }

  /**
   * Request password reset (anti-enumeration, hashed single-use token, cooldown protected)
   */
  async forgotPassword(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const { data: user } = await this.supabase
      .from('users')
      .select('id, email, full_name, password_reset_expires')
      .eq('email', normalizedEmail)
      .is('deleted_at', null)
      .maybeSingle();

    // Always return success to prevent email enumeration
    if (!user) return;

    // Enforce per-account cooldown to prevent email bombing and protect Resend free-tier quota
    if (user.password_reset_expires) {
      const existingExpiresMs = new Date(user.password_reset_expires).getTime();
      const issuedAtMs = existingExpiresMs - PASSWORD_RESET_TTL_MS;
      if (Number.isFinite(issuedAtMs) && existingExpiresMs > Date.now() && Date.now() - issuedAtMs < PASSWORD_RESET_COOLDOWN_MS) {
        logger.debug({ userId: user.id }, 'Password reset cooldown active; skipping duplicate email');
        return;
      }
    }

    // Generate cryptographically random token and store ONLY its SHA-256 hash
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = this.hashToken(rawResetToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    const { error: updateErr } = await this.supabase
      .from('users')
      .update({
        password_reset_token: resetTokenHash,
        password_reset_expires: expiresAt.toISOString(),
      })
      .eq('id', user.id)
      .is('deleted_at', null);

    if (updateErr) {
      logger.error({ userId: user.id, code: updateErr.code }, 'Failed to store password reset token');
      return;
    }

    const baseFrontendUrl = this.resolveFrontendBaseUrl();
    const resetUrl = `${baseFrontendUrl}/reset-password?token=${encodeURIComponent(rawResetToken)}`;

    const emailResult = await resendEmailService.sendPasswordResetEmail({
      toEmail: user.email,
      resetUrl,
      recipientName: user.full_name,
      expiresMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60000),
    });

    if (!emailResult.sent) {
      // Clear unused token so user is not locked in cooldown if email delivery is misconfigured
      await this.supabase
        .from('users')
        .update({
          password_reset_token: null,
          password_reset_expires: null,
        })
        .eq('id', user.id)
        .eq('password_reset_token', resetTokenHash);
    }
  }

  /**
   * Verify password reset token validity (without exposing user details)
   */
  async verifyResetToken(token: string): Promise<void> {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
      throw new ValidationError('Invalid or expired reset token');
    }

    const tokenHash = this.hashToken(trimmed);
    const { data: user } = await this.supabase
      .from('users')
      .select('id')
      .eq('password_reset_token', tokenHash)
      .gt('password_reset_expires', new Date().toISOString())
      .is('deleted_at', null)
      .maybeSingle();

    if (!user) {
      throw new ValidationError('Invalid or expired reset token');
    }
  }

  /**
   * Reset password with single-use token and atomically revoke all existing refresh sessions
   */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    if (!/^[a-f0-9]{64}$/i.test(trimmed)) {
      throw new ValidationError('Invalid or expired reset token');
    }

    const tokenHash = this.hashToken(trimmed);

    // Atomically claim and invalidate the single-use reset token before hashing/updating password
    // so concurrent requests using the same token cannot both succeed.
    const { data: claimedUser, error: claimErr } = await this.supabase
      .from('users')
      .update({
        password_reset_token: null,
        password_reset_expires: null,
      })
      .eq('password_reset_token', tokenHash)
      .gt('password_reset_expires', new Date().toISOString())
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();

    if (claimErr) {
      logger.error({ code: claimErr.code, err: claimErr.message }, 'Failed atomic password reset token claim');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }

    if (!claimedUser) {
      throw new ValidationError('Invalid or expired reset token');
    }

    const password_hash = await bcrypt.hash(newPassword, AUTH_CONSTANTS.BCRYPT_ROUNDS);

    const { error: resetErr } = await this.supabase.rpc('update_password_and_revoke_sessions', {
      p_user_id: claimedUser.id,
      p_password_hash: password_hash,
      p_reason: 'password_reset',
      p_clear_reset_fields: true,
    });

    if (resetErr) {
      logger.error({ code: resetErr.code, err: resetErr.message, userId: claimedUser.id }, 'Failed transactional password reset');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }

    this.invalidateAccountStatusCache(claimedUser.id);
    logger.info({ userId: claimedUser.id }, 'Password reset completed and active sessions revoked');
  }

  private resolveFrontendBaseUrl(): string {
    const configured = (process.env.FRONTEND_URL || '')
      .split(',')
      .map((item) => item.trim())
      .find((item) => item.startsWith('http://') || item.startsWith('https://'));

    if (configured && !(process.env.NODE_ENV === 'production' && configured.includes('localhost'))) {
      return configured.replace(/\/+$/, '');
    }
    return process.env.NODE_ENV === 'production'
      ? 'https://www.review-pilot.store'
      : 'http://localhost:3000';
  }

  /**
   * Verify email address
   */
  async verifyEmail(token: string): Promise<void> {
    const { data: user } = await this.supabase
      .from('users')
      .select('id')
      .eq('email_verification_token', token)
      .is('deleted_at', null)
      .single();

    if (!user) {
      throw new ValidationError('Invalid verification token');
    }

    await this.supabase
      .from('users')
      .update({
        email_verified: true,
        email_verification_token: null,
      })
      .eq('id', user.id);
  }

  /**
   * Change password (authenticated user)
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const { data: user } = await this.supabase
      .from('users')
      .select('password_hash')
      .eq('id', userId)
      .is('deleted_at', null)
      .single();

    if (!user) {
      throw new NotFoundError('User');
    }

    const isValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValid) {
      throw new AuthenticationError('Current password is incorrect');
    }

    const password_hash = await bcrypt.hash(newPassword, AUTH_CONSTANTS.BCRYPT_ROUNDS);

    const { error: changeErr } = await this.supabase.rpc('update_password_and_revoke_sessions', {
      p_user_id: userId,
      p_password_hash: password_hash,
      p_reason: 'password_changed',
      p_clear_reset_fields: false,
    });

    if (changeErr) {
      logger.error({ code: changeErr.code, err: changeErr.message, userId }, 'Failed transactional password change');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Update user profile
   */
  async updateProfile(userId: string, data: { full_name?: string; avatar_url?: string | null }): Promise<User> {
    const { data: user, error } = await this.supabase
      .from('users')
      .update(data)
      .eq('id', userId)
      .is('deleted_at', null)
      .select()
      .single();

    if (error || !user) {
      throw new NotFoundError('User');
    }

    return this.sanitizeUser(user);
  }

  /**
   * Get user by ID
   */
  async getUserById(userId: string): Promise<User | null> {
    const { data: user } = await this.supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .is('deleted_at', null)
      .single();

    return user ? this.sanitizeUser(user) : null;
  }

  /**
   * Verify access token and return payload
   */
  async verifyAccessToken(token: string): Promise<TokenPayload> {
    try {
      const payload = jwt.verify(token, this.jwtSecret) as TokenPayload;
      if (payload.type !== 'access') {
        throw new AuthenticationError('Invalid token type');
      }
      return payload;
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw new AuthenticationError('Access token expired');
      }
      throw new AuthenticationError('Invalid access token');
    }
  }

  /**
   * Check if user has permission
   */
  async checkPermission(userId: string, permission: Permission): Promise<boolean> {
    const { data: user } = await this.supabase
      .from('users')
      .select('role')
      .eq('id', userId)
      .is('deleted_at', null)
      .single();

    if (!user) return false;

    return hasPermission(user.role as UserRole, permission);
  }

  /**
   * Generate JWT tokens
   */
  private generateTokens(
    user: User,
    context?: { familyId?: string; sessionId?: string }
  ): AuthTokens {
    const familyId = context?.familyId || crypto.randomUUID();
    const sessionId = context?.sessionId || crypto.randomUUID();

    const accessPayload: Omit<TokenPayload, 'iat' | 'exp'> = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'access',
      jti: crypto.randomUUID(),
      sid: sessionId,
    };

    const refreshPayload: Omit<TokenPayload, 'iat' | 'exp'> = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'refresh',
      jti: crypto.randomUUID(),
      sid: sessionId,
      fid: familyId,
    };

    const access_token = jwt.sign(accessPayload, this.jwtSecret, {
      expiresIn: AUTH_CONSTANTS.ACCESS_TOKEN_EXPIRY,
    });

    const refresh_token = jwt.sign(refreshPayload, this.jwtRefreshSecret, {
      expiresIn: AUTH_CONSTANTS.REFRESH_TOKEN_EXPIRY,
    });

    // Calculate expires_in from access token
    const decoded = jwt.decode(access_token) as { exp: number };
    const expires_in = decoded.exp - Math.floor(Date.now() / 1000);
    const expires_at = decoded.exp ? decoded.exp * 1000 : Date.now() + 900 * 1000;

    return {
      access_token,
      refresh_token,
      expires_in: Math.max(expires_in, 0),
      expires_at,
      token_type: 'Bearer',
    };
  }

  /**
   * Store hashed refresh token in database (fail closed if storage fails)
   */
  private async storeRefreshToken(
    userId: string,
    refreshToken: string,
    meta: { familyId: string; sessionId: string; ipAddress?: string; userAgent?: string }
  ): Promise<void> {
    const decoded = jwt.decode(refreshToken) as { exp?: number } | null;
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { error } = await this.supabase.rpc('issue_refresh_token', {
      p_user_id: userId,
      p_token_hash: this.hashToken(refreshToken),
      p_family_id: meta.familyId,
      p_session_id: meta.sessionId,
      p_expires_at: expiresAt,
      p_ip_address: meta.ipAddress ?? null,
      p_user_agent: meta.userAgent ?? null,
    });

    if (error) {
      logger.error({ code: error.code, err: error.message, userId }, 'Failed to persist refresh token');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Revoke token family (or all user refresh tokens) in database (fail closed)
   */
  private async revokeUserSessions(userId: string, reason: string, tokenHash?: string): Promise<void> {
    const { error } = await this.supabase.rpc('revoke_refresh_token_family', {
      p_user_id: userId,
      p_token_hash: tokenHash ?? null,
      p_reason: reason,
    });

    if (error) {
      logger.error({ code: error.code, err: error.message, userId, reason }, 'Failed to revoke refresh token session');
      throw new AppError('Authentication service temporarily unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Hash token for storage
   */
  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Sanitize user object (remove sensitive fields)
   */
  private sanitizeUser(user: any): User {
    const { password_hash, email_verification_token, password_reset_token, password_reset_expires, ...sanitized } = user;
    return sanitized;
  }

  /**
   * Track failed login attempt
   */
  private async trackFailedLogin(email: string, ipAddress?: string): Promise<void> {
    this.incrementLoginAttempts(email);
  }

  /**
   * Check if account is locked
   */
  private isAccountLocked(identifier: string): boolean {
    const record = this.loginAttemptsMap.get(identifier);
    if (!record) return false;
    if (Date.now() > record.lockedUntil) {
      this.loginAttemptsMap.delete(identifier);
      return false;
    }
    return record.count >= AUTH_CONSTANTS.MAX_LOGIN_ATTEMPTS;
  }

  /**
   * Increment login attempts
   */
  private incrementLoginAttempts(identifier: string): void {
    const record = this.loginAttemptsMap.get(identifier) || { count: 0, lockedUntil: 0 };
    record.count += 1;
    if (record.count >= AUTH_CONSTANTS.MAX_LOGIN_ATTEMPTS) {
      record.lockedUntil = Date.now() + 15 * 60 * 1000; // 15 minutes lockout
      logger.warn({ identifier }, 'Account temporarily locked due to excessive failed login attempts');
    }
    this.loginAttemptsMap.set(identifier, record);
  }

  /**
   * Check if a user's account is currently active or deactivated (cached in-memory for 60s)
   */
  async getUserAccountStatus(userId: string): Promise<'active' | 'deactivated'> {
    // Return cached status if still fresh
    const cached = this.accountStatusCache.get(userId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.status;
    }

    try {
      const { data: user } = await this.supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .is('deleted_at', null)
        .single();

      if (!user) {
        this.accountStatusCache.set(userId, { status: 'deactivated', expiresAt: Date.now() + 60_000 });
        return 'deactivated';
      }

      const isDeact = (user as any).account_status === 'deactivated' || user.pilot_cohort === 'status:deactivated';
      const status: 'active' | 'deactivated' = isDeact ? 'deactivated' : 'active';
      this.accountStatusCache.set(userId, { status, expiresAt: Date.now() + 60_000 });
      return status;
    } catch {
      return 'active';
    }
  }

  /**
   * Reset login attempts
   */
  private resetLoginAttempts(identifier: string): void {
    this.loginAttemptsMap.delete(identifier);
  }
}