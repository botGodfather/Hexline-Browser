// Match room UI: the room table (both teams + win chance column) and the player boxes under Faceit's cards, as in the
// Hexline design, plus the map vote table. DOM APIs only (no innerHTML with page or API text).
import type { MapRow } from './stats';
import {
  formBars, intText, kdGood, matchesText, roomFootnote, swingText, toNextText, type MapEntry, type PlayerView,
} from './matchroom-data';
import { levelColor, levelFor } from './levels';
import { levelBar } from './profile-data';
import { fixed, pct } from './shared';
import { badge, brand, h } from './ui';

/** Up to five result bars, oldest left, newest right (form results are newest first). */
function formEl(results: ('W' | 'L')[] | null): HTMLElement {
  const bars = h('span', 'bars');
  for (const r of formBars(results)) {
    const bar = h('span', r === 'W' ? 'bar-w' : 'bar-l');
    bar.title = r === 'W' ? 'Win' : 'Loss';
    bars.append(bar);
  }
  return bars;
}

const mono = (cls: string, text: string): HTMLElement => h('span', `${cls} mono`, text);
const eloText = (elo: number | null): string => (elo === null ? '—' : String(Math.round(elo)));

/** "AVG 2210" (mono, value bright). */
function avgEl(avg: number | null): HTMLElement {
  const s = h('span', 'avg mono', 'AVG ');
  s.append(h('span', 'bright', avg === null ? '—' : String(avg)));
  return s;
}

const COLS = ['PLAYER', 'ELO', 'K/D', 'ADR', 'WIN', 'FORM'];

/** One team's table: name + AVG, then PLAYER / ELO / K/D / ADR / WIN / FORM per player. Unknown cells show "—". */
export function teamTable(name: string, avg: number | null, players: PlayerView[]): HTMLElement {
  const sec = h('section', 'tt surface');
  const head = h('div', 'tt-head');
  head.append(h('span', 'tt-name', name), h('span', 'spacer'), avgEl(avg));
  const cols = h('div', 'tt-cols eyebrow');
  for (const c of COLS) cols.append(h('span', c === 'PLAYER' ? 'tt-left' : 'tt-mid', c));
  sec.append(head, cols);
  for (const p of players) {
    const f = p.loaded ? p.form : null;
    const row = h('div', 'tt-row');
    const who = h('span', 'tt-player');
    const b = badge(p.elo, 24);
    if (b) who.append(b);
    who.append(h('span', 'ellipsis', p.nickname));
    const kd = f?.kd ?? null;
    const formCell = h('span', 'tt-mid tt-form');
    formCell.append(formEl(f?.results ?? null));
    row.append(who, mono('tt-mid bright', eloText(p.elo)), mono(`tt-mid ${kdGood(kd) ? 'good' : 'soft'}`, fixed(kd, 2)),
      mono('tt-mid soft', intText(f?.adr ?? null)), mono('tt-mid soft', pct(f?.winRate ?? null)), formCell);
    sec.append(row);
  }
  return sec;
}

export interface WinPanelView {
  /** Left (our) team's win chance in %, and the Elo it wins / loses. */
  chance: number | null;
  win: number | null;
  loss: number | null;
  /** null when the left team is ours ("If you win"), else its name ("If Team A wins"). */
  team: string | null;
  formMatches: number;
  legend: string | null;
}

/** The centre column: win chance with its split bar, Elo at stake, footnote, legend and brand. */
export function winPanel(v: WinPanelView): HTMLElement {
  const col = h('div', 'mid');
  const wc = h('div', 'wc');
  const nums = h('div', 'wc-nums');
  nums.append(h('span', 'wc-ours', pct(v.chance)), h('span', 'wc-theirs', pct(v.chance === null ? null : 100 - v.chance)));
  wc.append(h('span', 'eyebrow', 'WIN CHANCE'), nums, split(v.chance));
  const rows = h('div', 'stake');
  const line = (label: string, value: string, cls: string): HTMLElement => {
    const r = h('div', 'stake-row');
    r.append(h('span', 'stake-label', label), mono(cls, value));
    return r;
  };
  rows.append(
    line(v.team === null ? 'If you win' : `If ${v.team} wins`, swingText(v.win, 1), 'up'),
    line(v.team === null ? 'If you lose' : `If ${v.team} loses`, swingText(v.loss, -1), 'down'),
  );
  col.append(wc, rows, h('span', 'note', roomFootnote(v.formMatches)));
  if (v.legend) col.append(h('span', 'note', v.legend));
  col.append(brand());
  return col;
}

/** The win chance split bar: ours in accent, the rest grey (one plain grey bar when unknown). */
function split(chance: number | null): HTMLElement {
  const bar = h('div', 'split');
  if (chance !== null) {
    const ours = h('span', 'split-ours');
    ours.style.width = `${Math.min(100, Math.max(0, chance))}%`;
    bar.append(ours);
  }
  bar.append(h('span', 'split-rest'));
  return bar;
}

export interface SideView { name: string; avg: number | null; players: PlayerView[] }

