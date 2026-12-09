// Helpers every Faceit page tool shares: number formatting, retry timing, render timer re-arming, page-side fetch.

/** A positive finite Elo, else null (never a fake 0 or NaN). */
export function eloOf(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "de_mirage", "Mirage" and " MIRAGE " all become "mirage", so map names from every source line up. */
export function normaliseMap(name: string): string {
  return name.trim().toLowerCase().replace(/^de_/, '');
}

/** "54%" or "—". */
export const pct = (n: number | null): string => (n === null || !Number.isFinite(n) ? '—' : `${Math.round(n)}%`);
/** A number with `digits` decimals, or "—". */
export const fixed = (n: number | null, digits: number): string => (n === null || !Number.isFinite(n) ? '—' : n.toFixed(digits));

export const RETRY_MIN_MS = 30_000;
export const RETRY_MAX_MS = 300_000;
export const MAX_RETRIES = 3;

/** How long to wait before reloading what failed: until the client's backoff ends, at least 30 s, at most 5 min.
 *  Null once `attempt` (0-based) reaches MAX_RETRIES. */
export function retryDelay(now: number, backoffUntil: number, attempt: number): number | null {
  if (attempt >= MAX_RETRIES) return null;
  return Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, backoffUntil - now));
}

/** Should a timer due at `pendingDue` (null when none is pending) be re-armed to fire after `delay` from `now`?
 *  Yes when nothing is pending or the new time is sooner, so a slow recheck never holds back a quick render. */
export function rearm(pendingDue: number | null, now: number, delay: number): boolean {
  return pendingDue === null || now + delay < pendingDue;
}

/** GET a faceit.com JSON endpoint as the page (same-origin, the user's session). `onError` on any failure (default
 *  null); `onNotFound` on a 404 (default null), so a caller can tell "doesn't exist" from "try again"; `onDenied` on a
 *  401 or 403 (default: `onError`). */
export async function pageJson(pageFetch: typeof fetch, url: string, onNotFound: unknown = null,
  onError: unknown = null, onDenied: unknown = onError): Promise<unknown> {
  try {
    const res = await pageFetch(url, { credentials: 'include' });
    if (res.status === 404) return onNotFound;
    if (res.status === 401 || res.status === 403) return onDenied;
    // Parse in our own compartment, so nothing from the page object graph leaks into ours.
    return res.ok ? JSON.parse(await res.text()) : onError;
  } catch {
    return onError;
  }
}
