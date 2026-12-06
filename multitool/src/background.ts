// Hexline MultiTool background page.
import { runClearMySins } from './clean';
import { downloadLists, indexedDbListStore, listsStale } from './lists';
import { enabledCategories, loadSettings } from './settings';
import { startActivityTracking } from './switch';

const REFRESH = 'ut1-refresh';

/** Downloads the category lists again when they are more than a week old — only once Clear my sins is in use. */
async function refreshListsIfStale(): Promise<void> {
  const s = await loadSettings();
  const { lastRun } = await browser.storage.local.get('lastRun');
  if (!s.switchEnabled && !lastRun) return;
  const store = indexedDbListStore();
  if (!listsStale(await store.updatedAt(), Date.now())) return;
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, store); } catch { /* try again tomorrow */ }
}

// A daily check (created once, so restarts don't keep pushing it back), plus one at every start.
void browser.alarms.get(REFRESH).then((a) => { if (!a) browser.alarms.create(REFRESH, { periodInMinutes: 24 * 60 }); });
browser.alarms.onAlarm.addListener((alarm) => { if (alarm.name === REFRESH) void refreshListsIfStale(); });
void refreshListsIfStale();
browser.storage.onChanged.addListener((changes) => { if (changes.settings) void refreshListsIfStale(); });

browser.runtime.onMessage.addListener((msg: { type?: string }) => {
  if (msg?.type === 'clear-my-sins') return runClearMySins('manual');
  return undefined;
});

startActivityTracking();
