// The N-day switch: when the browser hasn't been used for N days (setting, default 14), Clear my sins runs on its
// own at the next start — or at the first activity after a long gap while the browser stayed open — silently.
import { NoListsError, runClearMySins } from './clean';
import { loadSettings, type Settings } from './settings';

const DAY = 86_400_000;

export function shouldRunSwitch(now: number, lastUsedAt: number | undefined, s: Pick<Settings, 'switchEnabled' | 'days'>): boolean {
  if (!s.switchEnabled || lastUsedAt === undefined) return false;
  return now - lastUsedAt >= s.days * DAY;
}

/** Waits until session restore has settled: the tab count unchanged for 2 s (at most 20 s). */
async function waitForSessionRestore(): Promise<void> {
  let last = -1, stableSince = Date.now();
  const started = Date.now();
  while (Date.now() - started < 20_000) {
    const n = (await browser.tabs.query({})).length;
    if (n !== last) { last = n; stableSince = Date.now(); } else if (Date.now() - stableSince >= 2_000) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

let running = false;
let lastCheck = 0;

/** Records use of the browser, first running the switch if the previous use was N or more days ago. */
async function checkSwitch(atStartup: boolean): Promise<void> {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    const s = await loadSettings();
    const { lastUsedAt } = (await browser.storage.local.get('lastUsedAt')) as { lastUsedAt?: number };
    if (shouldRunSwitch(now, lastUsedAt, s)) {
      if (atStartup) await waitForSessionRestore();
      try { await runClearMySins('switch'); }
      catch (e) { if (e instanceof NoListsError) return; throw e; } // no lists yet: keep lastUsedAt, try at next start
    }
    await browser.storage.local.set({ lastUsedAt: now });
  } finally { running = false; }
}

export function startActivityTracking(): void {
  const onActivity = () => {
    const now = Date.now();
    if (now - lastCheck < 60_000) return;
    lastCheck = now;
    void checkSwitch(false);
  };
  browser.tabs.onActivated.addListener(onActivity);
  browser.tabs.onUpdated.addListener((_id, info) => { if (info.status === 'complete') onActivity(); });
  browser.windows.onFocusChanged.addListener((id) => { if (id !== browser.windows.WINDOW_ID_NONE) onActivity(); });
  lastCheck = Date.now();
  void checkSwitch(true);
}
