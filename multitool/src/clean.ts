// Clear my sins: removes every trace of flagged sites from the profile. On normal sites only matching history
// entries go. Nothing about what was removed is stored — only the counts of the last run, and two flags without
// details: `pending` (a run started deleting and hasn't finished) and `pendingLogins` (logins waited for a locked
// primary password).
import { Matcher, type Category } from './matcher';
import { downloadLists, indexedDbListStore, scanLists, type ListStore } from './lists';
import { enabledCategories, loadSettings, type Settings } from './settings';

export class NoListsError extends Error {}

export interface RunCounts { history: number; bookmarks: number; downloads: number; closedTabs: number; openTabs: number; logins: number; sites: number }

const hostOf = (url: string | undefined): string | null => {
  if (!url) return null;
  try { const u = new URL(url); return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; }
};

async function ensureLists(s: Settings, store: ListStore): Promise<void> {
  const cats = enabledCategories(s);
  const missing: Category[] = [];
  for (const c of cats) if (!(await store.get(c))) missing.push(c);
  if (missing.length) { try { await downloadLists(missing, s.listBaseUrl, store); } catch { /* checked below */ } }
  for (const c of cats) if (!(await store.get(c))) throw new NoListsError(`The ${c} list isn't available yet.`);
}

/** Scans the stored lists; a damaged list is downloaded again once, and counts as missing if that fails. */
async function scan(s: Settings, store: ListStore, hosts: Set<string>, urls: string[]) {
  try { return await scanLists(enabledCategories(s), store, hosts, urls); } catch { /* damaged: download again */ }
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, store); return await scanLists(enabledCategories(s), store, hosts, urls); }
  catch { throw new NoListsError('The category lists could not be read.'); }
}

/** Closes the given tabs; a window that would lose every tab gets a fresh one first, so the browser doesn't quit. */
async function closeTabs(ids: number[]): Promise<number> {
  const live = await browser.tabs.query({});
  const doomed = live.filter((t) => ids.includes(t.id!));
  for (const winId of new Set(doomed.map((t) => t.windowId))) {
    if (live.filter((t) => t.windowId === winId).every((t) => doomed.includes(t))) await browser.tabs.create({ windowId: winId });
  }
  let closed = 0;
  for (const t of doomed) { try { await browser.tabs.remove(t.id!); closed++; } catch { /* closed meanwhile */ } }
  return closed;
}

let current: Promise<RunCounts> | undefined;

/** One run at a time: asking while a run is going returns that run. */
export function runClearMySins(trigger: 'manual' | 'switch', store: ListStore = indexedDbListStore()): Promise<RunCounts> {
  current ??= run(trigger, store).finally(() => { current = undefined; });
  return current;
}

async function run(trigger: 'manual' | 'switch', store: ListStore): Promise<RunCounts> {
  const s = await loadSettings();
  await ensureLists(s, store);
  const counts: RunCounts = { history: 0, bookmarks: 0, downloads: 0, closedTabs: 0, openTabs: 0, logins: 0, sites: 0 };
  const { pending } = (await browser.storage.local.get('pending')) as { pending?: boolean };

  // A switch run never asks for a locked primary password: logins wait until it has been entered.
  const loginsReady = trigger === 'manual' || (await browser.clearMySins.loginsUnlocked());

  // Everything the profile knows about.
  const history = await browser.history.search({ text: '', startTime: 0, maxResults: 1_000_000 });
  const cookies = [...(await browser.cookies.getAll({})), ...(await browser.cookies.getAll({ partitionKey: {} }))];
  const bookmarks = (await browser.bookmarks.search({})).filter((b) => b.url);
  const downloads = await browser.downloads.search({});
  const tabs = await browser.tabs.query({});
  const sessionUrls = await browser.clearMySins.sessionUrls();
  const loginHosts = loginsReady ? await browser.clearMySins.loginHosts() : [];

  const hosts = new Set<string>(loginHosts);
  const urls: string[] = [];
  const addUrl = (u?: string) => { const h = hostOf(u); if (h && u) { hosts.add(h); urls.push(u); } };
  history.forEach((h) => addUrl(h.url));
  cookies.forEach((c) => hosts.add(c.domain.replace(/^\./, '').toLowerCase()));
  bookmarks.forEach((b) => addUrl(b.url));
  downloads.forEach((d) => { addUrl(d.url); addUrl(d.referrer); });
  tabs.forEach((t) => addUrl(t.url));
  sessionUrls.forEach((u) => addUrl(u));

  const m = new Matcher(await scan(s, store, hosts, urls), s.keep);
  const flagged = (u?: string) => (u ? m.classifyUrl(u) : null);
  const flaggedHosts = [...hosts].filter((h) => m.isFlaggedHost(h));
  const flaggedHistory = [...new Set(history.map((h) => h.url!).filter((u) => flagged(u)))];
  const found = flaggedHosts.length > 0 || flaggedHistory.length > 0;

  if (found) await browser.storage.local.set({ pending: true });

  // Open tabs of flagged sites (a page-only match on a normal site only loses its history entry).
  counts.openTabs = await closeTabs(tabs.filter((t) => flagged(t.url) === 'site').map((t) => t.id!));

  for (const url of flaggedHistory) { await browser.history.deleteUrl({ url }); counts.history++; }

  for (const b of bookmarks) if (flagged(b.url) === 'site') { await browser.bookmarks.remove(b.id); counts.bookmarks++; }

  for (const d of downloads) {
    if (flagged(d.url) === 'site' || flagged(d.referrer) === 'site') { await browser.downloads.erase({ id: d.id }); counts.downloads++; }
  }

  // After closing tabs, so the ones this run closed are forgotten too.
  counts.closedTabs = await browser.clearMySins.forgetClosedHosts(flaggedHosts);

  if (loginsReady) counts.logins = await browser.clearMySins.removeLogins(loginHosts.filter((h) => m.isFlaggedHost(h)));

  // Site data: whole sites when the registrable domain itself is flagged and no kept subdomain lives under it;
  // otherwise only the flagged hosts.
  const bases = await browser.clearMySins.baseDomains(flaggedHosts);
  const keepsUnder = (base: string) => s.keep.some((k) => k === base || k.endsWith(`.${base}`));
  const wholeSites = new Set<string>();
  const singleHosts: string[] = [];
  flaggedHosts.forEach((h, i) => { const base = bases[i]; if (base && m.isFlaggedHost(base) && !keepsUnder(base)) wholeSites.add(base); else singleHosts.push(h); });
  await browser.clearMySins.deleteSiteData([...wholeSites]);
  if (singleHosts.length) await browser.browsingData.remove({ hostnames: singleHosts }, { cookies: true, localStorage: true, indexedDB: true, serviceWorkers: true });
  counts.sites = wholeSites.size + singleHosts.length;

  // Finishing steps: also when an earlier run stopped halfway (its own counts may now be 0).
  if (found || pending) {
    await browser.clearMySins.forgetPreviousSession(flaggedHosts);
    if (counts.bookmarks || pending) await browser.clearMySins.refreshBookmarkBackups();
    await browser.browsingData.removeFormData({});
  }

  await browser.storage.local.set({ lastRun: { at: Date.now(), trigger, counts }, pendingLogins: !loginsReady });
  await browser.storage.local.remove('pending');
  return counts;
}
