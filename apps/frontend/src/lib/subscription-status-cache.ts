import { api } from '@/lib/api-client';
import { safeLocalStorage } from '@/lib/storage';

const STATUS_CACHE_TTL_MS = 3000;

interface CacheEntry {
  data: any;
  timestamp: number;
}

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<any>>();

function getActiveUserCacheScope(): string {
  try {
    const rawUser = safeLocalStorage.getItem('auth_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.id) return String(parsed.id);
    }
  } catch {}
  return 'anonymous';
}

/**
 * Fetch /subscription/status while deduplicating simultaneous requests across
 * DashboardLayout and page components during initial mount, scoped per user ID.
 */
export async function getSubscriptionStatusShared(
  subQuery: string = '',
  options: { force?: boolean } = {}
): Promise<any> {
  const userScope = getActiveUserCacheScope();
  const key = `${userScope}:${subQuery || '__default__'}`;

  if (!options.force) {
    const cached = responseCache.get(key);
    if (cached && Date.now() - cached.timestamp < STATUS_CACHE_TTL_MS) {
      return cached.data;
    }

    const inFlight = inFlightRequests.get(key);
    if (inFlight) {
      return inFlight;
    }
  }

  const request = api
    .get<{ data: any }>(`/subscription/status${subQuery}`)
    .then((res) => {
      responseCache.set(key, { data: res, timestamp: Date.now() });
      return res;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, request);
  return request;
}

export function clearSubscriptionStatusCache(): void {
  responseCache.clear();
  inFlightRequests.clear();
}
