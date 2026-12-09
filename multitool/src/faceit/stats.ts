import type { RecentMatch, MapStat } from './types';
import { normaliseMap } from './shared';

export type MatchRow = RecentMatch;

export interface MapRow {
  map: string;
  aWinRate: number | null;
  aMatches: number;
  bWinRate: number | null;
  bMatches: number;
  /** Sample-size-weighted difference (A − B), only for choosing suggestions. */
  score: number;
  /** A − B in percentage points: the difference of the two rounded rates shown; null when a side has no data. */
  edge: number | null;
}

/** Elo expected score for A against B. */
export function expectedScore(eloA: number, eloB: number): number {
  return 1 / (1 + 10 ** ((eloB - eloA) / 400));
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Estimated Elo gained on a win / lost on a loss for a team average against an opposing average. */
export function eloSwing(teamAvg: number, oppAvg: number): { win: number; loss: number } {
  const e = expectedScore(teamAvg, oppAvg);
  return { win: clamp(Math.round(50 * (1 - e)), 5, 45), loss: clamp(Math.round(50 * e), 5, 45) };
}

export interface Form {
  kd: number | null;
  adr: number | null;
  winRate: number | null;
  results: ('W' | 'L')[];
}

/** Recent form. Rows are newest first; null stats are skipped, never counted as 0. */
export function form(recent: MatchRow[]): Form {
  let kills = 0;
  let deaths = 0;
  let kdRows = 0;
  let adrSum = 0;
  let adrRows = 0;
  let wins = 0;
  for (const r of recent) {
    if (r.kills !== null && r.deaths !== null) {
      kills += r.kills;
      deaths += r.deaths;
      kdRows++;
    }
    if (r.adr !== null) {
      adrSum += r.adr;
      adrRows++;
    }
    if (r.win) wins++;
  }
  const kd = kdRows === 0 ? null : Math.round((deaths === 0 ? kills : kills / deaths) * 100) / 100;
  const adr = adrRows === 0 ? null : Math.round((adrSum / adrRows) * 10) / 10;
  const winRate = recent.length === 0 ? null : Math.round((wins / recent.length) * 100);
  return { kd, adr, winRate, results: recent.map(r => (r.win ? 'W' : 'L')) };
}

/** One player's per-map numbers from their recent matches (map names normalised; rows without a map skipped). */
export function mapStatsFromRecent(recent: RecentMatch[]): MapStat[] {
  const by = new Map<string, MapStat>();
  for (const r of recent) {
    const map = normaliseMap(typeof r.map === 'string' ? r.map : '');
    if (!map) continue;
    const s = by.get(map) ?? { map, matches: 0, wins: 0 };
    s.matches++;
    if (r.win) s.wins++;
    by.set(map, s);
  }
  return [...by.values()];
}

/** A team on one map: the mean of its players' win rates (players with at least one match there), matches summed. */
function teamMap(team: MapStat[][], map: string): { winRate: number | null; matches: number } {
  let matches = 0;
  const rates: number[] = [];
  for (const player of team) {
    let n = 0;
    let w = 0;
    for (const s of player) {
      if (s.map === map) {
        n += s.matches;
        w += s.wins;
      }
    }
    if (n > 0) rates.push((w / n) * 100);
    matches += n;
  }
  return { winRate: rates.length === 0 ? null : rates.reduce((x, y) => x + y, 0) / rates.length, matches };
}

/** Per-map comparison of two teams, one row per map in the pool (pool order). */
export function mapTable(teamA: MapStat[][], teamB: MapStat[][], pool: string[]): MapRow[] {
  return pool.map(map => {
    const a = teamMap(teamA, map);
    const b = teamMap(teamB, map);
    const diff = (a.winRate ?? 50) - (b.winRate ?? 50);
    const score = diff * Math.min(1, a.matches / 3) * Math.min(1, b.matches / 3) + 0; // + 0 turns -0 into 0
    // From the rounded rates, so the column always equals the difference of the two percentages next to it.
    const edge = a.winRate === null || b.winRate === null ? null : Math.round(a.winRate) - Math.round(b.winRate);
    return { map, aWinRate: a.winRate, aMatches: a.matches, bWinRate: b.winRate, bMatches: b.matches, score, edge };
  });
}

/** Ban the map worst for us and pick the best, among the remaining maps. Null when none remain. */
export function vetoSuggestion(rows: MapRow[], remaining: string[], weAreA: boolean): { ban: string; pick: string } | null {
  const sign = weAreA ? 1 : -1;
  const left = rows.filter(r => remaining.includes(r.map));
  if (left.length === 0) return null;
  let ban = left[0];
  let pick = left[0];
  for (const r of left) {
    if (sign * r.score < sign * ban.score) ban = r;
    if (sign * r.score > sign * pick.score) pick = r;
  }
  return { ban: ban.map, pick: pick.map };
}
