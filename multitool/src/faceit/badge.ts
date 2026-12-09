// Our level badge (Hexline design): a filled pointy-top hexagon with the level number; levels 11–20 at 28px and up get
// a faint outer outline; the profile's ring variant shows progress through the level around the hexagon.
// The markup is built from constants and numbers only (it is parsed with DOMParser into faceit.com pages).
import { levelColor, levelFill, levelTextColor } from './levels';

export const DEFAULT_BADGE_SIZE = 18;
/** The ring variant's smallest size: its inner hexagon (r = c − 7.6) needs room. */
export const RING_MIN_SIZE = 24;

const FONT = "Geist, 'Segoe UI', sans-serif";

/** Two decimals, as the design artboard writes them. */
const f = (n: number): string => n.toFixed(2);

const COS30 = Math.sqrt(3) / 2;

/** The six corners of a pointy-top hexagon of radius r around (c, c), from the top vertex clockwise. */
function hexPoints(c: number, radius: number): string {
  const r = Math.max(0, radius);
  const dx = COS30 * r;
  return [[c, c - r], [c + dx, c - r / 2], [c + dx, c + r / 2], [c, c + r], [c - dx, c + r / 2], [c - dx, c - r / 2]]
    .map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
}

function polygon(c: number, r: number, fill: string, stroke: string, width: number, extra = ''): string {
  return `<polygon points="${hexPoints(c, r)}" fill="${fill}" stroke="${stroke}"${extra} stroke-width="${Number.isInteger(width) ? width : f(width)}" stroke-linejoin="round"/>`;
}

function number(lvl: number, c: number, fontSize: number): string {
  return `<text x="${f(c)}" y="${f(c + 0.355 * fontSize)}" text-anchor="middle" fill="${levelTextColor(lvl)}" font-family="${FONT}"` +
    ` font-weight="700" font-size="${f(fontSize)}" style="font-variant-numeric:tabular-nums">${lvl}</text>`;
}

/** A positive whole size in px; anything else gets the default. */
const cleanSize = (size: number): number =>
  Number.isFinite(size) && Math.round(size) >= 1 ? Math.round(size) : DEFAULT_BADGE_SIZE;

/** The badge SVG for a level (clamped to 1–20) at `size` px. `ringPct` (0–100, progress within the level) draws the
 *  profile's ring variant. A non-finite level draws nothing (empty string). */
export function badgeSvg(level: number, size: number = DEFAULT_BADGE_SIZE, opts: { ringPct?: number } = {}): string {
  if (!Number.isFinite(level)) return '';
  const lvl = Math.min(20, Math.max(1, Math.round(level)));
  const ring = opts.ringPct !== undefined;
  const s = ring ? Math.max(RING_MIN_SIZE, cleanSize(size)) : cleanSize(size);
  const c = s / 2;
  const color = levelColor(lvl);
  const fill = levelFill(lvl);
  const twoDigits = lvl >= 10;
  let body: string;
  if (ring) {
    const raw = Number.isFinite(opts.ringPct) ? Math.round(opts.ringPct!) : 0;
    const pct = lvl === 20 ? 100 : Math.min(100, Math.max(0, raw));
    const inner = c - 7.6;
    body = polygon(c, c - 1.6, 'none', '#26262c', 3) +
      polygon(c, c - 1.6, 'none', color, 3, ` pathLength="100" stroke-dasharray="${pct} 100"`) +
      polygon(c, inner, fill, color, 1, ' stroke-opacity="0.5"') +
      number(lvl, c, 0.78 * inner);
  } else if (lvl >= 11 && s >= 28) {
    const inner = c - 3.2;
    body = polygon(c, c - 0.6, 'none', color, 1, ' stroke-opacity="0.4"') +
      polygon(c, inner, fill, color, 0.055 * s) +
      number(lvl, c, inner * (twoDigits ? 0.88 : 0.95));
  } else {
    const w = Math.max(1.25, 0.055 * s);
    const r = Math.max(0, c - w / 2);
    body = polygon(c, r, fill, color, w) + number(lvl, c, r * (!twoDigits ? 0.95 : s >= 28 ? 0.88 : 0.82));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" style="overflow:visible"` +
    ` role="img" aria-label="Level ${lvl}">${body}</svg>`;
}
