// Player profile (our Elo in Faceit's Season box, last-30 stats in its player card) and match history (Elo won or lost
// per match row).
import { isOurNode } from './dom';
import {
  historyEloDeltas, historyShort, matchIdFromHref, profileStats, unknownIds, type EloRow, type ProfileStats,
} from './profile-data';
import { HISTORY_MAX, HISTORY_SIZE, loadEloHistory, lookupPlayer, nameElement, runner, type ProfileDeps } from './profile-run';
import { deltaChip, eloView, profileView, type ProfileView } from './profile-ui';
import { eloOf } from './shared';
import type { RecentMatch } from './types';

export type { ProfileDeps } from './profile-run';

/** Looking for the nickname walks the page text, so do it at most this often. */
const SCAN_MS = 1500;
/** While a part has no place on the page yet and the page is quiet, look again this often. */
const QUIET_SCAN_MS = 5000;
/** Ask for more Elo history (rows on the page it doesn't cover yet) at most this often. */
const MORE_HISTORY_MS = 10_000;
const RECENT_MATCHES = 30;
const WEEK_MS = 7 * 86_400_000;

/** On the boxes around our card (Faceit's player card has a fixed 5:7 shape): lets them grow to fit it. */
const GROW_ATTR = 'data-hexline-faceit-grow';

/** Marks every box between our card and the column holding it (an aside, else main) whose height is fixed by an aspect
 *  ratio, so faceit.css can let it grow around our card instead of cutting it off or pushing the player's name out. */
function growAround(card: HTMLElement): HTMLElement[] {
  const marked: HTMLElement[] = [];
  for (let p = card.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.tagName === 'ASIDE' || p.tagName === 'MAIN') break;
    const cs = getComputedStyle(p);
    const fixed = cs.aspectRatio !== 'auto' && cs.aspectRatio !== '';
    // The box itself, and the column blocks above it that took their height from it.
    if (fixed || marked.length > 0) { p.setAttribute(GROW_ATTR, ''); marked.push(p); }
  }
  return marked;
}

/** On the Faceit nodes our Elo replaces in its Season box (its Elo number, and its level icon unless it is a
 *  challenger rank): faceit.css hides them. */
const HIDE_ATTR = 'data-hexline-faceit-hide';
/** On the block in Faceit's Season box that holds our Elo. */
const ELO_HOST_ATTR = 'data-hexline-faceit-elo-host';

/** A challenger rank (gold #1 and the like) that stays next to our Elo: Faceit's "#n" text or its "Challenger" icon. */
const isRank = (el: Element): boolean =>
  (el.textContent ?? '').trim().startsWith('#') || el.querySelector('[title*="hallenger"]') !== null;

/** Faceit's Elo number in its Season box: the first element in the page content (not the player card's column) whose
 *  text is exactly this Elo ("4,285" or "4285"), next to an icon. The block holding it is where our Elo goes. */
function findSeasonElo(elo: number): { block: HTMLElement; number: HTMLElement } | null {
  const main = document.querySelector('main');
  if (!main) return null;
  const want = String(Math.round(elo));
  for (const el of Array.from(main.querySelectorAll<HTMLElement>('span, div'))) {
    if (el.children.length > 0 || el.closest('aside') || isOurNode(el)) continue;
    if ((el.textContent ?? '').replace(/[\s,.\u00a0\u202f]/g, '') !== want) continue;
    const block = el.parentElement;
    if (block && block !== main && block.querySelector('svg, img')) return { block, number: el };
  }
  return null;
}

