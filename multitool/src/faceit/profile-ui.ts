// Profile card, last-30 stats, match list (Hexline design §2.4) and the history page's Elo chips. DOM APIs only.
import { levelColor, levelFor } from './levels';
import { prettyMap } from './matchroom-data';
import {
  clutchText, deltaText, eloChange, historyEloDeltas, levelBar, peakElo, scoreText, startOfDay, whenText,
  type EloRow, type ProfileStats,
} from './profile-data';
import { fixed, pct } from './shared';
import type { RecentMatch } from './types';
import { badge, brand, h } from './ui';

export interface ProfileView {
  /** Null until the player has loaded, or when they have no CS2 Elo. */
  elo: number | null;
  /** The player lookup finished (found or not). */
  playerLoaded: boolean;
  /** The player couldn't be loaded. */
  failed: boolean;
  stats: ProfileStats | null;
  statsLoaded: boolean;
  /** The recent matches behind `stats`, newest first. */
  recent: RecentMatch[] | null;
  /** Faceit's Elo history, newest first; null until loaded or when it couldn't be. */
  history: EloRow[] | null;
  historyLoaded: boolean;
  /** When `elo` was fetched: a newer history row's Elo is used for TODAY / 7 DAYS instead. */
  eloAt: number;
  now: number;
}

const LOADING = 'Loading…';
const LIST_ROWS = 6;
const DAY_MS = 86_400_000;

/** The card, then the last-30 grid and the match list (beside it when there is room, below it when not). */
export function profileView(v: ProfileView): HTMLElement {
  const wrap = h('div', 'profile');
  const side = h('div', 'pf-side');
  side.append(last30(v), matchList(v));
  wrap.append(profileCard(v), side);
  return wrap;
}

/** "Loading…" before the data is in, "—" when it couldn't be loaded. */
const pending = (v: ProfileView, loaded: boolean): string => (!loaded && !v.failed ? LOADING : '—');

/** Ring badge, level, Elo, Elo to the next level, the bar through the level, TODAY / 7 DAYS / PEAK, brand. */
export function profileCard(v: ProfileView): HTMLElement {
  const card = h('section', 'pc surface');
  const level = levelFor(v.elo);
  const range = levelBar(v.elo);
  const head = h('div', 'pc-head');
  const ring = badge(v.elo, 76, range?.pct ?? 0);
  if (ring) head.append(ring);
  const col = h('div', 'pc-col');
  col.append(h('span', 'eyebrow', level === null ? 'FACEIT LEVEL' : `LEVEL ${level} OF 20`));
  col.append(h('span', 'pc-elo', v.elo === null ? (v.playerLoaded ? '—' : pending(v, false)) : `${Math.round(v.elo)} Elo`));
  const next = h('span', 'pc-next');
  if (range && level !== null && range.nextMin !== null && v.elo !== null) {
    next.append(h('span', 'bright', String(range.nextMin - Math.round(v.elo))), h('span', 'pc-next-text', `to level ${level + 1} ·`));
    const nb = badge(range.nextMin, 16);
    if (nb) next.append(nb);
  } else if (level === 20) next.append('Top level');
  else if (v.playerLoaded && !v.failed) next.append('No CS2 Elo yet');
  if (next.childNodes.length > 0) col.append(next);
  head.append(col);
  card.append(head);

  if (range && level !== null) {
    const bar = h('div', 'pc-bar');
    bar.title = range.nextMin === null ? `Level 20 from ${range.min} Elo` : `Level ${level}: ${range.min}–${range.max} Elo`;
    const ends = h('div', 'pc-ends mono');
    ends.append(h('span', 'spacer', String(range.min)), h('span', 'pc-end', range.nextMin === null ? 'Top level' : String(range.nextMin)));
    const track = h('div', 'pc-track');
    const fill = h('span', 'pc-fill');
    fill.style.width = `${range.pct}%`;
    fill.style.background = levelColor(level);
    track.append(fill);
    bar.append(ends, track);
    card.append(bar);
  }

  card.append(deltas(v), brand());
  return card;
}

function deltaCell(label: string, value: string, cls: string, title: string): HTMLElement {
  const c = h('span', 'pc-delta');
  c.title = title;
  c.append(h('span', 'eyebrow', label), h('span', `pc-delta-val mono ${cls}`, value));
  return c;
}

const changeCls = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted');

/** TODAY and 7 DAYS from the Elo history's dates; the peak over the fetched history (labelled with its size, since it
 *  is only the last N matches, not all time). */
