// Match room data: reads Faceit's match payloads defensively and turns them into plain values the UI can show.
import type { FaceitLifetime, MapStat } from './types';
import { eloSwing, expectedScore, vetoSuggestion, type Form, type MapRow } from './stats';
import { levelProgress } from './levels';
import { eloOf, normaliseMap } from './shared';

export { eloOf, fixed, normaliseMap, pct, rearm, retryDelay, MAX_RETRIES, RETRY_MAX_MS, RETRY_MIN_MS } from './shared';

/** `party`: the premade party id from Faceit's internal payload (inferred field names), null when absent. */
export interface RosterPlayer { id: string; nickname: string; elo: number | null; party: string | null }
export interface BestMap { map: string; name: string; winRate: number; matches: number }
/** One player's numbers for the room table and box. `loaded` is false until the first load finished (ok or not). */
export interface PlayerView {
  nickname: string;
  elo: number | null;
  form: Form | null;
  hs: number | null;
  /** Lifetime matches. */
  matches: number | null;
  best: BestMap | null;
  loaded: boolean;
}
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
  /** Which team (0 = faction1, 1 = faction2) dropped or picked a map, by map key, where the payload says. */
  by: Record<string, Side>;
  /** Whose turn it is in the vote, null when the payload doesn't say. */
  turn: Side | null;
  /** What the current turn does, when the payload says; null means a ban (Faceit 5v5 drops until one map is left). */
  action: 'pick' | null;
}
export type Side = 0 | 1;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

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
    const party = obj(o.party);
    players.push({
      id, nickname, elo: eloOf(o.elo ?? o.faceit_elo),
      party: str(o.partyId ?? o.party_id ?? party?.id ?? party?.partyId) || null,
    });
  }
  const name = str(t.name) || fallback;
  return { name, players };
}

const entityKey = (x: unknown): string => {
  const o = obj(x);
  return normaliseMap(o ? str(o.guid) || str(o.class_name) || str(o.game_map_id) || str(o.name) : str(x));
};

/** "faction1"/"faction2", 1/2, or a team's own id → 0/1; anything else null. */
function sideOf(v: unknown, ids: string[]): Side | null {
  const o = obj(v);
  const s = str(o ? o.faction ?? o.side ?? o.id : v).toLowerCase();
  if (!s) return null;
  if (s === 'faction1' || s === '1') return 0;
  if (s === 'faction2' || s === '2') return 1;
  const i = ids.indexOf(s);
  return i === -1 ? null : (i as Side);
}

const DROP = /^(drop|dropped|ban|banned)$/i;
const PICK = /^(pick|picked|selected)$/i;
const chooser = (o: Obj | null): unknown => o?.selected_by ?? o?.selectedBy ?? o?.dropped_by ?? o?.picked_by ?? o?.faction;

/** Picked and dropped keys, who chose each, the current turn and action, from the vote object. Unknown parts stay
 *  empty or null. */
