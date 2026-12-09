// Match room: shows the room table (both teams, win chance, Elo at stake) above Faceit's team columns, a stat box
// under every player card, and the map vote card beside Faceit's own vote list while the vote is on. Whatever can't
// be placed in the page goes into a floating Hexline panel instead. Data loading lives in matchroom-load.ts.
import type { FaceitClient } from './client';
import { mapStatsFromRecent, mapTable } from './stats';
import { INJECTED, cardFor, findNameElement, isOurNode, isOwnMutation, markOnce } from './dom';
import {
  isNew, lobbyLegend, partyLetters, roomFits, roomHostAllowed, teamAverage, teamSummary,
  type MatchInfo, type PlayerView, type RosterPlayer,
} from './matchroom-data';
import { RECENT_MATCHES, loadRoom } from './matchroom-load';
import { vetoPlacer } from './matchroom-veto';
import { rearm } from './shared';
import { playerBox, roomView } from './matchroom-ui';
import { vetoView } from './veto-data';
import { vetoCard } from './veto-ui';
import { UNAVAILABLE, floatingPanel, h } from './ui';

export interface MatchRoomDeps {
  client: FaceitClient;
  /** fetch that runs as the page (same-origin, with the user's Faceit session). */
  pageFetch: typeof fetch;
  formMatches: number;
  /** The room table and the player boxes. */
  roomStats: boolean;
  /** The map vote card while the vote is on. */
  vetoHelper: boolean;
}

const RENDER_MS = 400;
/** Looking for cards we haven't found yet walks the page text, so do it at most this often. */
const SCAN_MS = 1500;
const MAX_CARD_TEXT = 600;
/** While some cards are missing and the page is quiet, look again this often. */
const QUIET_SCAN_MS = 5000;
const MARKS = ['faceit-card', 'faceit-team'];

