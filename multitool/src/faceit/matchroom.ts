// Match room: loads the match and every player's stats, then shows them under the player cards, above each team,
// and in a floating Hexline panel (which also lists both teams when the cards can't be found on the page).
import type { FaceitClient } from './client';
import type { MapStat } from './types';
import { form, mapTable } from './stats';
import { INJECTED, cardFor, findNameElement, isOurNode, isOwnMutation, markOnce } from './dom';
import {
  mapStatsFromLifetime, parseMatch, remainingMaps, shouldPoll, teamAverage, teamSummary, vetoAdvice, type MatchInfo, type RosterPlayer,
} from './matchroom-data';
import { eloOf, pageJson, rearm, retryDelay } from './shared';
import { playerStrip, teamStrip, vetoTable, type PlayerView } from './matchroom-ui';
import { UNAVAILABLE, floatingPanel, h } from './ui';

export interface MatchRoomDeps {
  client: FaceitClient;
  /** fetch that runs as the page (same-origin, with the user's Faceit session). */
  pageFetch: typeof fetch;
  formMatches: number;
  /** Strips under the player cards and above each team (and the floating fallback list). */
  roomStats: boolean;
  /** The map vote table while the vote is on. */
  vetoHelper: boolean;
}

const API = 'https://www.faceit.com/api/';
const POLL_MS = 5000;
const RENDER_MS = 400;
/** Looking for cards we haven't found yet walks the page text, so do it at most this often. */
const SCAN_MS = 1500;
const MAX_CARD_TEXT = 600;
/** While some cards are missing and the page is quiet, look again this often. */
const QUIET_SCAN_MS = 5000;
const MARKS = ['faceit-card', 'faceit-team'];