function voteState(vote: Obj | null, ids: string[]): Pick<MatchInfo, 'picked' | 'dropped' | 'by' | 'turn' | 'action'> {
  const picked = new Set<string>();
  const dropped = new Set<string>();
  const by: Record<string, Side> = {};
  const note = (x: unknown, into: Set<string> | null): void => {
    const key = entityKey(x);
    if (!key) return;
    const o = obj(x);
    const status = str(o?.status);
    const set = into ?? (DROP.test(status) ? dropped : PICK.test(status) ? picked : null);
    if (!set) return;
    set.add(key);
    const side = sideOf(chooser(o), ids);
    if (side !== null) by[key] = side;
  };
  for (const e of arr(vote?.entities)) note(e, null);
  for (const e of arr(vote?.pick)) note(e, picked);
  for (const f of ['dropped', 'drop', 'banned']) for (const e of arr(vote?.[f])) note(e, dropped);
  const turnRaw = vote?.current_turn ?? vote?.currentTurn ?? vote?.turn ?? vote?.current_voter;
  const act = str(vote?.current_action ?? vote?.action).toLowerCase();
  return { picked: [...picked], dropped: [...dropped], by, turn: sideOf(turnRaw, ids), action: act === 'pick' ? 'pick' : null };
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
    const key = entityKey(e);
    if (!key || pool.some((p) => p.key === key)) continue;
    pool.push({ key, name: (o && str(o.name)) || prettyMap(raw) });
  }
  const ids = [teams?.faction1, teams?.faction2].map((t) => str(obj(t)?.id ?? obj(t)?.faction_id).toLowerCase());
  return {
    id: str(m.id ?? m.match_id),
    state,
    voting: state.includes('VOTING'),
    teams: [a, b],
    pool,
    ...voteState(vote, ids),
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

export const MAX_POLLS = 240;
export const MAX_POLL_MISSES = 3;

/** Keep polling the live match? Not once settled, after MAX_POLLS polls, or after MAX_POLL_MISSES failures in a row. */
export function shouldPoll(state: string, polls: number, misses: number): boolean {
  return !settled(state) && polls < MAX_POLLS && misses < MAX_POLL_MISSES;
}

// ---- Match room table and player boxes (Hexline design §2.1 / §2.2) ----

/** Lifetime "Matches" (digits only, so "1,204" reads too); null when missing or unreadable. */
export function lifetimeMatches(life: FaceitLifetime | null): number | null {
  const raw = str(obj(obj(life)?.lifetime)?.['Matches']).replace(/[\s,.]/g, '');
  return /^\d+$/.test(raw) ? parseInt(raw, 10) : null;
}

/** NEW tag: under 100 matches. Never for an unknown count. */
export const isNew = (matches: number | null): boolean => matches !== null && matches < 100;

export const BEST_MAP_MIN = 10;

/** The map with the highest win rate among those with at least BEST_MAP_MIN matches (ties: more matches); null when
 *  none qualifies. */
export function bestMap(stats: MapStat[]): BestMap | null {
  let best: MapStat | null = null;
  for (const s of stats) {
    if (s.matches < BEST_MAP_MIN) continue;
    const rate = s.wins / s.matches;
    const top = best ? best.wins / best.matches : -1;
    if (rate > top || (rate === top && best && s.matches > best.matches)) best = s;
  }
  if (!best) return null;
  return { map: best.map, name: prettyMap(best.map), winRate: Math.round((best.wins / best.matches) * 100), matches: best.matches };
}

/** Letters A, B, … for players who queued together: parties of two or more, lettered in roster order across the match. */
export function partyLetters(teams: Team[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const t of teams) for (const p of t.players) if (p.party) count.set(p.party, (count.get(p.party) ?? 0) + 1);
  const letterOf = new Map<string, string>();
  const out = new Map<string, string>();
  for (const t of teams) for (const p of t.players) {
    if (!p.party || (count.get(p.party) ?? 0) < 2) continue;
    if (!letterOf.has(p.party)) letterOf.set(p.party, String.fromCharCode(65 + (letterOf.size % 26)));
    out.set(p.id, letterOf.get(p.party)!);
  }
  return out;
}

/** Can the room block go just above this element (the one holding both teams' cards)? Never the page root or main,
 *  nor anything holding the site's nav or header: the block would land above Faceit's own chrome. */
export function roomHostAllowed(tag: string, holdsChrome: boolean): boolean {
  return !['body', 'html', 'main'].includes(tag.toLowerCase()) && !holdsChrome;
}

export const MIN_ROOM_WIDTH = 700;
/** Did the room block get room enough there (not squeezed into a column)? */
export const roomFits = (width: number): boolean => Number.isFinite(width) && width >= MIN_ROOM_WIDTH;

/** K/D shown green from 1.10. */
export const kdGood = (kd: number | null): boolean => kd !== null && kd >= 1.1;

/** A whole number ("92") or "—". */
export const intText = (n: number | null): string => (n === null || !Number.isFinite(n) ? '—' : String(Math.round(n)));

/** The last five results (form is newest first) in display order: oldest left, newest right. */
export const formBars = (results: ('W' | 'L')[] | null): ('W' | 'L')[] => (results ?? []).slice(0, 5).reverse();

/** 1204 → "1 204". */
export const thousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Total matches as "1 204 M", null when unknown. */
export const matchesText = (n: number | null): string | null => (n === null ? null : `${thousands(n)} M`);

/** "121 to 12", "Top level" at level 20, null for an unknown Elo. */
export function toNextText(elo: number | null): string | null {
  const p = elo === null || !Number.isFinite(elo) ? null : levelProgress(Math.round(elo));
  if (!p) return null;
  return p.toNext === null ? 'Top level' : `${p.toNext} to ${p.level + 1}`;
}

/** "+20" (sign 1) or "−30" (sign −1, a real minus); "—" when unknown. */
export const swingText = (n: number | null, sign: 1 | -1): string => (n === null ? '—' : `${sign > 0 ? '+' : '−'}${n}`);

export const roomFootnote = (n: number): string =>
  `From the teams’ average Elo. K/D, ADR, win rate and form over the last ${n} matches.`;

/** The lobby legend for the tags actually shown; null when none is. */
export function lobbyLegend(parties: boolean, fresh: boolean): string | null {
  const parts = [parties ? 'Letters mark players who queued together.' : '', fresh ? 'NEW: under 100 matches.' : ''].filter(Boolean);
  return parts.length === 0 ? null : parts.join(' ');
}