/** Starts the profile card for one player. Returns a function that stops it and removes everything it added. */
export function startProfile(nickname: string, deps: ProfileDeps): () => void {
  let playerId: string | null = null;
  let elo: number | null = null;
  /** When the player (and so `elo`) was fetched. */
  let eloAt = 0;
  let playerFailed = false;
  let recent: RecentMatch[] | null = null;
  let stats: ProfileStats | null = null;
  let statsLoaded = false;
  let history: EloRow[] | null = null;
  let historyLoaded = false;
  let gen = 0;
  /** Our card in Faceit's player card (the last-30 stats, plus the Elo when it has no place in the Season box). */
  let card: HTMLElement | null = null;
  let cardGen = -1;
  let cardWithElo = false;
  /** Our Elo in Faceit's Season box, in place of Faceit's own. */
  let eloEl: HTMLElement | null = null;
  let eloGen = -1;
  let hidden: Element[] = [];
  let eloHost: Element | null = null;
  let lastScan = 0;
  let grown: HTMLElement[] = [];
  const unGrow = (): void => { for (const el of grown) el.removeAttribute(GROW_ATTR); grown = []; };
  /** Gives Faceit back its own Elo when ours goes. */
  const unHide = (): void => {
    for (const el of hidden) el.removeAttribute(HIDE_ATTR);
    hidden = [];
    eloHost?.removeAttribute(ELO_HOST_ATTR);
    eloHost = null;
  };
  const r = runner(deps.client, render);
  const bump = (): void => { gen++; r.schedule(0); };

  async function load(): Promise<void> {
    if (!playerId) {
      const l = await lookupPlayer(deps.client, nickname, r.stopped);
      if (r.stopped()) return;
      if (!l.player) {
        playerFailed = true;
        bump();
        if (!l.final) r.retry(() => void load());
        return;
      }
      playerId = l.player.player_id;
      elo = eloOf(l.player.games?.cs2?.faceit_elo);
      eloAt = Date.now();
      playerFailed = false;
      bump();
    }
    const id = playerId;
    const [rec, hist] = await Promise.all([
      recent ? undefined : deps.client.recent(id, RECENT_MATCHES),
      history ? undefined : loadEloHistory(deps.pageFetch, id, HISTORY_SIZE),
    ]);
    if (r.stopped()) return;
    let again = false;
    if (rec !== undefined) {
      statsLoaded = true;
      // No CS2 stats at all (404) is an answer: no recent matches, nothing to retry.
      const got = rec ?? (deps.client.notFound(`players/${id}/games/cs2/stats`) ? [] : null);
      if (got) { recent = got; stats = profileStats(got); } else again = true;
    }
    if (hist !== undefined) {
      historyLoaded = true;
      if (hist) history = hist; else again = true;
      // 7 DAYS needs the Elo before the week began: ask once for the most history the match list route would.
      if (hist && historyShort(hist, Date.now() - WEEK_MS, HISTORY_SIZE)) void moreHistory(id);
    }
    if (again) r.retry(() => void load());
    bump();
  }

  async function moreHistory(id: string): Promise<void> {
    const rows = await loadEloHistory(deps.pageFetch, id, HISTORY_MAX);
    if (r.stopped() || !rows || rows.length <= (history?.length ?? 0)) return;
    history = rows;
    bump();
  }

  /** The nickname element's parent (the name's line), in the page content. */
  function anchor(): Element | null {
    const el = nameElement(nickname);
    const parent = el?.parentElement;
    return parent && parent !== document.querySelector('main') && parent !== document.body ? parent : el;
  }

  const view = (): ProfileView => ({
    elo, playerLoaded: playerId !== null, failed: playerFailed, stats, statsLoaded, recent, history, historyLoaded,
    eloAt, now: Date.now(),
  });

  /** Our Elo into Faceit's Season box, hiding Faceit's Elo number and level icon (a challenger rank stays). */
  function placeElo(): void {
    if (elo === null) return;
    const slot = findSeasonElo(elo);
    if (!slot) return;
    unHide();
    for (const el of Array.from(slot.block.children)) {
      if (isOurNode(el) || (el !== slot.number && isRank(el))) continue;
      el.setAttribute(HIDE_ATTR, '');
      hidden.push(el);
    }
    slot.block.setAttribute(ELO_HOST_ATTR, '');
    eloHost = slot.block;
    eloEl = eloView(view());
    eloGen = gen;
    slot.block.append(eloEl);
  }

  /** Our card under the player's name in Faceit's player card, which grows to hold it. */
  function placeCard(): void {
    const at = anchor();
    if (!at) return;
    cardWithElo = eloEl === null;
    card = profileView(view(), cardWithElo);
    cardGen = gen;
    at.after(card);
    unGrow();
    grown = growAround(card);
  }

  /** Places what has no place yet (scanning the page at most every SCAN_MS), then redraws what is out of date. Nothing
   *  floats: a part waits until its place exists. */
  function render(): void {
    if (eloEl && !eloEl.isConnected) { eloEl = null; unHide(); }
    if (card && !card.isConnected) { card = null; unGrow(); }
    if (!eloEl || !card) {
      const wait = lastScan + SCAN_MS - Date.now();
      if (wait > 0) r.schedule(wait);
      else {
        lastScan = Date.now();
        if (!eloEl) placeElo();
        if (!card) placeCard();
        if (!eloEl || !card) r.schedule(QUIET_SCAN_MS);
      }
    }
    if (eloEl && eloGen !== gen) {
      const next = eloView(view());
      eloEl.replaceWith(next);
      eloEl = next;
      eloGen = gen;
    }
    if (card && (cardGen !== gen || cardWithElo !== (eloEl === null))) {
      cardWithElo = eloEl === null;
      const next = profileView(view(), cardWithElo);
      card.replaceWith(next);
      card = next;
      cardGen = gen;
    }
  }

  bump();
  void load();
  return () => { r.stop(); unGrow(); unHide(); };
}

