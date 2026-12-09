// Swaps Faceit's own 10-level icons on faceit.com for our 20-level badge, wherever the same row or card shows that
// player's Elo. Never guesses a level from Faceit's icon alone (levels 10–20 all look like Faceit's 10): no Elo next to
// an icon → Faceit's icon stays. The original is hidden (a data attribute + a CSS rule), never removed, and comes
// back when we stop or lose the Elo.
import { ATTR, LEVEL_SWAP, isOurNode, isOwnMutation } from './dom';
import { levelFor } from './levels';
import { badge } from './ui';

/** Set on a Faceit icon we hid; faceit.css hides it. */
export const HIDDEN_ATTR = 'data-hexline-level-hidden';
const SCAN_MS = 750;
/** How far up from an icon we look for its Elo (icon → row/card). */
const MAX_UP = 5;
/** A container with more text than this is a list or a page section, not one player's row or card. */
const MAX_TEXT = 600;
/** An ancestor whose raw text is longer than this is never looked at (nor part of the change check). */
const MAX_CONTEXT = 4 * MAX_TEXT;
const ICONISH = ['icon', 'badge', 'svg', 'img', 'image', 'png'];

/** Lower-case words of attribute values, camelCase and snake_case split ("EloText__x" → elo, text, x). */
function words(attrs: readonly (string | null | undefined)[]): string[] {
  return attrs
    .filter((a): a is string => typeof a === 'string' && a.length > 0)
    .flatMap((a) => a.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/))
    .filter(Boolean);
}

/** An svg or img whose class/alt/src/aria-label/title/test id (passed as `attrs`) names a skill level: the word
 *  "skill", a numbered level ("Level 10", "level_7"), or "level(s)" with "icon"/"badge"/"svg"/"img" ("LevelIcon"). */
export function looksLikeLevelIcon(tag: string, attrs: readonly (string | null | undefined)[]): boolean {
  const t = tag.toLowerCase();
  if (t !== 'svg' && t !== 'img') return false;
  const w = words(attrs);
  if (w.includes('skill')) return true;
  if (faceitLevelFrom(attrs) !== null) return true;
  return (w.includes('level') || w.includes('levels')) && ICONISH.some((x) => w.includes(x));
}

/** The Faceit level (1–10) an icon names ("skill_level_7", "Skill level 10"), else null. */
export function faceitLevelFrom(attrs: readonly (string | null | undefined)[]): number | null {
  for (const a of attrs) {
    if (typeof a !== 'string') continue;
    const m = /level[^0-9a-z]{0,3}(\d{1,2})(?!\d)/i.exec(a);
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= 1 && n <= 10) return n;
  }
  return null;
}

/** True when an attribute names Elo as a word (class "EloText__x", "player-elo", test id "elo_value"). */
export function hasEloHint(attrs: readonly (string | null | undefined)[]): boolean {
  return words(attrs).includes('elo');
}

const NUM = String.raw`(\d{1,2}[,.\u00a0\u202f ]\d{3}|\d{3,4})`;
/** "2380 ELO": not right after a digit, separator or sign (deltas like "+125 ELO" don't count). */
const BEFORE_ELO = new RegExp(String.raw`(?<![\d+\-\u2212.,]|[+\-\u2212]\s)${NUM}\s*elo(?![a-z])`, 'gi');
/** "ELO 2380", "Elo: 1,600". */
const AFTER_ELO = new RegExp(String.raw`(?<![a-z])elo\s*:?\s*${NUM}(?!\d)`, 'gi');

const toNumber = (s: string): number => Number(s.replace(/[,.\u00a0\u202f ]/g, ''));

/** The one Elo a piece of text shows: a 3–4 digit number labelled "Elo" (after it, else before it), thousands
 *  separators allowed. Signed numbers (deltas) don't count. Null when there's none or more than one different value. */
export function eloFromText(text: string): number | null {
  const pick = (re: RegExp): Set<number> => {
    const found = new Set<number>();
    for (const m of text.matchAll(re)) {
      const n = toNumber(m[1]);
      if (Number.isFinite(n) && n >= 100 && n <= 9999) found.add(n);
    }
    return found;
  };
  let found = pick(BEFORE_ELO);
  if (found.size === 0) found = pick(AFTER_ELO);
  return found.size === 1 ? [...found][0] : null;
}

