// Faceit content script (www.faceit.com): follows the SPA's routes and runs the match room, profile and match history
// tools and the automations that are switched on, and swaps Faceit's level icons on every page, while the tool is on.
// It also saves who you are (level, Elo, today's change) for the MultiTool popup.
import { loadSettings, saveSettings, type Settings } from '../settings';
import { applyDoneChange, done, startAutomations } from './auto';
import { createClient } from './client';
import { onRoute, removeInjected, type Route } from './dom';
import { startLevelReplace } from './levels-replace';
import { startMatchRoom } from './matchroom';
import { clearNotices, showNotice, slowSeconds } from './notices';
import { startHistory, startProfile } from './profile';
import { HISTORY_SIZE, loadEloHistory } from './profile-run';
import { meOutcome, ME_DENIED, ME_FAILED, selfDue, selfRecord, SELF_KEY, SELF_TRIED_KEY, type FaceitSelf } from './self';
import { pageJson } from './shared';

declare const content: { fetch?: typeof fetch } | undefined;

/** Firefox content scripts have `content.fetch`, which runs as the page (its cookies, same-origin). */
const pageFetch: typeof fetch = typeof content !== 'undefined' && typeof content?.fetch === 'function'
  ? content.fetch.bind(content)
  : fetch.bind(globalThis);

/** Automations done in the last hours (automation:match id → when), so a reload doesn't repeat one. */
const DONE_KEY = 'faceitAutoDone';

const FEATURE_KEYS = ['faceitRoomStats', 'faceitVetoHelper', 'faceitProfile', 'faceitFormMatches'] as const;
const AUTO_KEYS = ['faceitAutoAccept', 'faceitAutoReady', 'faceitCopyConnect', 'faceitAutoConnect', 'faceitPositions',
  'faceitPositionsText'] as const;

let settings: Settings | null = null;
let route: Route | null = null;
let stop: (() => void) | null = null;
let stopAuto: (() => void) | null = null;
/** Faceit's own level icons swapped for ours, on every route. */
let stopLevels: (() => void) | null = null;
/** Route watching (history hook + body observer) runs only while the tool is on. */
let unwatch: (() => void) | null = null;
/** The backoff the "slow" notice was shown for, so each backoff gets one notice. */
let slowShownFor = 0;

const client = createClient((async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await fetch(input, init);
  // The client sets its backoff right after it sees the 429; look once it has.
  if (res.status === 429) setTimeout(slowNotice, 0);
  return res;
}) as typeof fetch, Date.now);

function slowNotice(): void {
  const until = client.retryAt();
  const now = Date.now();
  if (!unwatch || until <= now || until === slowShownFor) return;
  slowShownFor = until;
  showNotice({ kind: 'slow', seconds: slowSeconds(until, now) }, { ms: until - now });
}

let selfLoading = false;

/** Saves your level, Elo and today's change for the popup: at most every few minutes, only while signed in. */
async function refreshSelf(): Promise<void> {
  if (selfLoading) return;
  selfLoading = true;
  try {
    const got = (await browser.storage.local.get([SELF_KEY, SELF_TRIED_KEY])) as Record<string, unknown>;
    if (!selfDue(got[SELF_KEY] as FaceitSelf | undefined, Date.now(), got[SELF_TRIED_KEY] as number | undefined)) return;
    // Counts as tried before anything can fail, so a failure also waits the full time.
    await browser.storage.local.set({ [SELF_TRIED_KEY]: Date.now() });
    const me = meOutcome(await pageJson(pageFetch, 'https://www.faceit.com/api/users/v1/sessions/me', ME_FAILED,
      ME_FAILED, ME_DENIED));
    if (me === 'unknown') return;
    // Signed out: the popup must not keep showing the account that was signed in before.
    if (me === 'signed-out') {
      await browser.storage.local.remove(SELF_KEY);
      return;
    }
    const [player, rows] = await Promise.all([client.playerById(me.id), loadEloHistory(pageFetch, me.id, HISTORY_SIZE)]);
    const rec = selfRecord(me, player, rows, Date.now());
    if (rec && unwatch) await browser.storage.local.set({ [SELF_KEY]: rec });
  } catch { /* the popup keeps what it has */ } finally {
    selfLoading = false;
  }
}

function startTool(): void {
  stop?.();
  stop = null;
  removeInjected(document);
  const s = settings;
  if (!s || !route) return;
  if (route.kind === 'match' && (s.faceitRoomStats || s.faceitVetoHelper)) {
    stop = startMatchRoom(route.matchId, {
      client, pageFetch, formMatches: s.faceitFormMatches, roomStats: s.faceitRoomStats, vetoHelper: s.faceitVetoHelper,
    });
  } else if (route.kind === 'profile' && s.faceitProfile) stop = startProfile(route.nickname, { client, pageFetch });
  else if (route.kind === 'history' && s.faceitProfile) stop = startHistory(route.nickname, { client, pageFetch });
}

function startAuto(): void {
  stopAuto?.();
  stopAuto = null;
  const s = settings;
  if (!s || !route) return;
  stopAuto = startAutomations(route, {
    accept: s.faceitAutoAccept, ready: s.faceitAutoReady, copy: s.faceitCopyConnect, connect: s.faceitAutoConnect,
    positions: s.faceitPositions, positionsText: s.faceitPositionsText,
  }, {
    pageFetch,
    turnOffAccept: () => { void saveSettings({ faceitAutoAccept: false }).catch(() => { /* stays on */ }); },
    persist: (entries) => { void browser.storage.local.set({ [DONE_KEY]: entries }).catch(() => { /* memory only */ }); },
  });
}

function enable(): void {
  if (unwatch) return;
  route = null;
  stopLevels ??= startLevelReplace();
  unwatch = onRoute((r) => {
    const same = route !== null && JSON.stringify(r) === JSON.stringify(route);
    route = r;
    if (same) return;
    startTool();
    startAuto();
    void refreshSelf();
  });
}

function disable(): void {
  unwatch?.();
  unwatch = null;
  stop?.();
  stop = null;
  stopAuto?.();
  stopAuto = null;
  stopLevels?.();
  stopLevels = null;
  removeInjected(document);
  clearNotices();
}

async function main(): Promise<void> {
  try {
    const stored = (await browser.storage.local.get(DONE_KEY)) as Record<string, unknown>;
    done.seed((stored[DONE_KEY] ?? {}) as Record<string, unknown>);
  } catch { /* start with nothing done */ }
  settings = await loadSettings();
  if (settings.faceitEnabled) enable();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    // Another tab on the same room acted: count it as done here too.
    applyDoneChange(done, changes, DONE_KEY);
    if (!changes.settings) return;
    loadSettings().then((next) => {
      const prev = settings;
      settings = next;
      if (!next.faceitEnabled) { disable(); return; }
      if (!unwatch || !prev) { enable(); return; }
      if (FEATURE_KEYS.some((k) => prev[k] !== next[k])) startTool();
      if (AUTO_KEYS.some((k) => prev[k] !== next[k])) startAuto();
    }).catch(() => { /* keep the current state */ });
  });
}

void main().catch(() => { /* never throw into the page */ });
