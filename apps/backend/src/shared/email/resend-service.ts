/**
 * Resend Transactional Email Service (Free Tier)
 * Review Pilot (ReviewAI)
 *
 * Uses Resend REST API directly via native fetch (zero paid/extra SDKs).
 * Never logs API keys, reset tokens, or full reset URLs.
 */

import { logger } from '../logger';

export interface EmailSendResult {
  sent: boolean;
  messageId?: string;
  statusCode?: number;
  errorName?: string;
  errorMessage?: string;
}

export interface ResendHealthResult {
  healthy: boolean;
  latency?: number;
  error?: string;
  note?: string;
  domain_check?: 'verified' | 'skipped_sending_only_key' | 'not_configured' | 'failed';
  sender_domain?: string;
}

const DEFAULT_FROM_EMAIL = 'Review Pilot <noreply@review-pilot.store>';
const RESEND_API_BASE = 'https://api.resend.com';

function stripWrappingQuotes(value?: string): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function sanitizeApiKey(raw?: string): string {
  return stripWrappingQuotes(raw);
}

function redactSecret(text: string, secret: string): string {
  if (!secret || !text) return text;
  return text.split(secret).join('[REDACTED]');
}

function extractEmailAddress(fromHeader: string): string {
  const bracketMatch = fromHeader.match(/<([^>]+)>/);
  if (bracketMatch) {
    return bracketMatch[1].trim().toLowerCase();
  }
  const emailMatch = fromHeader.match(/([^\s<>]+@[^\s<>]+)/);
  return (emailMatch ? emailMatch[1] : fromHeader).trim().toLowerCase();
}

