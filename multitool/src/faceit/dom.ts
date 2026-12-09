// faceit.com page helpers: SPA route detection, run-once marks, and finding player cards without hashed class names.

export type Route =
  | { kind: 'match'; matchId: string }
  | { kind: 'profile'; nickname: string }
  | { kind: 'history'; nickname: string }
  | { kind: 'other' };

/** Every node we add carries this attribute (and a `hx-fc-` class), so we can find and remove all of it. */
export const ATTR = 'data-hexline-faceit';
/** Our notice stack (notices.ts): ours too, but outlives a route change, so removeInjected leaves it alone. */
export const NOTICE_ATTR = 'data-hexline-faceit-notice';
/** ATTR value on the badges levels-replace.ts swaps in for Faceit's level icons: they have their own lifecycle (and hide
 *  an original icon), so a page tool cleaning up its own nodes leaves them alone. */
export const LEVEL_SWAP = 'level';
/** Everything a page tool injected, minus the level swaps. */
export const INJECTED = `[${ATTR}]:not([${ATTR}="${LEVEL_SWAP}"])`;

function decode(s: string): string | null {
  try { return decodeURIComponent(s); } catch { return null; }
}

/** Route from a faceit.com pathname: /{lang}/cs2/room/{id}, /{lang}/players/{nick}, /{lang}/players/{nick}/stats/cs2. */
export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length >= 4 && parts[1] === 'cs2' && parts[2] === 'room' && /^[A-Za-z0-9-]+$/.test(parts[3])) {
    return { kind: 'match', matchId: parts[3] };
  }
  if (parts.length >= 3 && parts[1] === 'players') {
    const nickname = decode(parts[2]);
    if (!nickname) return { kind: 'other' };
    if (parts.length === 3) return { kind: 'profile', nickname };
    if (parts.length === 5 && parts[3] === 'stats' && parts[4] === 'cs2') return { kind: 'history', nickname };
  }
  return { kind: 'other' };
}

/** True the first time it sees this element for this key (and marks it with data-hexline-<key>), false after that. */
export function markOnce(el: Element, key: string): boolean {
  const ds = (el as HTMLElement).dataset;
  const prop = ('hexline-' + key).replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  if (ds[prop] !== undefined) return false;
  ds[prop] = '1';
  return true;
}

/** The minimal element shape the finders need, so they can be tested on a plain fake tree. */
export interface TreeNode {
  readonly children: ArrayLike<TreeNode>;
  readonly textContent: string | null;
  readonly parentElement?: TreeNode | null;
  getAttribute?(name: string): string | null;
}

const ours = (n: TreeNode): boolean => typeof n.getAttribute === 'function' && n.getAttribute(ATTR) !== null;
const lower = (n: TreeNode): string => (n.textContent ?? '').toLowerCase();

/** How an element's text relates to a nickname: exactly it, or starting with it at a word boundary
 *  ("Alice 2100", not "Alicex" and never "FACEIT" for "ace"). Case-insensitive. */
export function nameMatch(text: string, nickname: string): 'exact' | 'prefix' | null {
  const t = text.trim().toLowerCase();
  const nick = nickname.trim().toLowerCase();
  if (!nick || !t.startsWith(nick)) return null;
  if (t.length === nick.length) return 'exact';
  return /[\p{L}\p{N}_]/u.test(t[nick.length]) ? null : 'prefix';
}

/** The smallest element under root whose text is the nickname (case-insensitive); failing that, the smallest whose
 *  text starts with it at a word boundary. Skips our own injected nodes. Null when no such element exists. */
export function findNameElement<T extends TreeNode>(root: T, nickname: string): T | null {
  const nick = nickname.trim().toLowerCase();
  if (!nick || !lower(root).includes(nick)) return null;
  let exact: T | null = null;
  let prefix: T | null = null;
  const walk = (n: T): void => {
    if (exact) return;
    let childHas = false;
    for (let i = 0; i < n.children.length; i++) {
      const c = n.children[i] as T;
      if (ours(c) || !lower(c).includes(nick)) continue;
      childHas = true;
      walk(c);
      if (exact) return;
    }
    if (childHas) return;
    const m = nameMatch(n.textContent ?? '', nick);
    if (m === 'exact') exact = n;
    else if (m === 'prefix' && !prefix) prefix = n;
  };
  walk(root);
  return exact ?? prefix;
}

/** The parts of a MutationRecord the filter needs (so it can be tested without a DOM). */
export interface MutationLike { target: unknown; addedNodes: ArrayLike<unknown>; removedNodes: ArrayLike<unknown> }