function deltas(v: ProfileView): HTMLElement {
  const row = h('div', 'pc-deltas');
  const rows = v.history;
  const none = pending(v, v.historyLoaded);
  const change = (since: number, label: string, title: string): HTMLElement => {
    const n = rows ? eloChange(rows, v.elo, since, v.eloAt) : null;
    return n === null ? deltaCell(label, rows ? '—' : none, 'bright', title) : deltaCell(label, deltaText(n), changeCls(n), title);
  };
  row.append(change(startOfDay(v.now), 'TODAY', 'Elo won or lost since midnight'));
  row.append(change(v.now - 7 * DAY_MS, '7 DAYS', 'Elo won or lost in the last 7 days'));
  const counted = rows ? rows.filter((r) => r.elo !== null).length : 0;
  const peak = rows ? peakElo(rows) : null;
  row.append(deltaCell(counted > 0 ? `${counted}-MATCH PEAK` : 'PEAK', peak === null ? (rows ? '—' : none) : String(peak), 'bright',
    counted > 0 ? `Highest Elo in the last ${counted} matches` : 'Highest Elo in the recent matches'));
  return row;
}

function cell(label: string, value: string): HTMLElement {
  const c = h('div', 'l30-cell');
  c.append(h('span', 'eyebrow', label), h('span', 'l30-val', value));
  return c;
}

/** "Last 30 matches" with W · L, then K/D, ADR, headshots, win rate, K/R, clutches, entry success, utility damage. */
export function last30(v: ProfileView): HTMLElement {
  const sec = h('section', 'l30');
  const s = v.stats;
  const n = s && s.matches > 0 ? s.matches : 30;
  const head = h('div', 'l30-head');
  head.append(h('span', 'l30-title', `Last ${n} match${n === 1 ? '' : 'es'}`), h('span', 'spacer'),
    h('span', 'l30-wl mono', s && s.matches > 0 ? `${s.wins} W · ${s.losses} L` : ''));
  sec.append(head);
  if (s && s.matches === 0) {
    sec.append(h('div', 'l30-empty muted', 'No recent CS2 matches'));
    return sec;
  }
  const none = pending(v, v.statsLoaded);
  const val = (f: (st: ProfileStats) => string): string => (s ? f(s) : none);
  const grid = h('div', 'l30-grid');
  grid.append(
    cell('K/D', val((st) => fixed(st.kd, 2))), cell('ADR', val((st) => fixed(st.adr, 1))),
    cell('HEADSHOTS', val((st) => pct(st.hs))), cell('WIN RATE', val((st) => pct(st.winRate))),
    cell('K/R', val((st) => fixed(st.kr, 2))), cell('CLUTCHES', val((st) => clutchText(st.clutch))),
    cell('ENTRY SUCCESS', val((st) => pct(st.entryPct))), cell('UTILITY DAMAGE', val((st) => fixed(st.utilPerRound, 1))),
  );
  sec.append(grid);
  return sec;
}

const kdOf = (r: RecentMatch): number | null =>
  r.kd ?? (r.kills !== null && r.deaths !== null ? (r.deaths === 0 ? r.kills : r.kills / r.deaths) : null);

/** The last six matches: result bar, map, score (own team first), when, K/D, ADR and the Elo won or lost. */
export function matchList(v: ProfileView): HTMLElement {
  const sec = h('section', 'ml');
  const recent = (v.recent ?? []).slice(0, LIST_ROWS);
  if (recent.length === 0) { sec.hidden = true; return sec; }
  const cols = h('div', 'ml-cols eyebrow');
  for (const [t, right] of [['', false], ['MAP', false], ['SCORE', false], ['WHEN', false], ['K/D', true], ['ADR', true], ['ELO', true]] as const) {
    cols.append(h('span', right ? 'right' : 'ml-col', t));
  }
  sec.append(cols);
  const elo = historyEloDeltas(v.history ?? []);
  for (const r of recent) {
    const row = h('div', 'ml-row');
    row.append(h('span', r.win ? 'ml-res ml-win' : 'ml-res ml-loss'));
    row.title = r.win ? 'Win' : 'Loss';
    row.append(h('span', 'ellipsis', prettyMap(r.map) || '—'), h('span', 'ml-num mono', scoreText(r.score, r.win)),
      h('span', 'ml-when ellipsis', whenText(r.createdAt, v.now)), h('span', 'ml-num mono right', fixed(kdOf(r), 2)),
      h('span', 'ml-num mono right', fixed(r.adr, 0)));
    const chipCell = h('span', 'right');
    const d = elo.get(r.matchId);
    if (typeof d === 'number') chipCell.append(deltaChip(r.matchId, d));
    row.append(chipCell);
    sec.append(row);
  }
  return sec;
}

/** "+24" on green / "−26" on red / "±0" on grey: the Elo won or lost in one match. */
export function deltaChip(matchId: string, delta: number): HTMLElement {
  const chip = h('span', `delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}`, deltaText(delta));
  chip.dataset.hxMatch = matchId;
  chip.title = 'Elo won or lost in this match';
  return chip;
}
