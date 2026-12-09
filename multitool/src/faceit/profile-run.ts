// What the profile and match history tools share: debounced renders and retries, the player lookup, the Elo history.
import type { FaceitClient } from './client';
import { findNameElement, isOurNode, isOwnMutation, nameMatch, removeInjected } from './dom';
import { casingToTry, dedupeEloRows, parseEloHistory, type EloRow } from './profile-data';
import { pageJson, rearm, retryDelay } from './shared';
import type { FaceitPlayer } from './types';

export interface ProfileDeps {
  client: FaceitClient;
  /** fetch that runs as the page (same-origin, with the user's Faceit session). */
  pageFetch: typeof fetch;
}

const RENDER_MS = 400;

export interface Runner {
  readonly stopped: () => boolean;
  schedule(delay?: number): void;
  /** Runs `fn` once after the client's backoff (at least 30 s); gives up after a few tries. A run where `fn` returns
   *  false (it couldn't start, e.g. a load was already running) doesn't count as a try. */
  retry(fn: () => boolean | void): void;
  stop(): void;
}

/** Debounced renders on page changes (ignoring our own), retries, and cleanup: what both page tools share. */
export function runner(client: FaceitClient, render: () => void): Runner {
  let stopped = false;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let renderDue = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  function schedule(delay = RENDER_MS): void {
    const now = Date.now();
    if (stopped || !rearm(renderTimer === undefined ? null : renderDue, now, delay)) return;
    clearTimeout(renderTimer);
    renderDue = now + delay;
    renderTimer = setTimeout(() => { renderTimer = undefined; if (!stopped) render(); }, delay);
  }
  const mo = new MutationObserver((records) => {
    if (records.every((r) => isOwnMutation(r, isOurNode))) return;
    schedule();
  });
  mo.observe(document.body, { childList: true, subtree: true });
  return {
    stopped: () => stopped,
    schedule,
    retry(fn) {
      if (stopped || retryTimer !== undefined) return;
      const delay = retryDelay(Date.now(), client.retryAt(), retries);
      if (delay === null) return;
      retryTimer = setTimeout(() => { retryTimer = undefined; if (!stopped && fn() !== false) retries++; }, delay);
    },
    stop() {
      stopped = true;
      mo.disconnect();
      clearTimeout(renderTimer);
      clearTimeout(retryTimer);
      removeInjected(document);
    },
  };
}

/** The element whose text is exactly the nickname (any case), in the page content (not the site's top bar). */
export function nameElement(nickname: string): Element | null {
  const root = document.querySelector('main') ?? document.body;
  const el = findNameElement(root, nickname);
  return el && el !== root && nameMatch(el.textContent ?? '', nickname) === 'exact' ? el : null;
}

/** A found player, or none: `final` when Faceit said 404 for every spelling worth trying (retrying won't help). */
export type Lookup = { player: FaceitPlayer; final?: undefined } | { player: null; final: boolean };

const valid = (p: FaceitPlayer | null): FaceitPlayer | null =>
  p && typeof p.player_id === 'string' && p.player_id ? p : null;

/** True when Faceit answered 404 for this exact nickname, outside a backoff (so the answer is a real one). */
const gone = (client: FaceitClient, nickname: string): boolean =>
  client.retryAt() <= Date.now() && client.notFound('players', { nickname });

/** Looks the player up by the nickname in the address; when Faceit doesn't know it, once more with the casing the
 *  page shows (the Data API's nickname lookup is case-sensitive, the address need not be). */
export async function lookupPlayer(client: FaceitClient, nickname: string, stopped: () => boolean): Promise<Lookup> {
  const first = valid(await client.player(nickname));
  if (first || stopped()) return first ? { player: first } : { player: null, final: false };
  let missing = gone(client, nickname);
  const el = nameElement(nickname);
  const shown = casingToTry(nickname, el?.textContent ?? null);
  if (shown) {
    const second = valid(await client.player(shown));
    if (second) return { player: second };
    missing = missing && gone(client, shown);
  } else if (!el) {
    // The page hasn't shown the name yet, so its casing may still differ: not final.
    missing = false;
  }
  return { player: null, final: missing };
}

/** How many Elo history rows to ask for at first, how many more each time, and at most. */
export const HISTORY_SIZE = 30;
export const HISTORY_MAX = 300;

const eloHistoryUrl = (id: string, size: number): string =>
  `https://www.faceit.com/api/stats/v1/stats/time/users/${encodeURIComponent(id)}/games/cs2?size=${size}`;

/** The newest `size` rows of the player's Elo history (each match once): empty when there are none (an empty answer
 *  or a 404, both final), null when it couldn't be loaded (try again later). */
export async function loadEloHistory(pageFetch: typeof fetch, playerId: string, size: number): Promise<EloRow[] | null> {
  const raw = await pageJson(pageFetch, eloHistoryUrl(playerId, size), []);
  return raw === null ? null : dedupeEloRows(parseEloHistory(raw));
}
