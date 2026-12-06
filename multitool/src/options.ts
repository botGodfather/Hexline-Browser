// MultiTool settings: the Clear my sins switch, categories and keep list, and hiding VG's cookie window.
import { CATEGORIES } from './matcher';
import { downloadLists, indexedDbListStore } from './lists';
import { enabledCategories, loadSettings, saveSettings } from './settings';
import { describeCounts } from './popup-text';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** One domain per line: lowercased, scheme/path/port and a leading www. removed, international names as punycode.
 *  Returns kept domains and rejected lines. */
export function parseKeepList(text: string): { domains: string[]; rejected: string[] } {
  const domains = new Set<string>(); const rejected: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let host = line.toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0];
    // Names with letters such as æ, ø, å are stored as the browser sees them (punycode: xn--…).
    try { host = new URL(`http://${host}`).hostname; } catch { host = ''; }
    host = host.replace(/^www\./, '');
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) domains.add(host); else rejected.push(line);
  }
  return { domains: [...domains], rejected };
}

async function render(): Promise<void> {
  const s = await loadSettings();
  $<HTMLInputElement>('switch').checked = s.switchEnabled;
  $<HTMLInputElement>('hide-cookie-windows').checked = s.hideCookieWindows;
  $<HTMLInputElement>('days').value = String(s.days);
  for (const c of CATEGORIES) $<HTMLInputElement>(`cat-${c}`).checked = s.categories[c];
  $<HTMLTextAreaElement>('keep').value = s.keep.join('\n');
  const updated = await indexedDbListStore().updatedAt();
  $('lists').textContent = updated ? `Category lists updated ${new Date(updated).toLocaleString()}.` : 'Category lists not downloaded yet.';
  const { lastRun } = (await browser.storage.local.get('lastRun')) as { lastRun?: { at: number; counts: Parameters<typeof describeCounts>[0] } };
  $('last-run').textContent = lastRun ? `Last run ${new Date(lastRun.at).toLocaleString()}: ${describeCounts(lastRun.counts)}` : 'Not run yet.';
}

$('save').addEventListener('click', async () => {
  const { domains, rejected } = parseKeepList($<HTMLTextAreaElement>('keep').value);
  const raw = $<HTMLInputElement>('days').value.trim();
  const days = raw === '' || !Number.isFinite(Number(raw)) ? 14 : Math.max(1, Math.floor(Number(raw)));
  await saveSettings({
    switchEnabled: $<HTMLInputElement>('switch').checked, days, keep: domains,
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, $<HTMLInputElement>(`cat-${c}`).checked])) as Record<(typeof CATEGORIES)[number], boolean>,
  });
  await render();
  $('keep-error').textContent = rejected.length ? `Not saved (not a domain):\n${rejected.join('\n')}` : '';
});

$('hide-cookie-windows').addEventListener('change', () =>
  void saveSettings({ hideCookieWindows: $<HTMLInputElement>('hide-cookie-windows').checked }));

$('update').addEventListener('click', async () => {
  const s = await loadSettings();
  $('lists').textContent = 'Updating…';
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, indexedDbListStore()); } catch (e) { $('lists').textContent = `Update failed: ${(e as Error).message}`; return; }
  await render();
});

void render();
