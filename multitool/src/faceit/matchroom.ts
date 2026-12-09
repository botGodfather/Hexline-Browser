// Match room: loads the match and every player's stats, then shows them under the player cards, above each team,
// and in a floating Hexline panel (which also lists both teams when the cards can't be found on the page).
import type { FaceitClient } from './client';
import type { MapStat } from './types';
import { form, mapTable } from './stats';
import { ATTR, cardFor, findNameElement, markOnce } from './dom';
import {
  eloOf, mapStatsFromLifetime, parseMatch, remainingMaps, settled, teamAverage, teamSummary, vetoAdvice, type MatchInfo,
} from './matchroom-data';
import { UNAVAILABLE, floatingPanel, h, playerStrip, teamStrip, vetoTable, type PlayerView } from './matchroom-ui';

export interface MatchRoomDeps {
  client: FaceitClient;
  /** fetch that runs as the page (same-origin, with the user's Faceit session). */
  pageFetch: typeof fetch;
  formMatches: number;
}

const API = 'https://www.faceit.com/api/';
const POLL_MS = 5000;
/** Stop polling after 20 minutes even if the match never reports a settled state. */
const MAX_POLLS = 240;
const MAX_CARD_TEXT = 600;

async function pageJson(pageFetch: typeof fetch, url: string): Promise<unknown> {
  try {
    const res = await pageFetch(url, { credentials: 'include' });
    // Parse in our own compartment, so nothing from the page object graph leaks into ours.
    return res.ok ? JSON.parse(await res.text()) : null;
  } catch {
    return null;
  }
}

