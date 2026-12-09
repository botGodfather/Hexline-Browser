// Map vote helper data (Hexline design §2.3): the vote step, EDGE, row tags, the suggestion sentence and the footnote,
// as plain values the card can show. Pure: no DOM.
import type { MapRow } from './stats';
import { remainingMaps, vetoAdvice, type MatchInfo, type Side } from './matchroom-data';

export interface VoteStep { kind: 'ban' | 'pick'; n: number; total: number; ourTurn: boolean | null }

/** Where the vote is: ban n of pool − 1 (n = maps dropped + 1). `ourTurn` is null unless both the turn and our team
 *  are known. Null when there's no vote on, no pool, or nothing left to vote on. */
export function voteStep(m: Pick<MatchInfo, 'voting' | 'pool' | 'dropped' | 'turn' | 'action'>, ours: Side | null): VoteStep | null {
  if (!m.voting || m.pool.length < 2) return null;
  const keys = new Set(m.pool.map((p) => p.key));
  const n = new Set(m.dropped.filter((k) => keys.has(k))).size + 1;
  const total = m.pool.length - 1;
  if (n > total) return null;
  const ourTurn = m.turn === null || ours === null ? null : m.turn === ours;
  return { kind: m.action === 'pick' ? 'pick' : 'ban', n, total, ourTurn };
}

/** "YOUR TURN · BAN 1 OF 6", "BAN 3 OF 6" (turn unknown or theirs), "YOUR TURN · PICK"; null without a step. */
export function stepText(s: VoteStep | null): string | null {
  if (!s) return null;
  const what = s.kind === 'pick' ? 'PICK' : `BAN ${s.n} OF ${s.total}`;
  return s.ourTurn ? `YOUR TURN · ${what}` : what;
}

/** Our edge on a map in points (the row is A − B): flipped when we are team B, never a negative zero. */
export function edgeFor(r: MapRow, weAreA: boolean): number | null {
  if (r.edge === null) return null;
  return weAreA ? r.edge : 0 - r.edge;
}

/** "+11", "−3" (a real minus), "±0", or "—" when unknown. */
export function edgeText(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0';
}

/** One map as the sentence needs it: our and their win rate (%) and matches. */
export interface MapSide { name: string; ours: number | null; ourN: number; theirs: number | null; theirN: number }

const games = (n: number): string => (n === 1 ? '1 match' : `${n} matches`);
const p = (n: number): string => `${Math.round(n)}%`;

/** The one-sentence suggestion: `lead` (shown bright) and the rest. Parts we have no numbers for are left out.
 *  `team` names the team the advice is for when we can't tell which one is ours. */
export function vetoSentence(kind: 'ban' | 'pick', ban: MapSide, pick: MapSide, team: string | null): { lead: string; rest: string } {
  const prefix = team === null ? '' : `For ${team}: `;
  const parts: string[] = [];
  if (kind === 'pick') {
    if (pick.ours !== null) parts.push(`You win ${p(pick.ours)} there over ${games(pick.ourN)}${pick.theirs !== null ? `, they ${p(pick.theirs)}` : ''}.`);
    else if (pick.theirs !== null) parts.push(`They win ${p(pick.theirs)} there over ${games(pick.theirN)}.`);
    return { lead: `${prefix}Pick ${pick.name}.`, rest: parts.join(' ') };
  }
  if (ban.theirs !== null) parts.push(`They win ${p(ban.theirs)} there over ${games(ban.theirN)}${ban.ours !== null ? `, you ${p(ban.ours)}` : ''}.`);
  else if (ban.ours !== null) parts.push(`You win ${p(ban.ours)} there over ${games(ban.ourN)}.`);
  if (pick.name !== ban.name) parts.push(`${pick.name} is your best map, so keep it for the pick.`);
  return { lead: `${prefix}Ban ${ban.name}.`, rest: parts.join(' ') };
}

export const vetoFootnote = (n: number): string =>
  `Win rates per map over each player’s last ${n} matches, averaged per team. Faceit’s own buttons do the voting.`;

export interface VetoRowView {
  key: string;
  name: string;
  /** Our / their win rate in % (unrounded) and matches. */
  ours: number | null;
  ourN: number;
  theirs: number | null;
  theirN: number;
  edge: string;
  /** Sign of the edge for colouring. */
  trend: 'up' | 'down' | 'even' | null;
  /** Suggestion tag on an open map. */
  tag: 'pick' | 'ban' | null;
  state: 'open' | 'banned' | 'picked';
  /** "BANNED BY THEM" / "BANNED BY US" / "BANNED" / "PICKED" on a closed map. */
  mark: string | null;
}

