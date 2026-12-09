// Match room data: reads Faceit's match payloads defensively and turns them into plain values the UI can show.
import type { FaceitLifetime, MapStat } from './types';
import { eloSwing, expectedScore, vetoSuggestion, type MapRow } from './stats';

export interface RosterPlayer { id: string; nickname: string; elo: number | null }
export interface Team { name: string; players: RosterPlayer[] }
export interface MapEntry { key: string; name: string }
export interface MatchInfo {
  id: string;
  /** Faceit's match state in upper case ("VOTING", "ONGOING", "FINISHED", …), "" when missing. */
  state: string;
  /** Map vote in progress. */
  voting: boolean;
  teams: [Team, Team];
  /** The map pool, in Faceit's order. Empty when the payload has none. */
  pool: MapEntry[];
  /** Normalised keys of picked / dropped maps. */
  picked: string[];
  dropped: string[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A positive finite Elo, else null (never a fake 0 or NaN). */
export function eloOf(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "de_mirage", "Mirage" and " MIRAGE " all become "mirage", so lifetime labels and vote entries line up. */
export function normaliseMap(name: string): string {
  return name.trim().toLowerCase().replace(/^de_/, '');
}

/** "de_ancient" → "Ancient". */
export function prettyMap(name: string): string {
  const k = normaliseMap(name);
  return k ? k[0].toUpperCase() + k.slice(1) : name;
}

function team(v: unknown, fallback: string): Team | null {
  const t = obj(v);
  if (!t) return null;
  const players: RosterPlayer[] = [];
  for (const p of arr(t.roster ?? t.players)) {
    const o = obj(p);
    if (!o) continue;
    const id = str(o.id ?? o.player_id ?? o.guid);
    const nickname = str(o.nickname ?? o.name);
    if (!id || !nickname) continue;
    players.push({ id, nickname, elo: eloOf(o.elo ?? o.faceit_elo) });
  }
  const name = str(t.name) || fallback;
  return { name, players };
}

function mapKeys(v: unknown): string[] {
  return arr(v).map((x) => normaliseMap(str(x) || str(obj(x)?.guid) || str(obj(x)?.class_name))).filter(Boolean);
}

/** Reads the internal `/api/match/v2/match/{id}` reply ({ payload: … }) or a Data API match. Null if unusable. */
export function parseMatch(raw: unknown): MatchInfo | null {
  const top = obj(raw);
  if (!top) return null;
  const m = 'payload' in top ? obj(top.payload) : top;
  if (!m) return null;
  const teams = obj(m.teams);
  const a = team(teams?.faction1, 'Team 1');
  const b = team(teams?.faction2, 'Team 2');
  if (!a || !b) return null;
  const state = (str(m.state) || str(m.status)).toUpperCase();
  const vote = obj(obj(m.voting)?.map);
  const pool: MapEntry[] = [];
  for (const e of arr(vote?.entities)) {
    const o = obj(e);
    const raw = o ? str(o.guid) || str(o.class_name) || str(o.game_map_id) || str(o.name) : str(e);
    const key = normaliseMap(raw);
    if (!key || pool.some((p) => p.key === key)) continue;
    pool.push({ key, name: (o && str(o.name)) || prettyMap(raw) });
  }
  return {
    id: str(m.id ?? m.match_id),
    state,
    voting: state.includes('VOTING'),
    teams: [a, b],
    pool,
    picked: mapKeys(vote?.pick),
    dropped: [...mapKeys(vote?.dropped), ...mapKeys(vote?.drop), ...mapKeys(vote?.banned)],
  };
}

/** Per-map lifetime numbers (5v5 map segments), keyed by normalised map name. Ignores anything malformed. */
export function mapStatsFromLifetime(life: FaceitLifetime | null): MapStat[] {
  const out: MapStat[] = [];
  const segments = obj(life)?.segments;
  if (!Array.isArray(segments)) return out;
  for (const s of segments) {
    const seg = obj(s);
    const stats = obj(seg?.stats);
    if (!seg || !stats || typeof seg.label !== 'string' || !seg.label) continue;
    if (seg.type !== undefined && seg.type !== 'Map') continue;
    if (seg.mode !== undefined && seg.mode !== '5v5') continue;
    const matches = parseInt(str(stats['Matches']), 10);
    if (!Number.isFinite(matches) || matches <= 0) continue;
    const wins = parseInt(str(stats['Wins']), 10);
    out.push({ map: normaliseMap(seg.label), matches, wins: Number.isFinite(wins) ? Math.min(Math.max(0, wins), matches) : 0 });
  }
  return out;
}

/** Average of the known Elos, rounded; null when none is known. */
export function teamAverage(elos: (number | null)[]): number | null {
  const known = elos.filter((e): e is number => e !== null && Number.isFinite(e));
  return known.length === 0 ? null : Math.round(known.reduce((s, e) => s + e, 0) / known.length);
}

/** Maps still open in the vote. */
export function remainingMaps(pool: string[], picked: string[], dropped: string[]): string[] {
  return pool.filter((m) => !picked.includes(m) && !dropped.includes(m));
}

/** "54%" or "—". */
export const pct = (n: number | null): string => (n === null || !Number.isFinite(n) ? '—' : `${Math.round(n)}%`);
/** A number with `digits` decimals, or "—". */
export const fixed = (n: number | null, digits: number): string => (n === null || !Number.isFinite(n) ? '—' : n.toFixed(digits));

export interface TeamSummary { avg: number | null; winChance: number | null; win: number | null; loss: number | null }

/** Average Elo, win chance % and Elo swing for one team against the other; nulls when an average is unknown. */
export function teamSummary(avg: number | null, oppAvg: number | null): TeamSummary {
  if (avg === null || oppAvg === null) return { avg, winChance: null, win: null, loss: null };
  const swing = eloSwing(avg, oppAvg);
  return { avg, winChance: Math.round(expectedScore(avg, oppAvg) * 100), win: swing.win, loss: swing.loss };
}

/** The suggested ban and pick, or null when there's nothing to tell apart (no data, or ban and pick are the same map). */
export function vetoAdvice(rows: MapRow[], remaining: string[], weAreA: boolean): { ban: string; pick: string } | null {
  const s = vetoSuggestion(rows, remaining, weAreA);
  if (!s || s.ban === s.pick) return null;
  const left = rows.filter((r) => remaining.includes(r.map));
  if (left.every((r) => r.score === 0)) return null;
  return s;
}

/** True once the match is past the stage where its roster or map can still change. */
export const settled = (state: string): boolean => /ONGOING|FINISHED|CANCELLED|ABORTED/.test(state);

export const RETRY_MIN_MS = 30_000;
export const RETRY_MAX_MS = 300_000;
export const MAX_RETRIES = 3;

/** How long to wait before reloading what failed: until the client's backoff ends, at least 30 s, at most 5 min.
 *  Null once `attempt` (0-based) reaches MAX_RETRIES. */
export function retryDelay(now: number, backoffUntil: number, attempt: number): number | null {
  if (attempt >= MAX_RETRIES) return null;
  return Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, backoffUntil - now));
}

export const MAX_POLLS = 240;
export const MAX_POLL_MISSES = 3;

/** Keep polling the live match? Not once settled, after MAX_POLLS polls, or after MAX_POLL_MISSES failures in a row. */
export function shouldPoll(state: string, polls: number, misses: number): boolean {
  return !settled(state) && polls < MAX_POLLS && misses < MAX_POLL_MISSES;
}

/** Should a timer due at `pendingDue` (null when none is pending) be re-armed to fire after `delay` from `now`?
 *  Yes when nothing is pending or the new time is sooner, so a slow recheck never holds back a quick render. */
export function rearm(pendingDue: number | null, now: number, delay: number): boolean {
  return pendingDue === null || now + delay < pendingDue;
}