/** Starts the match room tool for one match. Returns a function that stops it and removes everything it added. */
export function startMatchRoom(matchId: string, deps: MatchRoomDeps): () => void {
  let stopped = false;
  let gen = 0;
  /** Where each player's box lives, so a re-render doesn't search the page again while it's still there. */
  const anchors = new Map<string, { card: HTMLElement; box: HTMLElement }>();
  /** The room block when it sits in the page (null while it's in the floating panel). */
  let room: HTMLElement | null = null;
  /** Page elements the room block can't go above (page chrome, or too narrow there). */
  const rejected = new WeakSet<HTMLElement>();
  let collapsed = false;
  let floatKey = '';
  let float: HTMLElement | null = null;
  let lastScan = 0;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let renderDue = 0;
  const veto = vetoPlacer();

  const bump = (): void => { gen++; schedule(); };
  function schedule(delay = RENDER_MS): void {
    const now = Date.now();
    if (stopped || !rearm(renderTimer === undefined ? null : renderDue, now, delay)) return;
    clearTimeout(renderTimer);
    renderDue = now + delay;
    renderTimer = setTimeout(() => { renderTimer = undefined; if (!stopped) render(); }, delay);
  }

  const loader = loadRoom(matchId, deps, bump);
  const data = loader.data;

  /** Which team is ours (0 or 1), or null when we can't tell. */
  function ourTeam(m: MatchInfo): 0 | 1 | null {
    const mine = data.me;
    if (!mine) return null;
    const i = m.teams.findIndex((t) => t.players.some((p) => (mine.id && p.id === mine.id)
      || (mine.nickname && p.nickname.toLowerCase() === mine.nickname.toLowerCase())));
    return i === -1 ? null : (i as 0 | 1);
  }
  /** Our team on the left; faction1 when we can't tell. */
  const leftOf = (m: MatchInfo): 0 | 1 => ourTeam(m) ?? 0;

  const viewOf = (p: RosterPlayer): PlayerView => data.views.get(p.id)
    ?? { nickname: p.nickname, elo: p.elo, form: null, hs: null, matches: null, best: null, loaded: false };
  const freshOf = (p: RosterPlayer): boolean => { const v = viewOf(p); return v.loaded && isNew(v.matches); };

  function roomEl(m: MatchInfo): HTMLElement {
    const left = leftOf(m);
    const right = left === 0 ? 1 : 0;
    const avgs = m.teams.map((t) => teamAverage(t.players.map((p) => viewOf(p).elo)));
    const sum = teamSummary(avgs[left], avgs[right]);
    const all = m.teams.flatMap((t) => t.players);
    const legend = lobbyLegend(partyLetters(m.teams).size > 0, all.some(freshOf));
    const side = (i: 0 | 1) => ({ name: m.teams[i].name, avg: avgs[i], players: m.teams[i].players.map(viewOf) });
    return roomView(side(left), side(right), {
      chance: sum.winChance, win: sum.win, loss: sum.loss, team: ourTeam(m) === null ? m.teams[left].name : null,
      formMatches: deps.formMatches, legend,
    }, m.voting);
  }

  /** The map vote card: per-map win rates from every player's recent matches, averaged per team. */
  function vetoEl(m: MatchInfo): HTMLElement {
    const keys = m.pool.map((p) => p.key);
    const statsOf = (ti: number) => m.teams[ti].players.map((p) => mapStatsFromRecent(data.recents.get(p.id) ?? []));
    return vetoCard(vetoView(m, mapTable(statsOf(0), statsOf(1), keys), ourTeam(m), RECENT_MATCHES));
  }

  const stamp = (n: HTMLElement, key: string): HTMLElement => { n.dataset.hxKey = key; n.dataset.hxGen = String(gen); return n; };
  const current = (n: HTMLElement): boolean => n.dataset.hxGen === String(gen);

  /** The card a player's box should go under, or null if it isn't on the page. Walks the page text. */
  function locate(p: RosterPlayer, nicks: string[]): HTMLElement | null {
    const nameEl = findNameElement(document.body, p.nickname);
    if (!nameEl) return null;
    const card = cardFor(nameEl, nicks) as HTMLElement;
    if (card === document.body || card === document.documentElement || (card.textContent ?? '').length > MAX_CARD_TEXT) return null;
    return card;
  }

  /** Boxes under player cards. Returns each team's first anchored card (null when none). */
  function renderCards(m: MatchInfo): (HTMLElement | null)[] {
    const nicks = m.teams.flatMap((t) => t.players.map((p) => p.nickname));
    const letters = partyLetters(m.teams);
    const left = leftOf(m);
    const boxOf = (p: RosterPlayer, ti: number): HTMLElement => stamp(playerBox(viewOf(p), {
      party: letters.get(p.id) ?? null, ours: ti === left, isNew: freshOf(p),
    }), `p:${p.id}`);
    const now = Date.now();
    const mayScan = now - lastScan >= SCAN_MS;
    let scanned = false;
    let missing = false;
    const firsts = m.teams.map((t, ti) => {
      let first: HTMLElement | null = null;
      for (const p of t.players) {
        const a = anchors.get(p.id);
        if (a && a.box.isConnected) {
          if (!current(a.box)) {
            const box = boxOf(p, ti);
            a.box.replaceWith(box);
            a.box = box;
          }
        } else {
          anchors.delete(p.id);
          if (!mayScan) { missing = true; continue; }
          scanned = true;
          const card = locate(p, nicks);
          if (!card) { missing = true; continue; }
          markOnce(card, 'faceit-card');
          const box = boxOf(p, ti);
          card.append(box);
          anchors.set(p.id, { card, box });
        }
        first ??= anchors.get(p.id)!.card;
      }
      return first;
    });
    if (scanned) lastScan = now;
    // Cards not found yet: look again later even if the page goes quiet.
    if (missing) schedule(QUIET_SCAN_MS);
    return firsts;
  }

  /** Puts the room block just above the element holding both teams' cards. False when that can't be found. */
  function placeRoom(m: MatchInfo, firsts: (HTMLElement | null)[]): boolean {
    if (room?.isConnected) {
      if (!current(room)) {
        const next = stamp(roomEl(m), 'room');
        room.replaceWith(next);
        room = next;
      }
      return true;
    }
    room = null;
    const [a, b] = firsts;
    if (!a || !b) return false;
    let host = a.parentElement;
    while (host && !host.contains(b)) host = host.parentElement;
    const parent = host?.parentElement;
    if (!host || !parent || rejected.has(host)) return false;
    if (!roomHostAllowed(host.tagName, host.querySelector('nav, header, [role="navigation"], [role="banner"]') !== null)) {
      rejected.add(host);
      return false;
    }
    const block = stamp(roomEl(m), 'room');
    parent.insertBefore(block, host);
    // Squeezed (e.g. a column in a flex row): take it out again and use the floating panel. Remember the host, so the
    // removal (which the observer sees) doesn't put it back in a loop.
    if (!roomFits(block.getBoundingClientRect().width)) {
      block.remove();
      rejected.add(host);
      return false;
    }
    markOnce(parent, 'faceit-team');
    room = block;
    return true;
  }

  const wantVeto = (m: MatchInfo | null): m is MatchInfo => deps.vetoHelper && !!m && m.voting && m.pool.length > 0;

  function renderFloat(m: MatchInfo | null, roomInPage: boolean, vetoInPage: boolean): void {
    const key = `${gen}:${roomInPage}:${vetoInPage}`;
    if (float?.isConnected && key === floatKey) return;
    floatKey = key;
    const showVeto = wantVeto(m) && !vetoInPage;
    const showRoom = deps.roomStats && !roomInPage;
    if (!showRoom && !showVeto) { float?.remove(); float = null; return; }
    const { panel, body } = floatingPanel(collapsed, (c) => { collapsed = c; });
    if (!m) {
      body.append(h('div', 'muted', data.failed ? UNAVAILABLE : 'Loading…'));
    } else {
      if (showRoom) {
        panel.classList.add('hx-fc-float-wide');
        body.append(roomEl(m));
      } else panel.classList.add('hx-fc-float-veto');
      if (showVeto) body.append(vetoEl(m));
    }
    if (float?.isConnected) float.replaceWith(panel); else document.body.append(panel);
    float = panel;
  }

  function render(): void {
    const m = data.match;
    const roomInPage = !!m && deps.roomStats && placeRoom(m, renderCards(m));
    let vetoInPage = false;
    if (wantVeto(m)) {
      vetoInPage = veto.place(m, () => stamp(vetoEl(m), 'veto'), current);
      // Faceit's list not found (yet): look again later even if the page goes quiet.
      if (!vetoInPage) schedule(QUIET_SCAN_MS);
    } else veto.remove();
    renderFloat(m, roomInPage, vetoInPage);
  }

  const mo = new MutationObserver((records) => {
    // Our own insertions (into page nodes or inside ours) don't need a re-render; the page re-rendering does.
    if (records.every((r) => isOwnMutation(r, isOurNode))) return;
    schedule();
  });
  mo.observe(document.body, { childList: true, subtree: true });
  bump();

  return () => {
    stopped = true;
    loader.stop();
    mo.disconnect();
    clearTimeout(renderTimer);
    document.querySelectorAll(INJECTED).forEach((n) => n.remove());
    for (const mark of MARKS) {
      const attr = `data-hexline-${mark}`;
      document.querySelectorAll(`[${attr}]`).forEach((n) => n.removeAttribute(attr));
    }
  };
}
