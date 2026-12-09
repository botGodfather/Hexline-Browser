// Map vote card (Hexline design §2.3): header with the vote step, per-map bars for both teams, EDGE, suggestion tags,
// banned rows, the suggestion sentence and the footnote. DOM APIs only (no innerHTML with page or API text).
import { ATTR } from './dom';
import { pct } from './shared';
import { h } from './ui';
import type { VetoRowView, VetoView } from './veto-data';

/** Our own constant line icons (24×24, stroked), as in the design. */
const MAP_ICON = 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14';
const TARGET_ICON = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01';
const SVG_NS = 'http://www.w3.org/2000/svg';

function icon(d: string, size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'hx-fc-ic');
  svg.setAttribute(ATTR, 'ic');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/** Bar (fill = win rate) · "62%" · "48" matches. */
function rateCell(rate: number | null, matches: number, ours: boolean): HTMLElement {
  const cell = h('span', 'vt-rate');
  const track = h('span', 'vt-track');
  if (rate !== null) {
    const fill = h('span', ours ? 'vt-fill vt-fill-ours' : 'vt-fill');
    fill.style.width = `${Math.min(100, Math.max(0, rate))}%`;
    track.append(fill);
  }
  cell.append(track, h('span', 'vt-pct mono', pct(rate)), h('span', 'vt-n mono', rate === null ? '' : String(matches)));
  return cell;
}

function rowEl(r: VetoRowView): HTMLElement {
  const row = h('div', `vt-row${r.state === 'banned' ? ' vt-banned' : ''}`);
  const tag = h('span', 'vt-tagcell');
  if (r.tag === 'pick') tag.append(h('span', 'vt-tag vt-tag-pick mono', 'SUGGEST PICK'));
  else if (r.tag === 'ban') tag.append(h('span', 'vt-tag vt-tag-ban mono', 'SUGGEST BAN'));
  else if (r.mark) tag.append(h('span', r.state === 'picked' ? 'vt-mark vt-picked mono' : 'vt-mark mono', r.mark));
  const edgeCls = r.trend === 'up' ? 'up' : r.trend === 'down' ? 'down' : 'muted';
  row.append(h('span', 'vt-map', r.name), rateCell(r.ours, r.ourN, true), rateCell(r.theirs, r.theirN, false),
    h('span', `vt-edge mono ${edgeCls}`, r.edge), tag);
  return row;
}

/** The whole card. */
export function vetoCard(v: VetoView): HTMLElement {
  const card = h('section', 'veto surface');
  const head = h('div', 'vt-head');
  head.append(icon(MAP_ICON, 16), h('span', 'vt-title', 'Map vote'), h('span', 'spacer'));
  if (v.step) head.append(h('span', 'vt-step mono', v.step));
  const cols = h('div', 'vt-cols eyebrow');
  cols.append(h('span', 'vt-col', 'MAP'), h('span', 'vt-col', v.oursLabel), h('span', 'vt-col', v.theirsLabel),
    h('span', 'vt-col', 'EDGE'), h('span', 'vt-col'));
  const table = h('div', 'vt-table');
  for (const r of v.rows) table.append(rowEl(r));
  card.append(head, cols, table);
  if (v.sentence) {
    const tip = h('div', 'vt-tip');
    const text = h('span', 'vt-tip-text');
    text.append(h('span', 'bright', v.sentence.lead));
    if (v.sentence.rest) text.append(` ${v.sentence.rest}`);
    tip.append(icon(TARGET_ICON, 15), text);
    card.append(tip);
  }
  card.append(h('span', 'note', v.footnote));
  return card;
}