/** eloFromText over separate text nodes, joined with line breaks: a separator inside one node ("2 380 ELO") still
 *  counts, but two nodes never merge into one number ("5" then "950 elo" is 950, not 5950). */
export function eloFromParts(parts: readonly string[]): number | null {
  return eloFromText(parts.join('\n'));
}

/** Our level must agree with the Faceit level its icon shows, when it shows one (Faceit's 10 = our 10 and up). */
export function agrees(faceitLevel: number | null, elo: number): boolean {
  const ours = levelFor(elo);
  return ours !== null && (faceitLevel === null || Math.min(10, ours) === faceitLevel);
}

/** Our badge's size for an icon laid out at w × h: whole px, 12–64; null when it isn't laid out (under 4px). */
export function swapSize(w: number, h: number): number | null {
  const s = Math.max(w, h);
  if (!Number.isFinite(s) || s < 4) return null;
  return Math.min(64, Math.max(12, Math.round(s)));
}

// --- DOM ---

function iconAttrs(el: Element): (string | null)[] {
  const title = el.tagName.toLowerCase() === 'svg'
    ? Array.from(el.children).find((c) => c.tagName.toLowerCase() === 'title')?.textContent ?? null
    : null;
  return [el.getAttribute('class'), el.getAttribute('alt'), el.getAttribute('src'), el.getAttribute('aria-label'),
    el.getAttribute('title'), el.getAttribute('data-testid'), title];
}

function isLevelIcon(el: Element): boolean {
  if (el.getAttribute(ATTR) !== null) return false;
  // An svg inside another svg is part of a bigger picture, not an icon of its own.
  if (el.tagName.toLowerCase() === 'svg' && el.parentElement?.closest('svg')) return false;
  return looksLikeLevelIcon(el.tagName, iconAttrs(el));
}

function levelIconsIn(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('svg, img')).filter((el) => isLevelIcon(el) && !isOurNode(el));
}

/** The text nodes a container shows (kept apart, so "10" and "2380" never run together), skipping
 *  svg/img, scripts and our own nodes. A bare number in an element named for Elo counts as "<n> elo". Null when the
 *  text is longer than one player's row or card would be. */
function shownText(root: Element): string[] | null {
  const parts: string[] = [];
  let len = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest(`svg, script, style, template, [${ATTR}]`)) continue;
    const t = (n.textContent ?? '').trim();
    if (!t) continue;
    const hinted = /^[\d,.\u00a0\u202f ]+$/.test(t) && hasEloHint([parent.getAttribute('class'), parent.getAttribute('data-testid'),
      parent.getAttribute('aria-label'), parent.parentElement?.getAttribute('class') ?? null,
      parent.parentElement?.getAttribute('data-testid') ?? null]);
    parts.push(hinted ? `${t} elo` : t);
    len += t.length + 1;
    if (len > MAX_TEXT) return null;
  }
  return parts;
}

/** A number in an Elo attribute (data-elo="2380"), else null. */
function eloAttr(el: Element): number | null {
  const v = el.getAttribute('data-elo') ?? el.getAttribute('elo');
  if (v === null) return null;
  const n = Number(v.trim());
  return Number.isFinite(n) && n >= 1 && n <= 9999 ? n : null;
}

/** The Elo tied to one Faceit level icon: on the icon (label or data-elo), else in the smallest ancestor (up to
 *  MAX_UP) that holds no other level icon and shows exactly one Elo. Null when there's none or it disagrees with the
 *  level the icon shows. */
function eloForIcon(icon: Element): number | null {
  const own = iconAttrs(icon);
  const faceitLevel = faceitLevelFrom(own);
  let elo = eloAttr(icon) ?? own.map((a) => (a ? eloFromText(a) : null)).find((n) => n !== null) ?? null;
  for (let p = icon.parentElement, up = 0; elo === null && p && p !== document.body && up < MAX_UP; p = p.parentElement, up++) {
    if ((p.textContent ?? '').length > MAX_CONTEXT || levelIconsIn(p).length > 1) break;
    elo = eloAttr(p);
    if (elo !== null) break;
    const text = shownText(p);
    if (text === null) break;
    elo = eloFromParts(text);
  }
  return elo !== null && agrees(faceitLevel, elo) ? elo : null;
}

