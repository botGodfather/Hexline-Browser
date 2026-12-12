// Profile parts (Hexline design §2.4): the Elo in Faceit's Season box, the last-30 card in Faceit's player card, and the
// history page's Elo chips. DOM APIs only.
import { levelColor, levelFor } from './levels';
import {
  deltaText, eloChange, levelBar, peakElo, startOfDay,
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
const DAY_MS = 86_400_000;

/** The card inside Faceit's player card: the last-30 stats, and the level and Elo too when they couldn't go into
 *  Faceit's own Season box (`withElo`). No match list: Faceit's own Recent matches is right beside it. */
export function profileView(v: ProfileView, withElo: boolean): HTMLElement {
  const wrap = h('div', 'profile');
  const card = h('section', 'pc surface');
  if (withElo) card.append(...eloParts(v));
  card.append(last30(v), brand());
  wrap.append(card);
  return wrap;
}

/** Level, Elo, the bar and TODAY / 7 DAYS / PEAK on their own, in place of the Elo in Faceit's Season box. */
export function eloView(v: ProfileView): HTMLElement {
  const el = h('div', 'pc-inline');
  el.append(...eloParts(v));
  return el;
}

/** "Loading…" before the data is in, "—" when it couldn't be loaded. */
const pending = (v: ProfileView, loaded: boolean): string => (!loaded && !v.failed ? LOADING : '—');

/** Ring badge, level, Elo, Elo to the next level, the bar through the level, TODAY / 7 DAYS / PEAK. */
function eloParts(v: ProfileView): HTMLElement[] {
  const parts: HTMLElement[] = [];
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
  parts.push(head);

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
    parts.push(bar);
  }
  parts.push(deltas(v));
  return parts;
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

/** "LAST 30" (matches) with W · L, then average kills, K/D, K/R, ADR, headshots and win rate in a 3 × 2 grid. */
export function last30(v: ProfileView): HTMLElement {
  const sec = h('section', 'l30');
  const s = v.stats;
  const n = s && s.matches > 0 ? s.matches : 30;
  const head = h('div', 'l30-head');
  head.append(h('span', 'eyebrow', `LAST ${n}`), h('span', 'spacer'),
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
    cell('KILLS', val((st) => fixed(st.avgKills, 1))), cell('K/D', val((st) => fixed(st.kd, 2))),
    cell('K/R', val((st) => fixed(st.kr, 2))), cell('ADR', val((st) => fixed(st.adr, 1))),
    cell('HS', val((st) => pct(st.hs))), cell('WIN', val((st) => pct(st.winRate))),
  );
  sec.append(grid);
  return sec;
}

/** "+24" on green / "−26" on red / "±0" on grey: the Elo won or lost in one match. */
export function deltaChip(matchId: string, delta: number): HTMLElement {
  const chip = h('span', `delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}`, deltaText(delta));
  chip.dataset.hxMatch = matchId;
  chip.title = 'Elo won or lost in this match';
  return chip;
}