/** Starts the match room tool for one match. Returns a function that stops it and removes everything it added. */
export function startMatchRoom(matchId: string, deps: MatchRoomDeps): () => void {
  let stopped = false;
  let match: MatchInfo | null = null;
  let failed = false;
  let gen = 0;
  let me: { id: string; nickname: string } | null = null;
  const views = new Map<string, PlayerView>();
  const maps = new Map<string, MapStat[]>();
  let collapsed = false;
  let floatKey = '';
  let float: HTMLElement | null = null;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let polls = 0;

  const bump = (): void => { gen++; schedule(); };
  function schedule(): void {
    if (stopped || renderTimer !== undefined) return;
    renderTimer = setTimeout(() => { renderTimer = undefined; if (!stopped) render(); }, 400);
  }

  async function loadMatch(): Promise<MatchInfo | null> {
    const internal = parseMatch(await pageJson(deps.pageFetch, `${API}match/v2/match/${encodeURIComponent(matchId)}`));
    if (internal) return internal;
    return parseMatch(await deps.client.match(matchId));
  }

  async function loadPlayer(id: string, nickname: string, elo: number | null): Promise<void> {
    views.set(id, { nickname, elo, form: null, loaded: false });
    const [player, recent, life] = await Promise.all([
      elo === null ? deps.client.playerById(id) : Promise.resolve(null),
      deps.client.recent(id, deps.formMatches),
      deps.client.lifetime(id),
    ]);
    if (stopped) return;
    const known = elo ?? eloOf(player?.games?.cs2?.faceit_elo);
    views.set(id, { nickname, elo: known, form: recent ? form(recent) : null, loaded: true });
    maps.set(id, mapStatsFromLifetime(life));
    bump();
  }

  async function loadMe(): Promise<void> {
    const raw = await pageJson(deps.pageFetch, `${API}users/v1/sessions/me`);
    const p = (raw && typeof raw === 'object' ? ((raw as { payload?: unknown }).payload ?? raw) : null) as Record<string, unknown> | null;
    const id = typeof p?.id === 'string' ? p.id : typeof p?.guid === 'string' ? p.guid : '';
    const nickname = typeof p?.nickname === 'string' ? p.nickname : '';
    if (!stopped && (id || nickname)) { me = { id, nickname }; bump(); }
  }

  async function poll(): Promise<void> {
    const next = parseMatch(await pageJson(deps.pageFetch, `${API}match/v2/match/${encodeURIComponent(matchId)}`));
    if (stopped) return;
    if (next && match) {
      const changed = next.state !== match.state || next.voting !== match.voting
        || next.picked.join() !== match.picked.join() || next.dropped.join() !== match.dropped.join();
      for (const t of next.teams) {
        for (const p of t.players) if (!views.has(p.id)) void loadPlayer(p.id, p.nickname, p.elo);
      }
      match = next;
      if (changed) bump();
    }
    if (!settled(match?.state ?? '') && ++polls < MAX_POLLS) pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  async function start(): Promise<void> {
    match = await loadMatch();
    if (stopped) return;
    if (!match) { failed = true; bump(); return; }
    bump();
    void loadMe();
    for (const t of match.teams) for (const p of t.players) void loadPlayer(p.id, p.nickname, p.elo);
    if (!settled(match.state)) pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  /** Which team is ours (0 or 1), or null when we can't tell. */
  function ourTeam(m: MatchInfo): 0 | 1 | null {
    if (!me) return null;
    const mine = me;
    const i = m.teams.findIndex((t) => t.players.some((p) => (mine.id && p.id === mine.id)
      || (mine.nickname && p.nickname.toLowerCase() === mine.nickname.toLowerCase())));
    return i === -1 ? null : (i as 0 | 1);
  }

  const viewOf = (id: string, nickname: string, elo: number | null): PlayerView =>
    views.get(id) ?? { nickname, elo, form: null, loaded: false };

  function summaries(m: MatchInfo) {
    const avgs = m.teams.map((t) => teamAverage(t.players.map((p) => viewOf(p.id, p.nickname, p.elo).elo)));
    return [teamSummary(avgs[0], avgs[1]), teamSummary(avgs[1], avgs[0])];
  }

  /** Adds (or refreshes) our node tagged `key` under root; leaves it alone if it's from the current render. */
  function place(key: string, make: () => HTMLElement, put: (n: HTMLElement) => void, root: ParentNode): void {
    const old = root.querySelector<HTMLElement>(`[data-hx-key="${CSS.escape(key)}"]`);
    if (old && old.dataset.hxGen === String(gen)) return;
    const n = make();
    n.dataset.hxKey = key;
    n.dataset.hxGen = String(gen);
    if (old) old.replaceWith(n); else put(n);
  }

  /** Strips under player cards and above teams. Returns how many players got a card strip. */
  function renderCards(m: MatchInfo): number {
    const nicks = m.teams.flatMap((t) => t.players.map((p) => p.nickname));
    const sums = summaries(m);
    let anchored = 0;
    m.teams.forEach((t, ti) => {
      let firstCard: HTMLElement | null = null;
      for (const p of t.players) {
        const nameEl = findNameElement(document.body, p.nickname);
        if (!nameEl) continue;
        const card = cardFor(nameEl, nicks) as HTMLElement;
        if (card === document.body || card === document.documentElement || (card.textContent ?? '').length > MAX_CARD_TEXT) continue;
        markOnce(card, 'faceit-card');
        place(`p:${p.id}`, () => playerStrip(viewOf(p.id, p.nickname, p.elo)), (n) => card.append(n), card);
        firstCard ??= card;
        anchored++;
      }
      const fc = firstCard as HTMLElement | null;
      if (fc?.parentElement) {
        const parent = fc.parentElement;
        markOnce(parent, 'faceit-team');
        place(`t:${ti}`, () => teamStrip(t.name, sums[ti]), (n) => parent.insertBefore(n, fc), parent);
      }
    });
    return anchored;
  }

  function renderFloat(m: MatchInfo | null, fallback: boolean): void {
    const key = `${gen}:${fallback}`;
    if (float?.isConnected && key === floatKey) return;
    floatKey = key;
    const { panel, body } = floatingPanel(collapsed, (c) => { collapsed = c; });
    if (!m) {
      body.append(h('div', 'muted', failed ? UNAVAILABLE : 'Loading…'));
    } else {
      const sums = summaries(m);
      m.teams.forEach((t, ti) => {
        body.append(teamStrip(t.name, sums[ti]));
        if (fallback) {
          for (const p of t.players) {
            const v = viewOf(p.id, p.nickname, p.elo);
            const item = h('div', 'float-player');
            item.append(h('div', 'nick', p.nickname), playerStrip(v, 'player-float'));
            body.append(item);
          }
        }
      });
      if (m.voting && m.pool.length > 0) {
        const keys = m.pool.map((p) => p.key);
        const statsOf = (ti: number) => m.teams[ti].players.map((p) => maps.get(p.id) ?? []);
        const rows = mapTable(statsOf(0), statsOf(1), keys);
        const us = ourTeam(m);
        const weAreA = us !== 1;
        const remaining = remainingMaps(keys, m.picked, m.dropped);
        const ourLabel = us === null ? m.teams[0].name : 'Us';
        const theirLabel = us === null ? m.teams[1].name : 'Them';
        body.append(vetoTable(rows, m.pool, remaining, vetoAdvice(rows, remaining, weAreA), ourLabel, theirLabel, weAreA));
      }
    }
    if (float?.isConnected) float.replaceWith(panel); else document.body.append(panel);
    float = panel;
  }

  function render(): void {
    const anchored = match ? renderCards(match) : 0;
    const total = match ? match.teams.reduce((n, t) => n + t.players.length, 0) : 0;
    renderFloat(match, !!match && anchored < total);
  }

  const mo = new MutationObserver((records) => {
    // Ignore changes we made ourselves; the page re-rendering is what we care about.
    if (records.every((r) => r.target instanceof Element && r.target.closest(`[${ATTR}]`))) return;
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
    document.querySelectorAll(`[${ATTR}]`).forEach((n) => n.remove());
  };
}
