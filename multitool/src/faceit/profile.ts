// Player profile (a card with level progress and last-30 stats) and match history (Elo won or lost per match row).
import type { FaceitClient } from './client';
import { ATTR, findNameElement, isOurNode, isOwnMutation, markOnce, nameMatch, removeInjected } from './dom';
import { historyEloDeltas, matchIdFromHref, parseEloHistory, profileStats, type ProfileStats } from './profile-data';
import { deltaChip, profileCard } from './profile-ui';
import { eloOf, pageJson, rearm, retryDelay } from './shared';
import { floatingPanel } from './ui';

export interface ProfileDeps {
  client: FaceitClient;
  /** fetch that runs as the page (same-origin, with the user's Faceit session). */
  pageFetch: typeof fetch;
}

const RENDER_MS = 400;
/** Looking for the nickname walks the page text, so do it at most this often. */
const SCAN_MS = 1500;
/** While the card has no place on the page and the page is quiet, look again this often. */
const QUIET_SCAN_MS = 5000;
const RECENT_MATCHES = 30;
const MARK = 'faceit-profile';
const eloHistoryUrl = (id: string): string =>
  `https://www.faceit.com/api/stats/v1/stats/time/users/${encodeURIComponent(id)}/games/cs2`;

interface Runner {
  readonly stopped: () => boolean;
  schedule(delay?: number): void;
  /** Runs `fn` once after the client's backoff (at least 30 s); gives up after a few tries. */
  retry(fn: () => void): void;
  stop(): void;
}

/** Debounced renders on page changes (ignoring our own), retries, and cleanup: what both page tools share. */
function runner(client: FaceitClient, render: () => void): Runner {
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
      retryTimer = setTimeout(() => { retryTimer = undefined; retries++; if (!stopped) fn(); }, delay);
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

/** Starts the profile card for one player. Returns a function that stops it and removes everything it added. */
export function startProfile(nickname: string, deps: ProfileDeps): () => void {
  let playerId: string | null = null;
  let elo: number | null = null;
  let playerFailed = false;
  let stats: ProfileStats | null = null;
  let statsLoaded = false;
  let gen = 0;
  let card: HTMLElement | null = null;
  let cardGen = -1;
  let onPage = false;
  let float: HTMLElement | null = null;
  let collapsed = false;
  let lastScan = 0;
  const r = runner(deps.client, render);
  const bump = (): void => { gen++; r.schedule(0); };

  async function load(): Promise<void> {
    if (!playerId) {
      const p = await deps.client.player(nickname);
      if (r.stopped()) return;
      if (!p || typeof p.player_id !== 'string' || !p.player_id) {
        playerFailed = true;
        bump();
        r.retry(() => void load());
        return;
      }
      playerId = p.player_id;
      elo = eloOf(p.games?.cs2?.faceit_elo);
      playerFailed = false;
      bump();
    }
    const recent = await deps.client.recent(playerId, RECENT_MATCHES);
    if (r.stopped()) return;
    statsLoaded = true;
    if (recent) stats = profileStats(recent);
    else if (!stats) r.retry(() => void load());
    bump();
  }

  /** The element whose text is exactly the nickname, in the page content (not the site's top bar). */
  function anchor(): Element | null {
    const root = document.querySelector('main') ?? document.body;
    const el = findNameElement(root, nickname);
    if (!el || nameMatch(el.textContent ?? '', nickname) !== 'exact') return null;
    const parent = el.parentElement;
    return parent && parent !== root && parent !== document.body ? parent : el;
  }

  function render(): void {
    const fresh = (): HTMLElement => {
      cardGen = gen;
      return profileCard({ elo, playerLoaded: playerId !== null, stats, statsLoaded, failed: playerFailed });
    };
    if (onPage && card?.isConnected) {
      if (cardGen !== gen) { const next = fresh(); card.replaceWith(next); card = next; }
      return;
    }
    onPage = false;
    const now = Date.now();
    if (now - lastScan >= SCAN_MS) {
      lastScan = now;
      const at = anchor();
      if (at) {
        markOnce(at, MARK);
        card = fresh();
        at.after(card);
        onPage = true;
        float?.remove();
        float = null;
        return;
      }
    }
    // No place on the page yet: show the card in the floating panel and look again later.
    if (!float?.isConnected || cardGen !== gen) {
      const { panel, body } = floatingPanel(collapsed, (c) => { collapsed = c; });
      card = fresh();
      body.append(card);
      if (float?.isConnected) float.replaceWith(panel); else document.body.append(panel);
      float = panel;
    }
    r.schedule(QUIET_SCAN_MS);
  }

  bump();
  void load();
  return () => {
    r.stop();
    document.querySelectorAll(`[data-hexline-${MARK}]`).forEach((n) => n.removeAttribute(`data-hexline-${MARK}`));
  };
}

/** Starts the Elo chips on a player's match history. Returns a function that stops it and removes the chips. */
export function startHistory(nickname: string, deps: ProfileDeps): () => void {
  let playerId: string | null = null;
  let deltas: Map<string, number | null> | null = null;
  const r = runner(deps.client, render);

  async function load(): Promise<void> {
    if (!playerId) {
      const p = await deps.client.player(nickname);
      if (r.stopped()) return;
      if (!p || typeof p.player_id !== 'string' || !p.player_id) { r.retry(() => void load()); return; }
      playerId = p.player_id;
    }
    const rows = parseEloHistory(await pageJson(deps.pageFetch, eloHistoryUrl(playerId)));
    if (r.stopped()) return;
    // Failed or unreadable: show no deltas (no error in the page) and try again later.
    if (rows.length === 0) { r.retry(() => void load()); return; }
    deltas = historyEloDeltas(rows);
    r.schedule(0);
  }

  /** One chip per match: in the row's cell holding the room link; rows without such a link get nothing. */
  function render(): void {
    if (!deltas) return;
    for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/room/"]'))) {
      if (isOurNode(a)) continue;
      const id = matchIdFromHref(a.getAttribute('href') ?? '');
      const delta = id === null ? undefined : deltas.get(id);
      if (id === null || delta === null || delta === undefined) continue;
      if (document.querySelector(`[${ATTR}][data-hx-match="${id}"]`)) continue;
      (a.closest('td, [role="cell"]') ?? a).append(deltaChip(id, delta));
    }
  }

  void load();
  return () => r.stop();
}
