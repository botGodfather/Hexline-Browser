// Profile and match history data: Elo won or lost per match, progress to the next level, last-30 stats.
import { levelProgress } from './levels';
import { eloOf } from './shared';
import { form } from './stats';
import type { RecentMatch } from './types';

/** One match in Faceit's Elo history: the Elo after it, and when it was played (epoch ms; null when not given). */
export interface EloRow { matchId: string; elo: number | null; date: number | null }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** The rows with each match id once (its first, newest, row). */
export function dedupeEloRows(rows: EloRow[]): EloRow[] {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.matchId) && (seen.add(r.matchId), true));
}

/** Newest first when every row has a date (stable otherwise). */
function newestFirst(rows: EloRow[]): EloRow[] {
  return rows.length > 0 && rows.every((r) => r.date !== null) ? [...rows].sort((a, b) => b.date! - a.date!) : rows;
}

/** Elo won or lost in each match. Rows are newest first: delta = elo[i] − elo[i+1]; null when either Elo is missing,
 *  and for the oldest row (nothing to compare with). A repeated match id is the same match listed twice, so it is
 *  dropped before comparing (a match is never compared with itself). */
export function historyEloDeltas(rows: EloRow[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const unique = dedupeEloRows(rows);
  unique.forEach((r, i) => {
    const older = unique[i + 1]?.elo ?? null;
    out.set(r.matchId, r.elo === null || older === null ? null : Math.round(r.elo - older));
  });
  return out;
}

const known = (elo: number | null): elo is number => elo !== null && Number.isFinite(elo) && elo > 0;

function entriesOf(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  const o = obj(raw);
  if (!o) return [];
  for (const k of ['items', 'payload', 'data', 'history', 'matches']) {
    const v = o[k];
    if (Array.isArray(v)) return v;
    if (obj(v)) {
      const inner = entriesOf(v);
      if (inner.length > 0) return inner;
    }
  }
  return [];
}

function dateOf(o: Obj): number | null {
  for (const k of ['date', 'created_at', 'createdAt', 'finished_at']) {
    const v = o[k];
    const n = typeof v === 'number' ? v : typeof v === 'string' ? (/^\d+$/.test(v) ? Number(v) : Date.parse(v)) : NaN;
    // Epoch seconds (anything before 2001 in ms) become ms.
    if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
  }
  return null;
}

/** Reads Faceit's internal Elo history (`/api/stats/v1/stats/time/users/{id}/games/cs2`): an array, or one wrapped in
 *  items / payload / data, of entries with matchId or match_id and elo as a number or a string. Rows without a match
 *  id are skipped; a missing Elo is null. Newest first (sorted by date when every row has one). */
export function parseEloHistory(raw: unknown): EloRow[] {
  const rows: EloRow[] = [];
  for (const e of entriesOf(raw)) {
    const o = obj(e);
    if (!o) continue;
    const matchId = str(o.matchId ?? o.match_id);
    if (!matchId) continue;
    rows.push({ matchId, elo: eloOf(o.elo), date: dateOf(o) });
  }
  return newestFirst(rows);
}

/** Elo gained (+) or lost (−) since `since` (epoch ms): the current Elo minus the Elo after the last match before
 *  `since`. The current Elo is the newest row's when `currentElo` is unknown or was fetched (`currentAt`) before that
 *  match. 0 when no match was played since then; null when the history doesn't reach back far enough, has no dates,
 *  or the baseline match has no Elo (an older row would wrongly count that match as well). */
export function eloChange(rows: EloRow[], currentElo: number | null, since: number, currentAt?: number): number | null {
  const dated = newestFirst(dedupeEloRows(rows).filter((r) => r.date !== null));
  if (dated.length === 0) return null;
  if (!dated.some((r) => r.date! >= since)) return 0;
  const newest = dated[0];
  const stale = currentAt !== undefined && newest.date! > currentAt && newest.elo !== null;
  const now = known(currentElo) && !stale ? currentElo : newest.elo;
  const before = dated.find((r) => r.date! < since);
  if (now === null || !before || before.elo === null) return null;
  return Math.round(now - before.elo);
}

/** The highest Elo in the rows (the fetched history only, not all time); null when none has an Elo. */
export function peakElo(rows: EloRow[]): number | null {
  const elos = rows.map((r) => r.elo).filter(known);
  return elos.length === 0 ? null : Math.round(Math.max(...elos));
}

/** The history came back full (`asked` rows, so more may exist) without a dated row before `since`: worth asking for
 *  more to find the baseline. */
export function historyShort(rows: EloRow[], since: number, asked: number): boolean {
  return asked > 0 && rows.length >= asked && rows.some((r) => r.date !== null) && !rows.some((r) => r.date !== null && r.date < since);
}

/** The level's Elo range (min, max, and nextMin: the next level's first Elo, the bar's right end) and how far from min
 *  to nextMin the Elo is (0–100, whole numbers); full at level 20 (no max or nextMin). */
export function levelBar(elo: number | null): { min: number; max: number | null; nextMin: number | null; pct: number } | null {
  const e = known(elo) ? Math.round(elo) : NaN;
  const p = levelProgress(e);
  if (!p) return null;
  if (p.nextMin === null) return { min: p.min, max: null, nextMin: null, pct: 100 };
  const pct = Math.round(((e - p.min) / (p.nextMin - p.min)) * 100);
  return { min: p.min, max: p.max, nextMin: p.nextMin, pct: Math.min(100, Math.max(0, pct)) };
}

/** Average headshot % over the matches that have one, rounded; null when none has. */
export function hsMean(recent: RecentMatch[]): number | null {
  const hs = recent.map((r) => r.headshotPct).filter((n): n is number => n !== null && Number.isFinite(n));
  return hs.length === 0 ? null : Math.round(hs.reduce((s, n) => s + n, 0) / hs.length);
}

export interface ProfileStats {
  matches: number;
  wins: number;
  losses: number;
  kd: number | null;
  adr: number | null;
  hs: number | null;
  winRate: number | null;
  /** Mean K/R, two decimals. */
  kr: number | null;
  /** Mean kills per match, one decimal. */
  avgKills: number | null;
  /** 1v1 + 1v2 clutches won of those faced, summed. */
  clutch: { won: number; total: number } | null;
  /** Entry duels won of those taken, whole %. */
  entryPct: number | null;
  /** Utility damage per round, one decimal. */
  utilPerRound: number | null;
}

/** Σa / Σb over the matches that have both (b > 0 in sum), or null. */
function ratio(recent: RecentMatch[], a: (r: RecentMatch) => number | null, b: (r: RecentMatch) => number | null): number | null {
  let top = 0;
  let bottom = 0;
  for (const r of recent) {
    const x = a(r);
    const y = b(r);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    top += x;
    bottom += y;
  }
  return bottom > 0 ? top / bottom : null;
}

/** The last-30 numbers over the given recent matches; a stat no match has is null (shown as "—"). */
export function profileStats(recent: RecentMatch[]): ProfileStats {
  const f = form(recent);
  const wins = recent.filter((r) => r.win).length;
  const kills = recent.map((r) => r.kills).filter((n): n is number => n !== null && Number.isFinite(n));
  const krs = recent.map((r) => r.kr).filter((n): n is number => n !== null && Number.isFinite(n));
  const clutchRows = recent.filter((r) => r.clutchCount !== null && Number.isFinite(r.clutchCount));
  const entry = ratio(recent, (r) => r.entryWins, (r) => r.entryCount);
  const util = ratio(recent, (r) => r.utilityDamage, (r) => r.rounds);
  return {
    matches: recent.length, wins, losses: recent.length - wins, kd: f.kd, adr: f.adr, hs: hsMean(recent), winRate: f.winRate,
    kr: krs.length === 0 ? null : Math.round((krs.reduce((s, n) => s + n, 0) / krs.length) * 100) / 100,
    avgKills: kills.length === 0 ? null : Math.round((kills.reduce((s, n) => s + n, 0) / kills.length) * 10) / 10,
    clutch: clutchRows.length === 0 ? null : {
      won: clutchRows.reduce((s, r) => s + (r.clutchWins ?? 0), 0), total: clutchRows.reduce((s, r) => s + r.clutchCount!, 0),
    },
    entryPct: entry === null ? null : Math.round(entry * 100),
    utilPerRound: util === null ? null : Math.round(util * 10) / 10,
  };
}

/** "7 of 19" or "—". */
export function clutchText(c: { won: number; total: number } | null): string {
  return c ? `${c.won} of ${c.total}` : '—';
}

/** "13–9" with the player's team first (the higher score on a win, the lower on a loss), or "—" when unreadable. */
export function scoreText(score: string | null, win: boolean): string {
  const m = score ? /^\s*(\d+)\s*[/:\-–]\s*(\d+)\s*$/.exec(score) : null;
  if (!m) return '—';
  const [hi, lo] = [Number(m[1]), Number(m[2])].sort((a, b) => b - a);
  return win ? `${hi}–${lo}` : `${lo}–${hi}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number): string => String(n).padStart(2, '0');
/** Local midnight `daysAgo` days before the day of `t` (calendar days, so DST changes don't shift it). */
export function startOfDay(t: number, daysAgo = 0): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo).getTime();
}

/** When a match was played, in local time: "Today, 21:14", "Yesterday", "7 Dec", "31 Dec 2025" (not this year). */
export function whenText(ts: number, now: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  const today = startOfDay(now);
  if (ts >= today && ts < startOfDay(now, -1)) return `Today, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (ts >= startOfDay(now, 1) && ts < today) return 'Yesterday';
  const year = d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** The match room ids on the page that have no Elo history row yet, each once. */
export function unknownIds(ids: string[], known: { has(id: string): boolean }): string[] {
  return [...new Set(ids)].filter((id) => !known.has(id));
}

/** The nickname as the page shows it, when that differs from the one looked up only in case; else null. */
export function casingToTry(nickname: string, shown: string | null): string | null {
  const t = shown?.trim() ?? '';
  return t && t !== nickname && t.toLowerCase() === nickname.trim().toLowerCase() ? t : null;
}

/** "+23", "−19" (a real minus sign), "±0". */
export function deltaText(delta: number): string {
  return delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : '±0';
}

/** The match id in a match room link (…/room/{id}…), or null. */
export function matchIdFromHref(href: string): string | null {
  const m = /\/room\/([A-Za-z0-9-]+)/.exec(href);
  return m ? m[1] : null;
}