/** The whole room block: the "Map vote" pill while voting, then [left table] [centre column] [right table]. */
export function roomView(left: SideView, right: SideView, mid: WinPanelView, voting: boolean): HTMLElement {
  const room = h('div', 'room');
  if (voting) {
    const top = h('div', 'room-top');
    const pill = h('span', 'pill');
    pill.append(h('span', 'pill-dot'), 'Map vote');
    top.append(pill);
    room.append(top);
  }
  const row = h('div', 'room-row');
  row.append(teamTable(left.name, left.avg, left.players), winPanel(mid), teamTable(right.name, right.avg, right.players));
  room.append(row);
  return room;
}

/** The box under a player's card: badge, nickname + tags, Elo and distance to the next level, level bar, K/D ADR HS
 *  WIN, last five, best map and lifetime matches. `party` is the "queued together" letter; `ours` colours it. */
export function playerBox(p: PlayerView, o: { party: string | null; ours: boolean; isNew: boolean }): HTMLElement {
  const box = h('article', 'box surface');
  const f = p.loaded ? p.form : null;
  const head = h('div', 'box-head');
  const b = badge(p.elo, 36);
  if (b) head.append(b);
  const who = h('div', 'box-who');
  const nameLine = h('span', 'box-name');
  nameLine.append(h('span', 'ellipsis', p.nickname));
  if (o.party) {
    const tag = h('span', `party ${o.ours ? 'party-ours' : 'party-theirs'} mono`, o.party);
    tag.title = 'Queued together';
    nameLine.append(tag);
  }
  if (o.isNew) nameLine.append(h('span', 'new mono', 'NEW'));
  const sub = h('span', 'box-sub mono');
  sub.append(h('span', 'bright', eloText(p.elo)));
  const next = toNextText(p.elo);
  if (next) sub.append(` · ${next}`);
  who.append(nameLine, sub);
  head.append(who);
  box.append(head);

  const range = levelBar(p.elo);
  const level = p.elo === null ? null : levelFor(p.elo);
  const track = h('div', 'lvl');
  if (range && level !== null) {
    const fill = h('span', 'lvl-fill');
    fill.style.width = `${range.pct}%`;
    fill.style.background = levelColor(level);
    track.append(fill);
  }
  box.append(track);

  const stats = h('div', 'box-stats');
  const cell = (label: string, value: string, good = false): HTMLElement => {
    const c = h('div', 'box-cell');
    c.append(mono(good ? 'box-val good' : 'box-val', value), mono('box-label', label));
    return c;
  };
  const kd = f?.kd ?? null;
  stats.append(cell('K/D', fixed(kd, 2), kdGood(kd)), cell('ADR', intText(f?.adr ?? null)),
    cell('HS', pct(p.loaded ? p.hs : null)), cell('WIN', pct(f?.winRate ?? null)));
  box.append(stats);

  const form = h('div', 'box-form');
  const bars = formBars(f?.results ?? null);
  form.append(formEl(f?.results ?? null), mono('box-last', `LAST ${bars.length || 5}`));
  box.append(form);

  // Best map (≥ 10 matches) with lifetime matches on the right; the row is left out when no map qualifies.
  const best = p.loaded ? p.best : null;
  if (best) {
    const row = h('div', 'box-best');
    const left = h('span', 'box-best-map');
    left.append('Best map ', h('span', 'bright', best.name), ' ', mono('soft', pct(best.winRate)));
    row.append(left);
    const total = matchesText(p.matches);
    if (total) row.append(mono('box-total', total));
    box.append(row);
  }
  return box;
}

/** Per-map table (our win rate/matches vs theirs) with the suggested ban and pick highlighted. When we can't tell
 *  which team is ours, `adviceFor` names the team the suggestion is for. */
export function vetoTable(rows: MapRow[], pool: MapEntry[], remaining: string[], advice: { ban: string; pick: string } | null,
  labels: { ours: string; theirs: string; adviceFor: string | null }, weAreA: boolean): HTMLElement {
  const box = h('div', 'veto');
  box.append(h('div', 'title', 'Map veto'));
  const table = h('table', 'table');
  const head = h('tr', 'head');
  head.append(h('th', 'th', 'Map'), h('th', 'th', labels.ours), h('th', 'th', labels.theirs));
  table.append(head);
  const cell = (rate: number | null, matches: number): string => (rate === null ? '—' : `${pct(rate)} (${matches})`);
  for (const r of rows) {
    const name = pool.find((p) => p.key === r.map)?.name ?? r.map;
    const tr = h('tr', 'map');
    if (!remaining.includes(r.map)) tr.classList.add('hx-fc-gone');
    if (advice?.ban === r.map) tr.classList.add('hx-fc-ban');
    if (advice?.pick === r.map) tr.classList.add('hx-fc-pick');
    const us = weAreA ? cell(r.aWinRate, r.aMatches) : cell(r.bWinRate, r.bMatches);
    const them = weAreA ? cell(r.bWinRate, r.bMatches) : cell(r.aWinRate, r.aMatches);
    tr.append(h('td', 'td', name), h('td', 'td', us), h('td', 'td', them));
    table.append(tr);
  }
  box.append(table);
  const nameOf = (k: string): string => pool.find((p) => p.key === k)?.name ?? k;
  const lead = labels.adviceFor === null ? '' : `Suggestion for ${labels.adviceFor}: `;
  box.append(advice
    ? h('div', 'advice', `${lead}Ban ${nameOf(advice.ban)} · Pick ${nameOf(advice.pick)}`)
    : h('div', 'advice muted', 'Not enough data'));
  return box;
}
