// Notices on faceit.com (bottom-right toast stack): what an automation just did, or that stats are slow.
// DOM APIs only. The stack carries NOTICE_ATTR, not ATTR, so a page tool cleaning up its own nodes on a route change
// doesn't take a notice with it; isOurNode still treats it as ours.
import { NOTICE_ATTR } from './dom';
import { prettyMap } from './matchroom-data';

export type Notice =
  | { kind: 'accepted' }
  | { kind: 'ready' }
  | { kind: 'copied'; address: string }
  | { kind: 'joining'; address: string }
  | { kind: 'positions'; map: string; text: string }
  | { kind: 'slow'; seconds: number };

export interface NoticeText { title: string; sub: string; button?: string }

/** Title, sub line and button label for a notice (design §2.6). */
export function noticeText(n: Notice): NoticeText {
  switch (n.kind) {
    case 'accepted': return { title: 'Match accepted', sub: 'Automatically', button: 'Turn off' };
    case 'ready': return { title: 'Ready', sub: 'Automatically' };
    case 'copied': return { title: 'Connect command copied', sub: `connect ${n.address}`, button: 'Copy again' };
    case 'joining': return { title: 'Joining the server', sub: n.address };
    case 'positions': return { title: 'Positions posted in team chat', sub: `${prettyMap(n.map)} · ${n.text}` };
    case 'slow': return { title: 'Stats are slow right now', sub: `Faceit is limiting requests. Trying again in ${n.seconds} s.` };
  }
}

/** Whole seconds until the backoff ends (rounded up), at least 1. */
export const slowSeconds = (retryAt: number, now: number): number => Math.max(1, Math.ceil((retryAt - now) / 1000));

const GREEN = '#4fd18b';
const LINK = '#a994ff';
const AMBER = '#f2b546';
const ICONS: Record<Notice['kind'], { path: string; color: string }> = {
  accepted: { path: 'M5 12l5 5 9-10', color: GREEN },
  ready: { path: 'M5 12l5 5 9-10', color: GREEN },
  copied: { path: 'M8 8h12v12H8zM4 16V4h12', color: LINK },
  joining: { path: 'M8 5v14l11-7z', color: LINK },
  positions: { path: 'M4 5h16v11H8l-4 4z', color: LINK },
  slow: { path: 'M13 2 4 14h7l-1 8 9-12h-7z', color: AMBER },
};
export const ACTION_MS = 6000;
const MAX_SHOWN = 4;
const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = 'hx-fc-' + cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function icon(kind: Notice['kind']): HTMLElement {
  const { path, color } = ICONS[kind];
  const tile = el('span', 'notice-icon');
  tile.style.color = color;
  tile.style.background = color + '1f';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', path);
  svg.append(p);
  tile.append(svg);
  return tile;
}

function stack(): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[${NOTICE_ATTR}]`);
  if (found) return found;
  const s = el('div', 'notices');
  s.setAttribute(NOTICE_ATTR, '');
  s.setAttribute('aria-live', 'polite');
  document.body.append(s);
  return s;
}

/** Shows a notice; it goes away after `ms` (6 s by default). `onButton` runs when its button is clicked.
 *  Returns a function that removes it now. */
export function showNotice(n: Notice, opts: { ms?: number; onButton?: () => void } = {}): () => void {
  const t = noticeText(n);
  const box = el('div', 'notice');
  box.setAttribute('role', 'status');
  const text = el('div', 'notice-text');
  text.append(el('div', 'notice-title', t.title), el('div', 'notice-sub', t.sub));
  text.lastElementChild!.setAttribute('title', t.sub);
  box.append(icon(n.kind), text);
  if (t.button && opts.onButton) {
    const b = el('button', 'notice-btn', t.button);
    b.type = 'button';
    const cb = opts.onButton;
    b.addEventListener('click', () => { try { cb(); } catch { /* never throw into the page */ } });
    box.append(b);
  }
  const s = stack();
  s.append(box);
  while (s.childElementCount > MAX_SHOWN) s.firstElementChild!.remove();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remove = (): void => {
    clearTimeout(timer);
    box.remove();
    if (s.childElementCount === 0) s.remove();
  };
  timer = setTimeout(remove, Math.max(1000, opts.ms ?? ACTION_MS));
  return remove;
}

/** Removes every notice (the tool was switched off). */
export function clearNotices(): void {
  document.querySelectorAll(`[${NOTICE_ATTR}]`).forEach((n) => n.remove());
}
