// Profile and match history data: Elo won or lost per match, progress to the next level, last-30 stats.
import { levelProgress } from './levels';
import { eloOf } from './shared';
import { form } from './stats';
import type { RecentMatch } from './types';

export interface EloRow { matchId: string; elo: number | null }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Elo won or lost in each match. Rows are newest first: delta = elo[i] − elo[i+1]; null when either Elo is missing,
 *  and for the oldest row (nothing to compare with). A repeated match id keeps its first (newest) delta. */
export function historyEloDeltas(rows: EloRow[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  rows.forEach((r, i) => {
    if (out.has(r.matchId)) return;
    const older = rows[i + 1]?.elo ?? null;
    out.set(r.matchId, r.elo === null || older === null ? null : Math.round(r.elo - older));
  });
  return out;
}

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
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Reads Faceit's internal Elo history (`/api/stats/v1/stats/time/users/{id}/games/cs2`): an array, or one wrapped in
 *  items / payload / data, of entries with matchId or match_id and elo as a number or a string. Rows without a match
 *  id are skipped; a missing Elo is null. Newest first (sorted by date when every row has one). */
export function parseEloHistory(raw: unknown): EloRow[] {
  const rows: (EloRow & { date: number | null })[] = [];
  for (const e of entriesOf(raw)) {
    const o = obj(e);
    if (!o) continue;
    const matchId = str(o.matchId ?? o.match_id);
    if (!matchId) continue;
    rows.push({ matchId, elo: eloOf(o.elo), date: dateOf(o) });
  }
  if (rows.length > 0 && rows.every((r) => r.date !== null)) rows.sort((a, b) => b.date! - a.date!);
  return rows.map(({ matchId, elo }) => ({ matchId, elo }));
}

const known = (elo: number | null): elo is number => elo !== null && Number.isFinite(elo) && elo > 0;

/** "151 Elo to level 9", "Top level" at level 20, or null when the Elo is unknown (no fake level). */
export function nextLevelText(elo: number | null): string | null {
  const p = known(elo) ? levelProgress(Math.round(elo)) : null;
  if (!p) return null;
  return p.toNext === null ? 'Top level' : `${p.toNext} Elo to level ${p.level + 1}`;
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

export interface ProfileStats { matches: number; kd: number | null; adr: number | null; hs: number | null; winRate: number | null }

/** K/D, ADR, HS % and win rate over the given recent matches. */
export function profileStats(recent: RecentMatch[]): ProfileStats {
  const f = form(recent);
  return { matches: recent.length, kd: f.kd, adr: f.adr, hs: hsMean(recent), winRate: f.winRate };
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
