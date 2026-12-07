let warmupTriggered = false;

/**
 * Wake hosted backend instances (e.g. Render free-tier) once per browser session
 * using the lightweight /health/live probe without triggering heavy external
 * dependency checks or localhost overhead.
 */
export function warmUpHostedBackend(): void {
  if (warmupTriggered || typeof window === 'undefined') return;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return;
  warmupTriggered = true;
  fetch('/api/backend/health/live', { method: 'GET' }).catch(() => {});
}