export function extractSenderDomain(fromHeader: string): string {
  const email = extractEmailAddress(fromHeader);
  const atIndex = email.lastIndexOf('@');
  return atIndex >= 0 ? email.slice(atIndex + 1) : '';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class ResendEmailService {
  getConfiguredFrom(): string {
    const rawFrom = stripWrappingQuotes(process.env.EMAIL_FROM);
    const envName = stripWrappingQuotes(process.env.EMAIL_FROM_NAME);
    const defaultName = envName || 'Review Pilot';

    if (!rawFrom || rawFrom.toLowerCase().includes('reviewai.com')) {
      return `${defaultName} <noreply@review-pilot.store>`;
    }

    const bracketMatch = rawFrom.match(/^(.*?)<([^<>]+)>$/);
    if (bracketMatch) {
      const existingName = stripWrappingQuotes(bracketMatch[1]);
      const email = bracketMatch[2].trim();
      const displayName = existingName || defaultName;
      return displayName ? `${displayName} <${email}>` : email;
    }

    const emailMatch = rawFrom.match(/^(.*?)([^\s<>]+@[^\s<>]+)$/);
    if (emailMatch) {
      const inlinePrefix = stripWrappingQuotes(emailMatch[1]);
      const email = emailMatch[2].trim();
      const displayName = inlinePrefix || defaultName;
      return displayName ? `${displayName} <${email}>` : email;
    }

    return DEFAULT_FROM_EMAIL;
  }

  getApiKey(): string {
    return sanitizeApiKey(process.env.RESEND_API_KEY);
  }

  async sendPasswordResetEmail(params: {
    toEmail: string;
    resetUrl: string;
    recipientName?: string | null;
    expiresMinutes: number;
  }): Promise<EmailSendResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      logger.warn('Resend password reset email skipped: RESEND_API_KEY is not configured');
      return { sent: false, errorName: 'not_configured', errorMessage: 'RESEND_API_KEY is not set' };
    }

    const from = this.getConfiguredFrom();
    const senderDomain = extractSenderDomain(from);
    const safeName = params.recipientName?.trim() ? escapeHtml(params.recipientName.trim()) : 'there';
    const safeResetUrl = escapeHtml(params.resetUrl);
    const mins = params.expiresMinutes;

    const subject = 'Reset your Review Pilot password';
    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; line-height: 1.6;">
        <h2 style="margin-bottom: 12px; color: #0f172a;">Reset your Review Pilot password</h2>
        <p>Hi ${safeName},</p>
        <p>We received a request to reset the password for your Review Pilot account.</p>
        <p style="margin: 24px 0;">
          <a href="${safeResetUrl}" style="display: inline-block; padding: 12px 22px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600;">
            Reset Password
          </a>
        </p>
        <p>This link is single-use and will expire in <strong>${mins} minutes</strong>.</p>
        <p style="color: #475569; font-size: 13px;">
          If the button does not work, copy and paste this URL into your browser:<br />
          <span style="word-break: break-all;">${safeResetUrl}</span>
        </p>
        <p style="color: #475569; font-size: 13px;">
          If you did not request a password reset, you can safely ignore this email. Your existing password remains unchanged.
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="color: #64748b; font-size: 12px;">
          Review Pilot (ReviewAI) &bull; Project Alpha IT Solutions &bull;
          <a href="https://www.review-pilot.store" style="color: #2563eb;">www.review-pilot.store</a>
        </p>
      </div>
    `.trim();

    const text = [
      'Reset your Review Pilot password',
      '',
      `Hi ${params.recipientName?.trim() || 'there'},`,
      '',
      'We received a request to reset the password for your Review Pilot account.',
      `Use this single-use link within ${mins} minutes to set a new password:`,
      params.resetUrl,
      '',
      'If you did not request a password reset, you can safely ignore this email.',
      '',
      'Review Pilot (ReviewAI) - Project Alpha IT Solutions',
      'https://www.review-pilot.store',
    ].join('\n');

    try {
      const response = await fetch(`${RESEND_API_BASE}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const body = (await response.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        message?: string;
        statusCode?: number;
      };

      if (!response.ok) {
        const sanitizedMessage = redactSecret(body.message || `HTTP ${response.status}`, apiKey);
        logger.error(
          {
            statusCode: response.status,
            errorName: body.name || 'resend_error',
            errorMessage: sanitizedMessage,
            senderDomain,
          },
          'Resend rejected password reset email'
        );
        return {
          sent: false,
          statusCode: response.status,
          errorName: body.name || 'resend_error',
          errorMessage: sanitizedMessage,
        };
      }

      logger.info({ messageId: body.id, senderDomain }, 'Password reset email queued via Resend');
      return { sent: true, messageId: body.id };
    } catch (error) {
      const sanitizedMsg = redactSecret((error as Error)?.message || 'Network error', apiKey);
      logger.error({ errorMessage: sanitizedMsg, senderDomain }, 'Resend password reset email request failed');
      return { sent: false, errorName: 'network_error', errorMessage: sanitizedMsg };
    }
  }

  async checkHealth(): Promise<ResendHealthResult> {
    const apiKey = this.getApiKey();
    const senderDomain = extractSenderDomain(this.getConfiguredFrom());

    if (!apiKey) {
      return {
        healthy: true,
        domain_check: 'not_configured',
        error: 'not configured',
        sender_domain: senderDomain,
      };
    }

    const start = Date.now();
    try {
      const response = await fetch(`${RESEND_API_BASE}/domains`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      });

      const latency = Date.now() - start;
      const body = (await response.json().catch(() => ({}))) as {
        data?: Array<{ name?: string; status?: string }>;
        name?: string;
        message?: string;
      };

      if (!response.ok) {
        if (response.status === 401 && body.name === 'restricted_api_key') {
          return {
            healthy: true,
            latency,
            sender_domain: senderDomain,
            domain_check: 'skipped_sending_only_key',
            note: 'Sending-only API key configured; /domains lookup is restricted and does not verify domain status or delivery',
          };
        }
        const detail = [body.name, body.message].filter(Boolean).join(': ');
        const safeDetail = detail ? redactSecret(detail, apiKey) : '';
        return {
          healthy: false,
          latency,
          sender_domain: senderDomain,
          domain_check: 'failed',
          error: safeDetail ? `HTTP ${response.status} (${safeDetail})` : `HTTP ${response.status}`,
        };
      }

      if (senderDomain && senderDomain !== 'resend.dev' && Array.isArray(body.data)) {
        const matchingDomain = body.data.find(
          (d) => d.name?.toLowerCase() === senderDomain.toLowerCase()
        );
        if (!matchingDomain) {
          return {
            healthy: false,
            latency,
            sender_domain: senderDomain,
            domain_check: 'failed',
            error: `Sender domain '${senderDomain}' is not added in Resend`,
          };
        }
        if (matchingDomain.status !== 'verified') {
          return {
            healthy: false,
            latency,
            sender_domain: senderDomain,
            domain_check: 'failed',
            error: `Sender domain '${senderDomain}' DNS status is '${matchingDomain.status}'`,
          };
        }
      }

      return { healthy: true, latency, domain_check: 'verified', sender_domain: senderDomain };
    } catch (error) {
      return {
        healthy: false,
        latency: Date.now() - start,
        sender_domain: senderDomain,
        domain_check: 'failed',
        error: redactSecret((error as Error)?.message || 'Unknown error', apiKey),
      };
    }
  }
}

export const resendEmailService = new ResendEmailService();
