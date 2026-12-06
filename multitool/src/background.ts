// Hexline MultiTool background page.
import { runClearMySins } from './clean';
import { downloadLists, indexedDbListStore } from './lists';
import { enabledCategories, loadSettings } from './settings';
import { startActivityTracking } from './switch';

const REFRESH = 'ut1-refresh';

async function scheduleListRefresh(): Promise<void> {
  const s = await loadSettings();
  const { lastRun } = await browser.storage.local.get('lastRun');
  if (s.switchEnabled || lastRun) browser.alarms.create(REFRESH, { periodInMinutes: 7 * 24 * 60 });
  else await browser.alarms.clear(REFRESH);
}

browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== REFRESH) return;
  const s = await loadSettings();
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, indexedDbListStore()); } catch { /* try again next week */ }
});

browser.runtime.onMessage.addListener((msg: { type?: string }) => {
  if (msg?.type === 'clear-my-sins') return runClearMySins('manual').finally(scheduleListRefresh);
  return undefined;
});

browser.storage.onChanged.addListener((changes) => { if (changes.settings) void scheduleListRefresh(); });
void scheduleListRefresh();
startActivityTracking();
