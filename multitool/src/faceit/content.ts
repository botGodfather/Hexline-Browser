// Faceit content script (www.faceit.com): follows the SPA's routes and runs the match room, profile and match history
// tools while it's switched on.
import { loadSettings } from '../settings';
import { createClient } from './client';
import { onRoute, removeInjected, type Route } from './dom';
import { startMatchRoom } from './matchroom';
import { startHistory, startProfile } from './profile';

declare const content: { fetch?: typeof fetch } | undefined;

/** Firefox content scripts have `content.fetch`, which runs as the page (its cookies, same-origin). */
const pageFetch: typeof fetch = typeof content !== 'undefined' && typeof content?.fetch === 'function'
  ? content.fetch.bind(content)
  : fetch.bind(globalThis);
const client = createClient(fetch.bind(globalThis), Date.now);

let enabled = false;
let formMatches = 10;
let route: Route = { kind: 'other' };
let stop: (() => void) | null = null;
/** Route watching (history hook + body observer) runs only while the tool is on. */
let unwatch: (() => void) | null = null;

function startTool(): void {
  stop?.();
  stop = null;
  removeInjected(document);
  if (route.kind === 'match') stop = startMatchRoom(route.matchId, { client, pageFetch, formMatches });
  else if (route.kind === 'profile') stop = startProfile(route.nickname, { client, pageFetch });
  else if (route.kind === 'history') stop = startHistory(route.nickname, { client, pageFetch });
}

function enable(): void {
  if (unwatch) return;
  route = { kind: 'other' };
  unwatch = onRoute((r) => {
    const same = JSON.stringify(r) === JSON.stringify(route);
    route = r;
    if (!same || !stop) startTool();
  });
}

function disable(): void {
  unwatch?.();
  unwatch = null;
  stop?.();
  stop = null;
  removeInjected(document);
}

async function main(): Promise<void> {
  const s = await loadSettings();
  enabled = s.faceitEnabled;
  formMatches = s.faceitFormMatches;
  if (enabled) enable();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    loadSettings().then((next) => {
      if (next.faceitEnabled === enabled && next.faceitFormMatches === formMatches) return;
      const formChanged = next.faceitFormMatches !== formMatches;
      enabled = next.faceitEnabled;
      formMatches = next.faceitFormMatches;
      if (!enabled) disable();
      else if (!unwatch) enable();
      else if (formChanged) startTool();
    }).catch(() => { /* keep the current state */ });
  });
}

void main().catch(() => { /* never throw into the page */ });
