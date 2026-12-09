// Puts the map vote card beside Faceit's own vote list: the smallest page element holding every open map's name (whole
// words; never our nodes or a chat, so a "Mirage" typed in chat doesn't count), or one of its near ancestors when that
// is too narrow. Never above the page chrome, never the page root or main. Returns false when there's no such place,
// so the caller shows the card in the floating panel.
import { chatRoots, inChat } from './auto';
import { isOurNode, nameMatch } from './dom';
import { roomHostAllowed, type MatchInfo } from './matchroom-data';
import { mapNamesIn, tightestHolder, vetoFits } from './veto-data';

/** Looking for the list walks the page text, so at most this often. */
const SCAN_MS = 1500;
/** Faceit's vote list is map names plus a few labels; anything with far more text is a bigger part of the page. */
const MAX_LIST_TEXT = 2000;
/** How many levels above the list to try when the card is too narrow right after it. */
const CLIMB = 3;
const CHROME = 'nav, header, [role="navigation"], [role="banner"]';

export interface VetoPlacer {
  /** Keeps the card in the page: reuses the placed one while `fresh` says it is current, else builds it with `make`.
   *  False when there's no place for it (yet). */
  place(m: MatchInfo, make: () => HTMLElement, fresh: (el: HTMLElement) => boolean): boolean;
  /** Takes the card out of the page (the vote is over or the helper is off). */
  remove(): void;
}

export function vetoPlacer(): VetoPlacer {
  let card: HTMLElement | null = null;
  /** Page elements the card can't go after (page chrome or too narrow there), so a removal doesn't loop. */
  const rejected = new WeakSet<HTMLElement>();
  let lastScan = 0;

  /** Every element whose own text is a map name (or starts with it at a word boundary), per name: page text only. */
  function nameElements(names: string[]): HTMLElement[][] {
    const out = names.map((): HTMLElement[] => []);
    const chats = chatRoots(document.body);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = t.nodeValue ?? '';
      if (text.trim().length === 0 || text.length > 60) continue;
      const i = names.findIndex((n) => nameMatch(text, n) !== null);
      const el = t.parentElement;
      if (i === -1 || !el || isOurNode(el) || inChat(el, chats)) continue;
      out[i].push(el);
    }
    return out;
  }

  /** Faceit's vote list: the tightest page element holding a match for every open map's name (at least two). */
  function findList(m: MatchInfo): HTMLElement | null {
    const open = m.pool.filter((p) => !m.picked.includes(p.key) && !m.dropped.includes(p.key)).map((p) => p.name);
    const found = nameElements(m.pool.map((p) => p.name));
    // Every open map must be on the page. Closed ones are left out (Faceit may hide them, and a stray mention elsewhere
    // would widen the holder), unless fewer than two maps are open.
    const openGroups = found.filter((_, i) => open.includes(m.pool[i].name));
    const groups = open.length >= 2 ? openGroups : found.filter((g) => g.length > 0);
    if (groups.length < 2) return null;
    const list = tightestHolder(groups);
    if (!list || list === document.body || list === document.documentElement) return null;
    const text = list.textContent ?? '';
    if (text.length > MAX_LIST_TEXT || mapNamesIn(text, open) < open.length) return null;
    return list;
  }

  return {
    place(m, make, fresh) {
      if (card?.isConnected) {
        if (!fresh(card)) {
          const next = make();
          card.replaceWith(next);
          card = next;
        }
        return true;
      }
      card = null;
      const now = Date.now();
      if (now - lastScan < SCAN_MS) return false;
      lastScan = now;
      const list = findList(m);
      let host: HTMLElement | null = list;
      for (let i = 0; host && i <= CLIMB; i++, host = host.parentElement) {
        const parent = host.parentElement;
        if (!parent || rejected.has(host)) continue;
        if (!roomHostAllowed(host.tagName, host.querySelector(CHROME) !== null)) break;
        const next = make();
        parent.insertBefore(next, host.nextSibling);
        if (vetoFits(next.getBoundingClientRect().width)) {
          card = next;
          return true;
        }
        next.remove();
        rejected.add(host);
      }
      return false;
    },
    remove() {
      card?.remove();
      card = null;
    },
  };
}
