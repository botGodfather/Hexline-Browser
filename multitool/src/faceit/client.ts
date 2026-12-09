// Faceit data through the rosvold.dev proxy: cached in memory, backs off when Faceit is busy, never throws.
import type { FaceitGameStats, FaceitHistory, FaceitLifetime, FaceitMatch, FaceitPlayer, RecentMatch } from './types';

export const PROXY_BASE = 'https://rosvold.dev/api/faceit/';
const TTL_MS = 5 * 60_000;
const STALE_MS = 60 * 60_000;
const DEFAULT_RETRY_S = 30;

export interface FaceitClient {
  get<T>(path: string, query?: Record<string, string>): Promise<T | null>;
  player(nickname: string): Promise<FaceitPlayer | null>;
  playerById(id: string): Promise<FaceitPlayer | null>;
  lifetime(id: string): Promise<FaceitLifetime | null>;
  recent(id: string, n: number): Promise<RecentMatch[] | null>;
  history(id: string, n: number): Promise<FaceitHistory | null>;
  match(id: string): Promise<FaceitMatch | null>;
  /** When the current 429 backoff ends (epoch ms); 0 or past when there is none. */
  retryAt(): number;
  /** True when the last request for this path (as passed to get; with `query`, that exact query, else any query)
   *  got a 404: the data doesn't exist, so retrying is pointless (unlike a null from backoff or a network failure).
   *  Any other answer or a network failure clears it; a call during backoff (no request) leaves it as it was. */
  notFound(path: string, query?: Record<string, string>): boolean;
}

/** A missing or non-numeric stat is null, never 0, so callers can skip it instead of averaging in a fake zero. */
const num = (v: string | undefined): number | null => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : null; };
/** The sum of the stats that are present, or null when none is. */
const sum = (s: Record<string, string>, keys: string[]): number | null => {
  const vals = keys.map((k) => num(s[k])).filter((n): n is number => n !== null);
  return vals.length === 0 ? null : vals.reduce((a, b) => a + b, 0);
};
const urlOf = (path: string, query?: Record<string, string>): string => {
  const qs = query ? new URLSearchParams(query).toString() : '';
  return PROXY_BASE + path + (qs ? '?' + qs : '');
};
const validId = (id: string): boolean => /^[A-Za-z0-9-]+$/.test(id);
const MAX_RETRY_S = 300;

export function createClient(fetchImpl: typeof fetch, now: () => number): FaceitClient {
  const cache = new Map<string, { at: number; data: unknown }>();
  const inflight = new Map<string, Promise<unknown>>();
  const missing = new Set<string>();
  let backoffUntil = 0;

  function get<T>(path: string, query?: Record<string, string>): Promise<T | null> {
    const url = urlOf(path, query);
    const pending = inflight.get(url);
    if (pending) return pending as Promise<T | null>;
    const p = load<T>(url).finally(() => inflight.delete(url));
    inflight.set(url, p);
    return p;
  }

  async function load<T>(url: string): Promise<T | null> {
    const hit = cache.get(url);
    const t = now();
    const stale = (): T | null => (hit && t - hit.at <= STALE_MS ? (hit.data as T) : null);
    if (hit && t - hit.at <= TTL_MS) return hit.data as T;
    if (t < backoffUntil) return stale();
    try {
      const res = await fetchImpl(url, { headers: { 'X-Hexline-Client': 'multitool' } });
      if (res.status === 404) missing.add(url); else missing.delete(url);
      if (res.status === 429) {
        const secs = parseFloat(res.headers.get('Retry-After') ?? '');
        backoffUntil = t + Math.min(MAX_RETRY_S, Number.isFinite(secs) && secs > 0 ? secs : DEFAULT_RETRY_S) * 1000;
        return stale();
      }
      if (!res.ok) return stale();
      const data = (await res.json()) as T;
      for (const [k, v] of cache) if (t - v.at > STALE_MS) cache.delete(k);
      cache.set(url, { at: t, data });
      return data;
    } catch {
      missing.delete(url);
      return stale();
    }
  }

  const byId = <T>(id: string, rest: string, query?: Record<string, string>): Promise<T | null> =>
    validId(id) ? get<T>(`players/${id}${rest}`, query) : Promise.resolve(null);

  return {
    get,
    player: (nickname) => get<FaceitPlayer>('players', { nickname }),
    playerById: (id) => byId<FaceitPlayer>(id, ''),
    lifetime: (id) => byId<FaceitLifetime>(id, '/stats/cs2'),
    async recent(id, n) {
      const r = await byId<FaceitGameStats>(id, '/games/cs2/stats', { offset: '0', limit: String(n) });
      if (!r || !Array.isArray(r.items)) return null;
      return r.items.map((item) => {
        const s = item?.stats ?? {};
        return {
          matchId: s['Match Id'] ?? '', win: s['Result'] === '1', kills: num(s['Kills']), deaths: num(s['Deaths']),
          kd: num(s['K/D Ratio']), adr: num(s['ADR']), headshotPct: num(s['Headshots %']), map: s['Map'] ?? '',
          createdAt: Date.parse(s['Created At'] ?? '') || 0,
          kr: num(s['K/R Ratio']), rounds: num(s['Rounds']),
          score: typeof s['Score'] === 'string' && s['Score'].trim() ? s['Score'] : null,
          clutchCount: sum(s, ['1v1Count', '1v2Count']), clutchWins: sum(s, ['1v1Wins', '1v2Wins']),
          entryCount: num(s['Entry Count']), entryWins: num(s['Entry Wins']), utilityDamage: num(s['Utility Damage']),
        };
      });
    },
    history: (id, n) => byId<FaceitHistory>(id, '/history', { game: 'cs2', offset: '0', limit: String(n) }),
    match: (id) => (validId(id) ? get<FaceitMatch>(`matches/${id}`) : Promise.resolve(null)),
    retryAt: () => backoffUntil,
    notFound(path, query) {
      if (query) return missing.has(urlOf(path, query));
      const base = PROXY_BASE + path;
      for (const url of missing) if (url === base || url.startsWith(base + '?')) return true;
      return false;
    },
  };
}
