// Building blocks for every Faceit panel: our own elements, level badge, label/value pairs, the floating panel.
// DOM APIs only (no innerHTML with page or API text).
import { DEFAULT_BADGE_SIZE, badgeSvg } from './badge';
import { ATTR } from './dom';
import { levelFor } from './levels';

export const UNAVAILABLE = 'Faceit stats unavailable right now';

/** An element of ours: `hx-fc-<cls>` class and the data-hexline-faceit attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls.split(' ').map((c) => 'hx-fc-' + c).join(' ');
  el.setAttribute(ATTR, cls.split(' ')[0]);
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Our level badge for an Elo at `size` px (the ring variant when `ringPct` is given), or null when the Elo is unknown. */
export function badge(elo: number | null, size = DEFAULT_BADGE_SIZE, ringPct?: number): Element | null {
  if (elo === null || !Number.isFinite(elo) || elo <= 0) return null;
  const level = levelFor(elo);
  if (level === null) return null;
  const markup = badgeSvg(level, size, ringPct === undefined ? {} : { ringPct });
  if (!markup) return null;
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute(ATTR, 'badge');
  svg.setAttribute('class', 'hx-fc-badge');
  return svg;
}

/** The Hexline mark (hexagon + compass), our own constant markup. */
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" aria-hidden="true">'
  + '<defs><linearGradient id="hx-fc-logo-g" gradientUnits="userSpaceOnUse" x1="120" y1="90" x2="400" y2="430">'
  + '<stop offset="0" stop-color="#7b58ff"/><stop offset="0.5" stop-color="#4b2bd6"/><stop offset="1" stop-color="#1f1452"/>'
  + '</linearGradient></defs>'
  + '<polygon points="256,64 422.3,160 422.3,352 256,448 89.7,352 89.7,160" fill="url(#hx-fc-logo-g)" stroke="url(#hx-fc-logo-g)"'
  + ' stroke-width="76" stroke-linejoin="round"/>'
  + '<polygon points="256,108 384.2,182 384.2,330 256,404 127.8,330 127.8,182" fill="none" stroke="#fff" stroke-opacity="0.3"'
  + ' stroke-width="14" stroke-linejoin="round"/>'
  + '<polygon points="330,182 279,279 233,233" fill="#fff" stroke="#fff" stroke-width="8" stroke-linejoin="round"/>'
  + '<polygon points="182,330 233,233 279,279" fill="#fff" fill-opacity="0.55" stroke="#fff" stroke-opacity="0.55"'
  + ' stroke-width="8" stroke-linejoin="round"/>'
  + '<circle cx="256" cy="256" r="14" fill="#1f1452" stroke="#fff" stroke-width="7"/>'
  + '</svg>';

export function logo(size: number): Element {
  const doc = new DOMParser().parseFromString(LOGO, 'image/svg+xml');
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute(ATTR, 'logo');
  svg.setAttribute('class', 'hx-fc-logo');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  return svg;
}

/** Logo + "HEXLINE MULTITOOL" (mono eyebrow). */
export function brand(): HTMLElement {
  const b = h('span', 'brand');
  b.append(logo(12), 'HEXLINE MULTITOOL');
  return b;
}

/** The floating Hexline panel (bottom-right, collapsible). Returns the panel and its body to fill. */
export function floatingPanel(collapsed: boolean, onToggle: (collapsed: boolean) => void): { panel: HTMLElement; body: HTMLElement } {
  const panel = h('div', 'float');
  const head = h('button', 'float-head');
  head.type = 'button';
  head.append(h('span', 'float-title', 'Hexline · Faceit'), h('span', 'float-chevron', collapsed ? '▴' : '▾'));
  const body = h('div', 'float-body');
  body.hidden = collapsed;
  head.addEventListener('click', () => {
    body.hidden = !body.hidden;
    head.lastElementChild!.textContent = body.hidden ? '▴' : '▾';
    onToggle(body.hidden);
  });
  panel.append(head, body);
  return { panel, body };
}
