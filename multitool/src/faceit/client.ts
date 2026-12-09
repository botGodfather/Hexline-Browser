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
}

const num = (v: string | undefined): number => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : 0; };

export function createClient(fetchImpl: typeof fetch, now: () => number): FaceitClient {
  const cache = new Map<string, { at: number; data: unknown }>();
  let backoffUntil = 0;

  async function get<T>(path: string, query?: Record<string, string>): Promise<T | null> {
    const qs = query ? new URLSearchParams(query).toString() : '';
    const url = PROXY_BASE + path + (qs ? '?' + qs : '');
    const hit = cache.get(url);
    const t = now();
    const stale = (): T | null => (hit && t - hit.at <= STALE_MS ? (hit.data as T) : null);
    if (hit && t - hit.at <= TTL_MS) return hit.data as T;
    if (t < backoffUntil) return stale();
    try {
      const res = await fetchImpl(url, { headers: { 'X-Hexline-Client': 'multitool' } });
      if (res.status === 429) {
        const secs = parseFloat(res.headers.get('Retry-After') ?? '');
        backoffUntil = t + (Number.isFinite(secs) && secs > 0 ? secs : DEFAULT_RETRY_S) * 1000;
        return stale();
      }
      if (!res.ok) return stale();
      const data = (await res.json()) as T;
      cache.set(url, { at: t, data });
      return data;
    } catch {
      return stale();
    }
  }

  return {
    get,
    player: (nickname) => get<FaceitPlayer>('players', { nickname }),
    playerById: (id) => get<FaceitPlayer>(`players/${encodeURIComponent(id)}`),
    lifetime: (id) => get<FaceitLifetime>(`players/${encodeURIComponent(id)}/stats/cs2`),
    async recent(id, n) {
      const r = await get<FaceitGameStats>(`players/${encodeURIComponent(id)}/games/cs2/stats`, { offset: '0', limit: String(n) });
      if (!r) return null;
      return r.items.map(({ stats: s }) => ({
        matchId: s['Match Id'] ?? '', win: s['Result'] === '1', kills: num(s['Kills']), deaths: num(s['Deaths']),
        kd: num(s['K/D Ratio']), adr: num(s['ADR']), headshotPct: num(s['Headshots %']), map: s['Map'] ?? '',
        createdAt: Date.parse(s['Created At'] ?? '') || 0,
      }));
    },
    history: (id, n) => get<FaceitHistory>(`players/${encodeURIComponent(id)}/history`, { game: 'cs2', offset: '0', limit: String(n) }),
    match: (id) => get<FaceitMatch>(`matches/${encodeURIComponent(id)}`),
  };
}