/** The top of what eloForIcon can look at (the highest ancestor within MAX_UP and MAX_CONTEXT). */
function contextTop(icon: Element): Element {
  let top = icon;
  for (let p = icon.parentElement, up = 0; p && p !== document.body && up < MAX_UP; p = p.parentElement, up++) {
    if ((p.textContent ?? '').length > MAX_CONTEXT) break;
    top = p;
  }
  return top;
}

/** What eloForIcon's answer depends on: the icon's attributes, and the text and icons in its context. Unchanged key →
 *  unchanged answer, so a scan can skip the icon. */
function contextKey(icon: Element): string {
  const top = contextTop(icon);
  return [iconAttrs(icon).join('\u0001'), top.getElementsByTagName('svg').length, top.getElementsByTagName('img').length,
    top.textContent ?? ''].join('\u0002');
}

interface Swap { ours: Element; level: number; key: string }

/** Starts swapping Faceit's level icons on the whole page. Returns a function that stops and restores every icon. */
export function startLevelReplace(): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRun = 0;
  const swaps = new Map<Element, Swap>();
  /** Icons looked at and left alone, with the context they were checked in. */
  const skipped = new WeakMap<Element, string>();

  function restore(icon: Element): void {
    const s = swaps.get(icon);
    swaps.delete(icon);
    s?.ours.remove();
    icon.removeAttribute(HIDDEN_ATTR);
  }

  function swapIn(icon: Element, elo: number): void {
    const level = levelFor(elo);
    if (level === null) return;
    const rect = icon.getBoundingClientRect();
    const size = swapSize(rect.width, rect.height);
    if (size === null) return;
    const ours = badge(elo, size);
    if (!ours || !icon.parentNode) return;
    ours.setAttribute(ATTR, LEVEL_SWAP);
    ours.setAttribute('class', 'hx-fc-badge hx-fc-level-swap');
    const display = getComputedStyle(icon).display;
    (ours as SVGElement).style.display = display === 'inline' ? 'inline-block' : display;
    icon.after(ours);
    icon.setAttribute(HIDDEN_ATTR, '');
    swaps.set(icon, { ours, level, key: contextKey(icon) });
  }

  function scan(): void {
    timer = undefined;
    lastRun = Date.now();
    if (stopped) return;
    try {
      // Keep each swap only while the icon, our badge and the same level are all still there; an unchanged context
      // needs no new look.
      for (const [icon, s] of swaps) {
        if (!icon.isConnected || !s.ours.isConnected || icon.nextElementSibling !== s.ours) { restore(icon); continue; }
        const key = contextKey(icon);
        if (key === s.key) continue;
        const elo = eloForIcon(icon);
        if (elo === null || levelFor(elo) !== s.level) restore(icon);
        else s.key = key;
      }
      for (const icon of levelIconsIn(document.body ?? document.documentElement)) {
        if (swaps.has(icon)) continue;
        if (icon.hasAttribute(HIDDEN_ATTR)) icon.removeAttribute(HIDDEN_ATTR); // a stray mark: show it again
        const key = contextKey(icon);
        if (skipped.get(icon) === key) continue;
        const elo = eloForIcon(icon);
        // No Elo: remember the context, so it's looked at again only when that changes. An Elo but not laid out yet:
        // try again next scan.
        if (elo === null) skipped.set(icon, key);
        else swapIn(icon, elo);
      }
    } catch { /* never throw into the page */ }
  }

  /** At most one scan per SCAN_MS, the last change always followed by one. */
  function schedule(): void {
    if (stopped || timer !== undefined) return;
    timer = setTimeout(scan, Math.max(0, SCAN_MS - (Date.now() - lastRun)));
  }

  const mo = new MutationObserver((records) => {
    if (records.every((r) => isOwnMutation(r, isOurNode))) return;
    schedule();
  });
  mo.observe(document.body ?? document.documentElement, { childList: true, subtree: true, characterData: true });
  schedule();

  return () => {
    stopped = true;
    mo.disconnect();
    clearTimeout(timer);
    for (const icon of [...swaps.keys()]) restore(icon);
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach((n) => n.removeAttribute(HIDDEN_ATTR));
    document.querySelectorAll(`[${ATTR}="${LEVEL_SWAP}"]`).forEach((n) => n.remove());
  };
}
