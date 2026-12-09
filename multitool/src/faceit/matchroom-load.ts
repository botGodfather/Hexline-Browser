// Match room data loading: the match (polled while the vote is on), who we are, and every player's stats, with one
// retry round after Faceit is busy. Calls onChange whenever something new arrived; never throws.
import type { FaceitClient } from './client';
import type { MapStat, RecentMatch } from './types';
import { form } from './stats';
import { hsMean } from './profile-data';
import {
  bestMap, lifetimeMatches, mapStatsFromLifetime, parseMatch, shouldPoll, type MatchInfo, type PlayerView, type RosterPlayer,
} from './matchroom-data';
import { eloOf, pageJson, retryDelay } from './shared';

export interface RoomLoadDeps {
  client: FaceitClient;
  pageFetch: typeof fetch;
  formMatches: number;
  /** The room table and boxes are on: fetch the profile Elo for players the match payload has none for, and the
   *  lifetime stats (total matches, best map). Off (map vote helper only): just the recent matches. */
  roomStats: boolean;
}

export interface RoomData {
  match: MatchInfo | null;
  /** The match couldn't be loaded (yet). */
  failed: boolean;
  me: { id: string; nickname: string } | null;
  views: Map<string, PlayerView>;
  /** Lifetime per-map numbers per player (the box's best map). */
  maps: Map<string, MapStat[]>;
  /** Each player's last RECENT_MATCHES matches, newest first: form uses the first `formMatches`, the map vote all. */
  recents: Map<string, RecentMatch[]>;
}

const API = 'https://www.faceit.com/api/';
const POLL_MS = 5000;
/** How many recent matches to load per player (the Data API's maximum page). */
export const RECENT_MATCHES = 100;

/** Starts loading. Returns the live data object and a function that stops every timer and ignores late replies. */
export function loadRoom(matchId: string, deps: RoomLoadDeps, onChange: () => void): { data: RoomData; stop: () => void } {
  const matchUrl = `${API}match/v2/match/${encodeURIComponent(matchId)}`;
  const data: RoomData = { match: null, failed: false, me: null, views: new Map(), maps: new Map(), recents: new Map() };
  let stopped = false;
  /** Players whose stats failed to load, waiting for a retry. */
  const needs = new Set<string>();
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let polls = 0;
  let misses = 0;
  let retries = 0;

  /** One reload of whatever failed, after the client's backoff; gives up after a few tries. */
  function scheduleRetry(): void {
    if (stopped || retryTimer !== undefined) return;
    const delay = retryDelay(Date.now(), deps.client.retryAt(), retries);
    if (delay === null) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      retries++;
      if (!data.match) { void start(); return; }
      const all = data.match.teams.flatMap((t) => t.players);
      for (const id of [...needs]) {
        const p = all.find((x) => x.id === id);
        if (p) void loadPlayer(p);
      }
    }, delay);
  }

  async function loadMatch(): Promise<MatchInfo | null> {
    const internal = parseMatch(await pageJson(deps.pageFetch, matchUrl));
    if (internal) return internal;
    return parseMatch(await deps.client.match(matchId));
  }

  const blank = (p: RosterPlayer): PlayerView =>
    ({ nickname: p.nickname, elo: p.elo, form: null, hs: null, matches: null, best: null, loaded: false });

  async function loadPlayer(p: RosterPlayer): Promise<void> {
    if (!data.views.has(p.id)) data.views.set(p.id, blank(p));
    let ok = false;
    try {
      const [player, recent, life] = await Promise.all([
        deps.roomStats && p.elo === null ? deps.client.playerById(p.id) : Promise.resolve(null),
        deps.client.recent(p.id, RECENT_MATCHES),
        deps.roomStats ? deps.client.lifetime(p.id) : Promise.resolve(null),
      ]);
      if (stopped) return;
      // A retry that fails again keeps whatever an earlier try loaded.
      const prev = data.views.get(p.id) ?? blank(p);
      if (recent) data.recents.set(p.id, recent);
      if (life) data.maps.set(p.id, mapStatsFromLifetime(life));
      const window = recent ? recent.slice(0, deps.formMatches) : null;
      data.views.set(p.id, {
        nickname: p.nickname,
        elo: p.elo ?? eloOf(player?.games?.cs2?.faceit_elo) ?? prev.elo,
        form: window ? form(window) : prev.form,
        hs: window ? hsMean(window) : prev.hs,
        matches: life ? lifetimeMatches(life) : prev.matches,
        best: life ? bestMap(data.maps.get(p.id) ?? []) : prev.best,
        loaded: true,
      });
      // A 404 (no CS2 stats) is final; only a null from backoff or the network is worth a retry.
      const done = (v: unknown, path: string): boolean => v !== null || deps.client.notFound(path);
      ok = done(recent, `players/${p.id}/games/cs2/stats`) && (!deps.roomStats || done(life, `players/${p.id}/stats/cs2`));
    } catch {
      if (stopped) return;
      data.views.set(p.id, { ...(data.views.get(p.id) ?? blank(p)), loaded: true });
    }
    if (ok) needs.delete(p.id);
    else { needs.add(p.id); scheduleRetry(); }
    onChange();
  }

  async function loadMe(): Promise<void> {
    const raw = await pageJson(deps.pageFetch, `${API}users/v1/sessions/me`);
    const p = (raw && typeof raw === 'object' ? ((raw as { payload?: unknown }).payload ?? raw) : null) as Record<string, unknown> | null;
    const id = typeof p?.id === 'string' ? p.id : typeof p?.guid === 'string' ? p.guid : '';
    const nickname = typeof p?.nickname === 'string' ? p.nickname : '';
    if (!stopped && (id || nickname)) { data.me = { id, nickname }; onChange(); }
  }

  function nextPoll(): void {
    if (!stopped && shouldPoll(data.match?.state ?? '', polls, misses)) pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  async function poll(): Promise<void> {
    polls++;
    const next = parseMatch(await pageJson(deps.pageFetch, matchUrl));
    if (stopped) return;
    const match = data.match;
    if (!next) misses++;
    else if (match) {
      misses = 0;
      const changed = next.state !== match.state || next.voting !== match.voting
        || next.picked.join() !== match.picked.join() || next.dropped.join() !== match.dropped.join()
        || JSON.stringify(next.by) !== JSON.stringify(match.by) || next.turn !== match.turn || next.action !== match.action
        || next.teams.some((t, i) => t.players.map((p) => p.party).join() !== match.teams[i].players.map((p) => p.party).join());
      for (const t of next.teams) for (const p of t.players) if (!data.views.has(p.id)) void loadPlayer(p);
      data.match = next;
      if (changed) onChange();
    }
    nextPoll();
  }

  async function start(): Promise<void> {
    const m = await loadMatch();
    if (stopped) return;
    if (!m) { data.failed = true; onChange(); scheduleRetry(); return; }
    data.match = m;
    data.failed = false;
    onChange();
    void loadMe();
    for (const t of m.teams) for (const p of t.players) void loadPlayer(p);
    nextPoll();
  }

  void start();
  return {
    data,
    stop: () => {
      stopped = true;
      clearTimeout(pollTimer);
      clearTimeout(retryTimer);
    },
  };
}