/** Starts the match room tool for one match. Returns a function that stops it and removes everything it added. */
export function startMatchRoom(matchId: string, deps: MatchRoomDeps): () => void {
  const matchUrl = `${API}match/v2/match/${encodeURIComponent(matchId)}`;
  let stopped = false;
  let match: MatchInfo | null = null;
  let failed = false;
  let gen = 0;
  let me: { id: string; nickname: string } | null = null;
  const views = new Map<string, PlayerView>();
  const maps = new Map<string, MapStat[]>();
  /** Players whose stats failed to load, waiting for a retry. */
  const needs = new Set<string>();
  /** Where each player's strip lives, so a re-render doesn't search the page again while it's still there. */
  const anchors = new Map<string, { card: HTMLElement; strip: HTMLElement }>();
  let collapsed = false;
  let floatKey = '';
  let float: HTMLElement | null = null;
  let lastScan = 0;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let renderDue = 0;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let polls = 0;
  let misses = 0;
  let retries = 0;

  const bump = (): void => { gen++; schedule(); };
  function schedule(delay = RENDER_MS): void {
    const now = Date.now();
    if (stopped || !rearm(renderTimer === undefined ? null : renderDue, now, delay)) return;
    clearTimeout(renderTimer);
    renderDue = now + delay;
    renderTimer = setTimeout(() => { renderTimer = undefined; if (!stopped) render(); }, delay);
  }

  /** One reload of whatever failed, after the client's backoff; gives up after a few tries. */
  function scheduleRetry(): void {
    if (stopped || retryTimer !== undefined) return;
    const delay = retryDelay(Date.now(), deps.client.retryAt(), retries);
    if (delay === null) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      retries++;
      if (!match) { void start(); return; }
      const all = match.teams.flatMap((t) => t.players);
      for (const id of [...needs]) {
        const p = all.find((x) => x.id === id);
        if (p) void loadPlayer(p);
      }
    }, delay);
  }

  async function loadMatch(): Promise<MatchInfo | null> {
    const internal = parseMatch(await pageJson(deps.pageFetch, matchUrl));
    if (internal) return internal;
    return parseMatch(await deps.client.match(matchId));
  }

  async function loadPlayer(p: RosterPlayer): Promise<void> {
    if (!views.has(p.id)) views.set(p.id, { nickname: p.nickname, elo: p.elo, form: null, loaded: false });
    let ok = false;
    try {
      // Without room stats only the per-map numbers (vote helper) are needed.
      const [player, recent, life] = await Promise.all([
        deps.roomStats && p.elo === null ? deps.client.playerById(p.id) : Promise.resolve(null),
        deps.roomStats ? deps.client.recent(p.id, deps.formMatches) : Promise.resolve(null),
        deps.vetoHelper ? deps.client.lifetime(p.id) : Promise.resolve(null),
      ]);
      if (stopped) return;
      const elo = p.elo ?? eloOf(player?.games?.cs2?.faceit_elo);
      views.set(p.id, { nickname: p.nickname, elo, form: recent ? form(recent) : null, loaded: true });
      maps.set(p.id, mapStatsFromLifetime(life));
      ok = (!deps.roomStats || recent !== null) && (!deps.vetoHelper || life !== null);
    } catch {
      if (stopped) return;
      views.set(p.id, { nickname: p.nickname, elo: p.elo, form: null, loaded: true });
    }
    if (ok) needs.delete(p.id);
    else { needs.add(p.id); scheduleRetry(); }
    bump();
  }

  async function loadMe(): Promise<void> {
    const raw = await pageJson(deps.pageFetch, `${API}users/v1/sessions/me`);
    const p = (raw && typeof raw === 'object' ? ((raw as { payload?: unknown }).payload ?? raw) : null) as Record<string, unknown> | null;
    const id = typeof p?.id === 'string' ? p.id : typeof p?.guid === 'string' ? p.guid : '';
    const nickname = typeof p?.nickname === 'string' ? p.nickname : '';
    if (!stopped && (id || nickname)) { me = { id, nickname }; bump(); }
  }

  function nextPoll(): void {
    if (!stopped && shouldPoll(match?.state ?? '', polls, misses)) pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  async function poll(): Promise<void> {
    polls++;
    const next = parseMatch(await pageJson(deps.pageFetch, matchUrl));
    if (stopped) return;
    if (!next) misses++;
    else if (match) {
      misses = 0;
      const changed = next.state !== match.state || next.voting !== match.voting
        || next.picked.join() !== match.picked.join() || next.dropped.join() !== match.dropped.join();
      for (const t of next.teams) for (const p of t.players) if (!views.has(p.id)) void loadPlayer(p);
      match = next;
      if (changed) bump();
    }
    nextPoll();
  }

  async function start(): Promise<void> {
    const m = await loadMatch();
    if (stopped) return;
    if (!m) { failed = true; bump(); scheduleRetry(); return; }
    match = m;
    failed = false;
    bump();
    void loadMe();
    for (const t of m.teams) for (const p of t.players) void loadPlayer(p);
    nextPoll();
  }

  /** Which team is ours (0 or 1), or null when we can't tell. */
  function ourTeam(m: MatchInfo): 0 | 1 | null {
    if (!me) return null;
    const mine = me;
    const i = m.teams.findIndex((t) => t.players.some((p) => (mine.id && p.id === mine.id)
      || (mine.nickname && p.nickname.toLowerCase() === mine.nickname.toLowerCase())));
    return i === -1 ? null : (i as 0 | 1);
  }

  const viewOf = (p: RosterPlayer): PlayerView => views.get(p.id) ?? { nickname: p.nickname, elo: p.elo, form: null, loaded: false };

  function summaries(m: MatchInfo) {
    const avgs = m.teams.map((t) => teamAverage(t.players.map((p) => viewOf(p).elo)));
    return [teamSummary(avgs[0], avgs[1]), teamSummary(avgs[1], avgs[0])];
  }

  const stamp = (n: HTMLElement, key: string): HTMLElement => { n.dataset.hxKey = key; n.dataset.hxGen = String(gen); return n; };
  const current = (n: HTMLElement): boolean => n.dataset.hxGen === String(gen);

  /** The card a player's strip should go under, or null if it isn't on the page. Walks the page text. */
  function locate(p: RosterPlayer, nicks: string[]): HTMLElement | null {
    const nameEl = findNameElement(document.body, p.nickname);
    if (!nameEl) return null;
    const card = cardFor(nameEl, nicks) as HTMLElement;
    if (card === document.body || card === document.documentElement || (card.textContent ?? '').length > MAX_CARD_TEXT) return null;
    return card;
  }

  /** Strips under player cards and above teams. Returns how many players have a card strip. */
  function renderCards(m: MatchInfo): number {
    const nicks = m.teams.flatMap((t) => t.players.map((p) => p.nickname));
    const sums = summaries(m);
    const now = Date.now();
    const mayScan = now - lastScan >= SCAN_MS;
    let scanned = false;
    let missing = false;
    let anchored = 0;
    m.teams.forEach((t, ti) => {
      let firstCard: HTMLElement | null = null;
      for (const p of t.players) {
        const a = anchors.get(p.id);
        if (a && a.strip.isConnected) {
          if (!current(a.strip)) {
            const strip = stamp(playerStrip(viewOf(p)), `p:${p.id}`);
            a.strip.replaceWith(strip);
            a.strip = strip;
          }
        } else {
          anchors.delete(p.id);
          if (!mayScan) { missing = true; continue; }
          scanned = true;
          const card = locate(p, nicks);
          if (!card) { missing = true; continue; }
          markOnce(card, 'faceit-card');
          const strip = stamp(playerStrip(viewOf(p)), `p:${p.id}`);
          card.append(strip);
          anchors.set(p.id, { card, strip });
        }
        firstCard ??= anchors.get(p.id)!.card;
        anchored++;
      }
      const fc = firstCard as HTMLElement | null;
      const parent = fc?.parentElement;
      if (fc && parent) {
        const old = parent.querySelector<HTMLElement>(`:scope > [data-hx-key="t:${ti}"]`);
        if (!old || !current(old)) {
          markOnce(parent, 'faceit-team');
          const strip = stamp(teamStrip(t.name, sums[ti]), `t:${ti}`);
          if (old) old.replaceWith(strip); else parent.insertBefore(strip, fc);
        }
      }
    });
    if (scanned) lastScan = now;
    // Cards not found yet: look again later even if the page goes quiet.
    if (missing) schedule(QUIET_SCAN_MS);
    return anchored;
  }

  function renderFloat(m: MatchInfo | null, fallback: boolean): void {
    const key = `${gen}:${fallback}`;
    if (float?.isConnected && key === floatKey) return;
    floatKey = key;
    const showVeto = deps.vetoHelper && !!m && m.voting && m.pool.length > 0;
    if (!deps.roomStats && !showVeto) { float?.remove(); float = null; return; }
    const { panel, body } = floatingPanel(collapsed, (c) => { collapsed = c; });
    if (!m) {
      body.append(h('div', 'muted', failed ? UNAVAILABLE : 'Loading…'));
    } else {
      const sums = summaries(m);
      if (deps.roomStats) m.teams.forEach((t, ti) => {
        body.append(teamStrip(t.name, sums[ti]));
        if (!fallback) return;
        for (const p of t.players) {
          const item = h('div', 'float-player');
          item.append(h('div', 'nick', p.nickname), playerStrip(viewOf(p), 'player-float'));
          body.append(item);
        }
      });
      if (showVeto) {
        const keys = m.pool.map((p) => p.key);
        const statsOf = (ti: number) => m.teams[ti].players.map((p) => maps.get(p.id) ?? []);
        const rows = mapTable(statsOf(0), statsOf(1), keys);
        const us = ourTeam(m);
        const weAreA = us !== 1;
        const remaining = remainingMaps(keys, m.picked, m.dropped);
        body.append(vetoTable(rows, m.pool, remaining, vetoAdvice(rows, remaining, weAreA), {
          ours: us === null ? m.teams[0].name : 'Us',
          theirs: us === null ? m.teams[1].name : 'Them',
          adviceFor: us === null ? m.teams[0].name : null,
        }, weAreA));
      }
    }
    if (float?.isConnected) float.replaceWith(panel); else document.body.append(panel);
    float = panel;
  }

  function render(): void {
    const anchored = match && deps.roomStats ? renderCards(match) : 0;
    const total = match ? match.teams.reduce((n, t) => n + t.players.length, 0) : 0;
    renderFloat(match, deps.roomStats && !!match && anchored < total);
  }

  const mo = new MutationObserver((records) => {
    // Our own insertions (into page nodes or inside ours) don't need a re-render; the page re-rendering does.
    if (records.every((r) => isOwnMutation(r, isOurNode))) return;
    schedule();
  });
  mo.observe(document.body, { childList: true, subtree: true });
  bump();
  void start();

  return () => {
    stopped = true;
    mo.disconnect();
    clearTimeout(renderTimer);
    clearTimeout(pollTimer);
    clearTimeout(retryTimer);
    document.querySelectorAll(INJECTED).forEach((n) => n.remove());
    for (const mark of MARKS) {
      const attr = `data-hexline-${mark}`;
      document.querySelectorAll(`[${attr}]`).forEach((n) => n.removeAttribute(attr));
    }
  };
}