/** Starts the Elo chips on a player's match history. Returns a function that stops it and removes the chips. */
export function startHistory(nickname: string, deps: ProfileDeps): () => void {
  let playerId: string | null = null;
  let deltas: Map<string, number | null> | null = null;
  let size = HISTORY_SIZE;
  /** The history has no more rows to give (it returned fewer than asked for, or we asked for the most). */
  let exhausted = false;
  let loading = false;
  let lastMore = 0;
  /** Our chip per match id; a chip the page dropped (row re-rendered) is added again. */
  const chips = new Map<string, HTMLElement>();
  const r = runner(deps.client, render);
  /** A retry that finds a load already running doesn't start another (nor count as a try). */
  const again = (): void => r.retry(() => (loading ? false : (void load(), true)));

  async function load(): Promise<void> {
    if (loading) return;
    loading = true;
    try {
      if (!playerId) {
        const l = await lookupPlayer(deps.client, nickname, r.stopped);
        if (r.stopped()) return;
        if (!l.player) { if (!l.final) again(); return; }
        playerId = l.player.player_id;
      }
      const rows = await loadEloHistory(deps.pageFetch, playerId, size);
      if (r.stopped()) return;
      // Failed: keep what we have (no error in the page) and try again later. Empty is final: no matches to chip.
      if (rows === null) { again(); return; }
      exhausted = rows.length < size || size >= HISTORY_MAX;
      deltas = historyEloDeltas(rows);
      r.schedule(0);
    } finally {
      loading = false;
    }
  }

  /** Room links whose match the history doesn't cover yet (load more / infinite scroll): ask for more, throttled. */
  function more(ids: string[]): void {
    if (!deltas || exhausted || loading || unknownIds(ids, deltas).length === 0) return;
    const wait = lastMore + MORE_HISTORY_MS - Date.now();
    if (wait > 0) { r.schedule(wait); return; }
    lastMore = Date.now();
    size = Math.min(HISTORY_MAX, size + HISTORY_SIZE);
    void load();
  }

  /** One chip per match: in the row's cell holding the room link; rows without such a link get nothing. */
  function render(): void {
    if (!deltas) return;
    const ids: string[] = [];
    for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/room/"]'))) {
      if (isOurNode(a)) continue;
      const id = matchIdFromHref(a.getAttribute('href') ?? '');
      if (id === null) continue;
      ids.push(id);
      const delta = deltas.get(id);
      if (delta === null || delta === undefined || chips.get(id)?.isConnected) continue;
      const chip = deltaChip(id, delta);
      (a.closest('td, [role="cell"]') ?? a).append(chip);
      chips.set(id, chip);
    }
    more(ids);
  }

  void load();
  return () => r.stop();
}