/** True when a mutation is only us: inside one of our nodes, or adding our nodes (possibly replacing ours).
 *  A record that only removes our nodes is the page dropping them, so it is not ours: we must re-anchor. */
export function isOwnMutation(r: MutationLike, isOurs: (n: unknown) => boolean): boolean {
  if (isOurs(r.target)) return true;
  const added = Array.from(r.addedNodes);
  return added.length > 0 && added.every(isOurs) && Array.from(r.removedNodes).every(isOurs);
}

/** A node we injected (or one inside ours), notices included. */
export function isOurNode(n: unknown): boolean {
  const el = n as Element | null;
  return !!el && el.nodeType === 1 && el.closest(`[${ATTR}], [${NOTICE_ATTR}]`) !== null;
}

/** Climbs from a nickname element to the largest ancestor that holds no other roster nickname: the player's card.
 *  Another nickname counts only as a whole word in some element (same rule as nameMatch), so "ace" in "FACEIT"
 *  doesn't stop the climb. */
export function cardFor<T extends TreeNode>(nameEl: T, nicknames: string[]): T {
  const own = (nameEl.textContent ?? '').trim().toLowerCase();
  const others = nicknames.map((n) => n.trim().toLowerCase()).filter((n) => n && n !== own);
  let card = nameEl;
  for (let p = card.parentElement as T | null | undefined; p; p = p.parentElement as T | null | undefined) {
    if (others.some((o) => findNameElement(p as T, o) !== null)) break;
    card = p;
  }
  return card;
}

/** Removes everything the page tools injected (not the level swaps, which levels-replace.ts restores itself). */
export function removeInjected(root: ParentNode): void {
  root.querySelectorAll(INJECTED).forEach((n) => n.remove());
}

/** Calls cb with the current route now and whenever the SPA moves to another path (pushState hook, popstate, and a
 *  MutationObserver on body as a backstop). Returns a function that stops watching. */
export function onRoute(cb: (route: Route) => void): () => void {
  let last = '';
  let active = true;
  const check = (): void => {
    if (!active) return;
    const path = location.pathname;
    if (path === last) return;
    last = path;
    cb(parseRoute(path));
  };
  const unhook = hookHistory(() => setTimeout(check, 0));
  window.addEventListener('popstate', check);
  const mo = new MutationObserver(check);
  mo.observe(document.body ?? document.documentElement, { childList: true, subtree: true });
  check();
  return () => {
    active = false;
    unhook();
    window.removeEventListener('popstate', check);
    mo.disconnect();
  };
}

/** Wraps the page's own history.pushState/replaceState (content scripts see the page through Xrays, so we patch
 *  window.wrappedJSObject with exportFunction). Does nothing if that isn't available. Unhooking makes our wrappers
 *  inert (they just call through) and removes them only while they are still the page's current functions, so a
 *  wrapper someone added on top of ours is never clobbered. */
function hookHistory(notify: () => void): () => void {
  const w = window as unknown as {
    wrappedJSObject?: { history?: Record<string, unknown> };
  };
  const g = globalThis as unknown as {
    exportFunction?: (fn: Function, target: object, opts: { defineAs: string }) => unknown;
  };
  const pageHistory = w.wrappedJSObject?.history;
  if (!pageHistory || typeof g.exportFunction !== 'function') return () => {};
  let active = true;
  const installed: { name: string; orig: unknown; mine: unknown; hadOwn: boolean }[] = [];
  try {
    for (const name of ['pushState', 'replaceState']) {
      const orig = pageHistory[name] as (...a: unknown[]) => unknown;
      if (typeof orig !== 'function') continue;
      const hadOwn = Object.prototype.hasOwnProperty.call(pageHistory, name);
      const mine = g.exportFunction(function (this: unknown, ...args: unknown[]) {
        const r = orig.apply(this, args);
        if (active) notify();
        return r;
      }, pageHistory, { defineAs: name });
      installed.push({ name, orig, mine, hadOwn });
    }
  } catch {
    // The popstate listener and the MutationObserver still catch route changes.
  }
  return () => {
    active = false;
    for (const { name, orig, mine, hadOwn } of installed) {
      try {
        if (pageHistory[name] !== mine) continue; // someone wrapped ours: leave it, it's inert now
        if (hadOwn) pageHistory[name] = orig;
        else delete pageHistory[name];
      } catch { /* page navigated away */ }
    }
  };
}
