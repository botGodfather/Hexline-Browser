// Faceit content script (www.faceit.com): follows the SPA's routes and runs the match room tool while it's switched on.
import { loadSettings } from '../settings';
import { createClient } from './client';
import { onRoute, removeInjected, type Route } from './dom';
import { startMatchRoom } from './matchroom';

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

function apply(): void {
  stop?.();
  stop = null;
  removeInjected(document);
  if (!enabled) return;
  if (route.kind === 'match') stop = startMatchRoom(route.matchId, { client, pageFetch, formMatches });
}

async function main(): Promise<void> {
  const s = await loadSettings();
  enabled = s.faceitEnabled;
  formMatches = s.faceitFormMatches;
  onRoute((r) => {
    const same = r.kind === route.kind && JSON.stringify(r) === JSON.stringify(route);
    route = r;
    if (!same || !stop) apply();
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    void loadSettings().then((next) => {
      if (next.faceitEnabled === enabled && next.faceitFormMatches === formMatches) return;
      enabled = next.faceitEnabled;
      formMatches = next.faceitFormMatches;
      apply();
    });
  });
}

void main().catch(() => { /* never throw into the page */ });
