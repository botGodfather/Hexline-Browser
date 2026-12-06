// Clear my sins: removes every trace of flagged sites from the profile. On normal sites only matching history
// entries (and open tabs) go. Nothing about what was removed is stored — only the counts of the last run.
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

export async function runClearMySins(trigger: 'manual' | 'switch', store: ListStore = indexedDbListStore()): Promise<RunCounts> {
  const s = await loadSettings();
  await ensureLists(s, store);
  const counts: RunCounts = { history: 0, bookmarks: 0, downloads: 0, closedTabs: 0, openTabs: 0, logins: 0, sites: 0 };

  // Everything the profile knows about.
  const history = await browser.history.search({ text: '', startTime: 0, maxResults: 1_000_000 });
  const cookies = [...(await browser.cookies.getAll({})), ...(await browser.cookies.getAll({ partitionKey: {} }))];
  const bookmarks = (await browser.bookmarks.search({})).filter((b) => b.url);
  const downloads = await browser.downloads.search({});
  const closed = await browser.sessions.getRecentlyClosed();
  const tabs = await browser.tabs.query({});
  const loginHosts = await browser.clearMySins.loginHosts();

  const hosts = new Set<string>(loginHosts);
  const urls: string[] = [];
  const addUrl = (u?: string) => { const h = hostOf(u); if (h && u) { hosts.add(h); urls.push(u); } };
  history.forEach((h) => addUrl(h.url));
  cookies.forEach((c) => hosts.add(c.domain.replace(/^\./, '').toLowerCase()));
  bookmarks.forEach((b) => addUrl(b.url));
  downloads.forEach((d) => { addUrl(d.url); addUrl(d.referrer); });
  closed.forEach((c) => (c.tab ? [c.tab] : c.window?.tabs ?? []).forEach((t) => addUrl(t.url)));
  tabs.forEach((t) => addUrl(t.url));

  const m = new Matcher(await scanLists(enabledCategories(s), store, hosts, urls), s.keep);
  const flagged = (u?: string) => (u ? m.classifyUrl(u) : null);
  const flaggedHosts = [...hosts].filter((h) => m.isFlaggedHost(h));
  const pageHosts = new Set(urls.filter((u) => flagged(u) === 'page').map((u) => hostOf(u)!));

  // Open tabs first (a window losing every tab gets a fresh one, so the browser doesn't quit).
  const doomed = tabs.filter((t) => flagged(t.url));
  for (const winId of new Set(doomed.map((t) => t.windowId))) {
    if (tabs.filter((t) => t.windowId === winId).every((t) => doomed.includes(t))) await browser.tabs.create({ windowId: winId });
  }
  if (doomed.length) await browser.tabs.remove(doomed.map((t) => t.id!));
  counts.openTabs = doomed.length;

  for (const url of new Set(history.map((h) => h.url!).filter((u) => flagged(u)))) { await browser.history.deleteUrl({ url }); counts.history++; }

  for (const b of bookmarks) if (flagged(b.url) === 'site') { await browser.bookmarks.remove(b.id); counts.bookmarks++; }

  for (const d of downloads) {
    if (flagged(d.url) === 'site' || flagged(d.referrer) === 'site') { await browser.downloads.erase({ id: d.id }); counts.downloads++; }
  }

  for (const c of closed) {
    if (c.tab && flagged(c.tab.url) && c.tab.sessionId) { await browser.sessions.forgetClosedTab(c.tab.windowId!, c.tab.sessionId); counts.closedTabs++; }
    if (c.window?.sessionId && (c.window.tabs ?? []).some((t) => flagged(t.url))) { await browser.sessions.forgetClosedWindow(c.window.sessionId); counts.closedTabs += c.window.tabs?.length ?? 0; }
  }

  counts.logins = await browser.clearMySins.removeLogins(loginHosts.filter((h) => m.isFlaggedHost(h)));

  // Site data: whole sites when the registrable domain itself is flagged; otherwise only the flagged host.
  const bases = await browser.clearMySins.baseDomains(flaggedHosts);
  const wholeSites = new Set<string>();
  const singleHosts: string[] = [];
  flaggedHosts.forEach((h, i) => { const base = bases[i]; if (base && m.isFlaggedHost(base)) wholeSites.add(base); else singleHosts.push(h); });
  await browser.clearMySins.deleteSiteData([...wholeSites]);
  if (singleHosts.length) await browser.browsingData.remove({ hostnames: singleHosts }, { cookies: true, localStorage: true, indexedDB: true, serviceWorkers: true });
  counts.sites = wholeSites.size + singleHosts.length;

  const foundAnything = Object.values(counts).some((n) => n > 0);
  if (foundAnything) {
    await browser.clearMySins.forgetPreviousSession([...flaggedHosts, ...pageHosts]);
    if (counts.bookmarks) await browser.clearMySins.refreshBookmarkBackups();
    await browser.browsingData.removeFormData({});
  }

  await browser.storage.local.set({ lastRun: { at: Date.now(), trigger, counts } });
  return counts;
}
