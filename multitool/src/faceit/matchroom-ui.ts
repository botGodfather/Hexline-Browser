// Match room UI: builds our panels with DOM APIs only (no innerHTML with page or API text).
import type { Form, MapRow } from './stats';
import type { MapEntry, TeamSummary } from './matchroom-data';
import { fixed, pct } from './shared';
import { UNAVAILABLE, badge, h, stat } from './ui';

export interface PlayerView { nickname: string; elo: number | null; form: Form | null; loaded: boolean }

/** The strip under a player card: badge, Elo, K/D, ADR, win rate, form. */
export function playerStrip(p: PlayerView, kind = 'player'): HTMLElement {
  const row = h('div', `${kind} row`);
  const b = badge(p.elo, 24);
  if (b) row.append(b);
  row.append(stat('Elo', p.elo === null ? '—' : String(Math.round(p.elo))));
  if (!p.loaded) {
    row.append(h('span', 'muted', 'Loading…'));
    return row;
  }
  if (!p.form) {
    row.append(h('span', 'muted', UNAVAILABLE));
    return row;
  }
  row.append(stat('K/D', fixed(p.form.kd, 2)), stat('ADR', fixed(p.form.adr, 1)), stat('Win', pct(p.form.winRate)));
  const f = h('span', 'form');
  f.title = `Last ${p.form.results.length} matches, newest first`;
  for (const r of p.form.results) f.append(h('span', r === 'W' ? 'w' : 'l', r));
  if (p.form.results.length === 0) f.textContent = '—';
  row.append(f);
  return row;
}

/** Average Elo, win chance and "+X / −Y" for one team. */
export function teamStrip(name: string, s: TeamSummary): HTMLElement {
  const row = h('div', 'team row');
  row.append(h('span', 'team-name', name));
  row.append(stat('Avg Elo', s.avg === null ? '—' : String(s.avg)));
  row.append(stat('Win chance', pct(s.winChance)));
  row.append(stat('Elo', s.win === null || s.loss === null ? '—' : `+${s.win} / −${s.loss}`));
  return row;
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
