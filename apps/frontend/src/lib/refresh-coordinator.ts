import axios from 'axios';
import { safeLocalStorage } from '@/lib/storage';

export interface StoredAuthTokens {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
}

const AUTH_TOKENS_KEY = 'auth_tokens';
const AUTH_USER_KEY = 'auth_user';
const AUTH_EPOCH_KEY = 'reviewai_auth_epoch';
const REFRESH_LOCK_NAME = 'reviewai_auth_refresh_lock';
const LEASE_STORAGE_KEY = 'reviewai_refresh_lease';
const LEASE_TTL_MS = 10000;

export const TOKENS_UPDATED_EVENT = 'reviewai_tokens_updated';

let inTabRefreshPromise: Promise<StoredAuthTokens> | null = null;

function readJson<T>(key: string): T | null {
  try {
    const raw = safeLocalStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function getCurrentUserId(): string | null {
  const u = readJson<{ id?: string }>(AUTH_USER_KEY);
  return u?.id ? String(u.id) : null;
}

export function getAuthEpoch(): string {
  return safeLocalStorage.getItem(AUTH_EPOCH_KEY) || '0';
}

export function bumpAuthEpoch(): string {
  const next = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  safeLocalStorage.setItem(AUTH_EPOCH_KEY, next);
  return next;
}

function normalizeTokens(tokens: StoredAuthTokens): StoredAuthTokens {
  const now = Date.now();
  const expiresAt =
    typeof tokens.expires_at === 'number' && tokens.expires_at > now
      ? tokens.expires_at
      : now + (Number(tokens.expires_in) || 900) * 1000;
  return {
    ...tokens,
    expires_at: expiresAt,
    token_type: tokens.token_type || 'Bearer',
  };
}

function isTokenStillFresh(tokens: StoredAuthTokens | null): boolean {
  if (!tokens?.access_token || !tokens?.refresh_token) return false;
  const expiresAt =
    typeof tokens.expires_at === 'number'
      ? tokens.expires_at
      : 0;
  return expiresAt > Date.now() + 5000;
}

async function withCrossTabLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(REFRESH_LOCK_NAME, { mode: 'exclusive' }, fn);
  }

  // Safe localStorage lease fallback when navigator.locks is unavailable
  const ownerId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const waitStart = Date.now();

  while (Date.now() - waitStart < LEASE_TTL_MS + 2000) {
    const now = Date.now();
    const existing = readJson<{ owner: string; expiresAt: number }>(LEASE_STORAGE_KEY);
    if (!existing || existing.expiresAt <= now) {
      safeLocalStorage.setItem(
        LEASE_STORAGE_KEY,
        JSON.stringify({ owner: ownerId, expiresAt: now + LEASE_TTL_MS })
      );
      // Brief re-check to reduce race window on storage-only fallback
      await new Promise((r) => setTimeout(r, 15));
      const confirmed = readJson<{ owner: string; expiresAt: number }>(LEASE_STORAGE_KEY);
      if (confirmed?.owner === ownerId) {
        try {
          return await fn();
        } finally {
          const current = readJson<{ owner: string }>(LEASE_STORAGE_KEY);
          if (current?.owner === ownerId) {
            safeLocalStorage.removeItem(LEASE_STORAGE_KEY);
          }
        }
      }
    }
    await new Promise((r) => setTimeout(r, 35 + Math.floor(Math.random() * 25)));
  }

  // Last-resort lock timeout recovery: run inside caller only if lease stalled past TTL
  return fn();
}

export async function refreshSessionTokens(apiBaseUrl: string): Promise<StoredAuthTokens> {
  if (inTabRefreshPromise) {
    return inTabRefreshPromise;
  }

  const initialEpoch = getAuthEpoch();
  const initialUserId = getCurrentUserId();
  const initialTokens = readJson<StoredAuthTokens>(AUTH_TOKENS_KEY);

  if (!initialTokens?.refresh_token) {
    throw new Error('No refresh token available');
  }

  const run = withCrossTabLock(async () => {
    const preLockEpoch = getAuthEpoch();
    const preLockUserId = getCurrentUserId();
    const preLockTokens = readJson<StoredAuthTokens>(AUTH_TOKENS_KEY);

    if (!preLockTokens?.refresh_token || preLockEpoch !== initialEpoch || preLockUserId !== initialUserId) {
      throw new Error('Session changed before refresh lock acquired');
    }

    // Another tab or caller already rotated this token while we waited for the lock -> reuse it!
    if (
      preLockTokens.refresh_token !== initialTokens.refresh_token &&
      isTokenStillFresh(preLockTokens)
    ) {
      return preLockTokens;
    }

    const response = await axios.post(`${apiBaseUrl}/auth/refresh`, {
      refresh_token: preLockTokens.refresh_token,
    });
    const rawNewTokens = response.data?.data as StoredAuthTokens | undefined;
    if (!rawNewTokens?.access_token || !rawNewTokens?.refresh_token) {
      throw new Error('Invalid refresh response');
    }

    // Re-check session epoch, active user, and storage BEFORE persisting (prevents stale response overwrite)
    const postEpoch = getAuthEpoch();
    const postUserId = getCurrentUserId();
    const postTokens = readJson<StoredAuthTokens>(AUTH_TOKENS_KEY);

    if (
      postEpoch !== initialEpoch ||
      postUserId !== initialUserId ||
      !postTokens
    ) {
      throw new Error('Stale refresh response discarded after logout or account switch');
    }

    const normalized = normalizeTokens(rawNewTokens);
    safeLocalStorage.setItem(AUTH_TOKENS_KEY, JSON.stringify(normalized));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(TOKENS_UPDATED_EVENT, { detail: normalized }));
    }
    return normalized;
  }).finally(() => {
    inTabRefreshPromise = null;
  });

  inTabRefreshPromise = run;
  return run;
}