export interface VetoView {
  step: string | null;
  oursLabel: string;
  theirsLabel: string;
  rows: VetoRowView[];
  sentence: { lead: string; rest: string } | null;
  footnote: string;
}

/** Everything the vote card shows. `us` is our team (null: unknown, then the left/first team is treated as ours and
 *  named). `recentN` is how many recent matches per player the rates come from. */
export function vetoView(m: MatchInfo, rows: MapRow[], us: Side | null, recentN: number): VetoView {
  const weAreA = us !== 1;
  const mine: Side = weAreA ? 0 : 1;
  const keys = m.pool.map((e) => e.key);
  const remaining = remainingMaps(keys, m.picked, m.dropped);
  const advice = vetoAdvice(rows, remaining, weAreA);
  const step = voteStep(m, us);
  const nameOf = (k: string): string => m.pool.find((e) => e.key === k)?.name ?? k;
  const sideOf = (r: MapRow): MapSide => ({
    name: nameOf(r.map),
    ours: weAreA ? r.aWinRate : r.bWinRate, ourN: weAreA ? r.aMatches : r.bMatches,
    theirs: weAreA ? r.bWinRate : r.aWinRate, theirN: weAreA ? r.bMatches : r.aMatches,
  });
  const byText = (k: string): string => {
    const who = m.by[k];
    if (who === undefined) return 'BANNED';
    if (us === null) return `BANNED BY ${m.teams[who].name.toUpperCase()}`;
    return who === mine ? 'BANNED BY US' : 'BANNED BY THEM';
  };
  const out: VetoRowView[] = rows.map((r) => {
    const s = sideOf(r);
    const e = edgeFor(r, weAreA);
    const state = m.picked.includes(r.map) ? 'picked' : m.dropped.includes(r.map) ? 'banned' : 'open';
    return {
      key: r.map, name: s.name, ours: s.ours, ourN: s.ourN, theirs: s.theirs, theirN: s.theirN,
      edge: edgeText(e), trend: e === null ? null : e > 0 ? 'up' : e < 0 ? 'down' : 'even',
      tag: state !== 'open' || !advice ? null : advice.pick === r.map ? 'pick' : advice.ban === r.map ? 'ban' : null,
      state, mark: state === 'picked' ? 'PICKED' : state === 'banned' ? byText(r.map) : null,
    };
  });
  const row = (k: string): MapSide => sideOf(rows.find((r) => r.map === k)!);
  return {
    step: stepText(step),
    oursLabel: `${us === null ? m.teams[0].name : 'YOUR TEAM'} · WIN · MATCHES`,
    theirsLabel: us === null ? m.teams[1].name : 'THEIR TEAM',
    rows: out,
    sentence: advice ? vetoSentence(step?.kind ?? 'ban', row(advice.ban), row(advice.pick), us === null ? m.teams[0].name : null) : null,
    footnote: vetoFootnote(recentN),
  };
}

/** How many of the map names appear in the text as whole words (case-insensitive): finds Faceit's own vote list. */
export function mapNamesIn(text: string, names: string[]): number {
  const t = text.toLowerCase();
  let n = 0;
  for (const name of names) {
    const k = name.trim().toLowerCase();
    if (!k) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u');
    if (re.test(t)) n++;
  }
  return n;
}

export const MIN_VETO_WIDTH = 600;
/** Did the vote card get room enough for its grid there? */
export const vetoFits = (width: number): boolean => Number.isFinite(width) && width >= MIN_VETO_WIDTH;

/** The node shape tightestHolder needs, so it can be tested on a fake tree. */
export interface HolderNode<T> {
  readonly parentElement: T | null;
  readonly textContent: string | null;
  contains(other: T): boolean;
}

/** The smallest (least text) ancestor holding at least one candidate of every group: with each map name's matches as
 *  a group, that's Faceit's vote list, even when a name also shows up elsewhere on the page (chat, headers). Null when
 *  a group is empty or nothing holds them all. */
export function tightestHolder<T extends HolderNode<T>>(groups: T[][]): T | null {
  if (groups.length === 0 || groups.some((g) => g.length === 0)) return null;
  const seed = groups.reduce((a, b) => (b.length < a.length ? b : a));
  let best: T | null = null;
  let bestLen = Infinity;
  for (const c of seed) {
    for (let n = c.parentElement; n; n = n.parentElement) {
      const holder = n;
      if (!groups.every((g) => g.some((x) => holder.contains(x)))) continue;
      const len = (n.textContent ?? '').length;
      if (len < bestLen) { best = n; bestLen = len; }
      break;
    }
  }
  return best;
}
