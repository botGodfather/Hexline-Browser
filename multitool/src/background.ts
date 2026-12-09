// Hexline MultiTool background page.
import { runClearMySins } from './clean';
import { downloadLists, indexedDbListStore, listsStale, listsUpdatedAt } from './lists';
import { enabledCategories, loadSettings } from './settings';
import { describeCategories, describeCounts } from './popup-text';
import { startActivityTracking } from './switch';
import { syncCookieWindowHiding } from './cookie-windows';
import { syncAdBlocker } from './adblock';

const REFRESH = 'ut1-refresh';

/** Downloads the category lists again when they are more than a week old — only once Clear my sins is in use. */
async function refreshListsIfStale(): Promise<void> {
  const s = await loadSettings();
  const { lastRun } = await browser.storage.local.get('lastRun');
  if (!s.clearMySinsEnabled || (!s.switchEnabled && !lastRun)) return;
  const store = indexedDbListStore();
  if (!listsStale(await listsUpdatedAt(store, enabledCategories(s)), Date.now())) return;
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, store); } catch { /* try again tomorrow */ }
}

// A daily check (created once, so restarts don't keep pushing it back), plus one at every start.
void browser.alarms.get(REFRESH).then((a) => { if (!a) browser.alarms.create(REFRESH, { periodInMinutes: 24 * 60 }); });
browser.alarms.onAlarm.addListener((alarm) => { if (alarm.name === REFRESH) void refreshListsIfStale(); });
void refreshListsIfStale();
browser.storage.onChanged.addListener((changes) => {
  if (changes.settings) { void refreshListsIfStale(); void publishStatus(); void syncCookieWindowHiding(); }
});

/** Whether the History page shows the button, and what it says it will remove (the turned-on categories). */
async function publishStatus(): Promise<void> {
  const s = await loadSettings();
  await browser.clearMySins.setStatus(JSON.stringify({ enabled: s.clearMySinsEnabled, categories: describeCategories(enabledCategories(s)) }));
}
void publishStatus();

// The "Clear my sins" button on the Library's History page.
browser.clearMySins.onRunRequested.addListener(async (id: string) => {
  let result;
  if (!(await loadSettings()).clearMySinsEnabled) {
    await browser.clearMySins.reportResult(id, JSON.stringify({ ok: false, text: 'Clear my sins is turned off in the MultiTool.' }));
    return;
  }
  try { result = { ok: true, text: describeCounts(await runClearMySins('manual')) }; }
  catch (e) { result = { ok: false, text: `Couldn't clear: ${(e as Error).message}` }; }
  await browser.clearMySins.reportResult(id, JSON.stringify(result));
});

browser.runtime.onMessage.addListener((msg: { type?: string }) => {
  if (msg?.type === 'clear-my-sins') return loadSettings().then((s) => (s.clearMySinsEnabled ? runClearMySins('manual') : undefined));
  return undefined;
});

startActivityTracking();
void syncCookieWindowHiding();
void syncAdBlocker();
