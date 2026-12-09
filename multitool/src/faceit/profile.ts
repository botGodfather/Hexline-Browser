// Player profile (card, match list and last-30 stats) and match history (Elo won or lost per match row).
import { isOurNode } from './dom';
import {
  historyEloDeltas, historyShort, matchIdFromHref, profileStats, unknownIds, type EloRow, type ProfileStats,
} from './profile-data';
import { HISTORY_MAX, HISTORY_SIZE, loadEloHistory, lookupPlayer, nameElement, runner, type ProfileDeps } from './profile-run';
import { deltaChip, profileView } from './profile-ui';
import { eloOf } from './shared';
import type { RecentMatch } from './types';
import { floatingPanel } from './ui';

export type { ProfileDeps } from './profile-run';

/** Looking for the nickname walks the page text, so do it at most this often. */
const SCAN_MS = 1500;
/** While the card has no place on the page and the page is quiet, look again this often. */
const QUIET_SCAN_MS = 5000;
/** Ask for more Elo history (rows on the page it doesn't cover yet) at most this often. */
const MORE_HISTORY_MS = 10_000;
const RECENT_MATCHES = 30;
const WEEK_MS = 7 * 86_400_000;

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

  function render(): void {
    const fresh = (): HTMLElement => {
      cardGen = gen;
      return profileView({
        elo, playerLoaded: playerId !== null, failed: playerFailed, stats, statsLoaded, recent, history, historyLoaded,
        eloAt, now: Date.now(),
      });
    };
    if (onPage && card?.isConnected) {
      if (cardGen !== gen) { const next = fresh(); card.replaceWith(next); card = next; }
      return;
    }
    onPage = false;
    const now = Date.now();
    const elapsed = now - lastScan;
    if (elapsed < SCAN_MS && !float?.isConnected) {
      // Scanned a moment ago: look again when allowed instead of flashing the floating panel in between.
      r.schedule(SCAN_MS - elapsed);
      return;
    }
    if (elapsed >= SCAN_MS) {
      lastScan = now;
      const at = anchor();
      if (at) {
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
      panel.classList.add('hx-fc-float-profile');
      card = fresh();
      body.append(card);
      if (float?.isConnected) float.replaceWith(panel); else document.body.append(panel);
      float = panel;
    }
    r.schedule(QUIET_SCAN_MS);
  }

  bump();
  void load();
  return () => r.stop();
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
