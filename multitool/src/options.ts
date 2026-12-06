// MultiTool settings: every tool with its on/off switch and, below it, its own settings (Clear my sins: the
// automatic switch, categories and keep list; cookie windows: the sites).
import { CATEGORIES } from './matcher';
import { downloadLists, indexedDbListStore } from './lists';
import { enabledCategories, loadSettings, saveSettings } from './settings';
import { describeCounts } from './popup-text';
import { COOKIE_SITES } from './cookie-windows';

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
  $<HTMLInputElement>('sins-on').checked = s.clearMySinsEnabled;
  $('tool-sins').classList.toggle('on', s.clearMySinsEnabled);
  $<HTMLInputElement>('cookies-on').checked = s.hideCookieWindows;
  $('tool-cookies').classList.toggle('on', s.hideCookieWindows);
  for (const c of COOKIE_SITES) $<HTMLInputElement>(`site-${c.id}`).checked = s.cookieSites[c.id] !== false;
  $<HTMLInputElement>('switch').checked = s.switchEnabled;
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

// The tools' on/off switches save at once.
$('sins-on').addEventListener('change', async () => { await saveSettings({ clearMySinsEnabled: $<HTMLInputElement>('sins-on').checked }); await render(); });
$('cookies-on').addEventListener('change', async () => { await saveSettings({ hideCookieWindows: $<HTMLInputElement>('cookies-on').checked }); await render(); });

// One checkbox per site, by country; each saves at once.
function buildCookieSites(): void {
  const box = $('cookie-sites');
  for (const country of [...new Set(COOKIE_SITES.map((c) => c.country))]) {
    const head = document.createElement('p');
    head.className = 'hint country';
    head.textContent = country;
    const grid = document.createElement('div');
    grid.className = 'sites';
    for (const c of COOKIE_SITES.filter((x) => x.country === country)) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `site-${c.id}`;
      input.addEventListener('change', async () => {
        const { cookieSites } = await loadSettings();
        await saveSettings({ cookieSites: { ...cookieSites, [c.id]: input.checked } });
      });
      label.append(input, ` ${c.name}`);
      label.title = c.id;
      grid.append(label);
    }
    box.append(head, grid);
  }
}
buildCookieSites();

$('update').addEventListener('click', async () => {
  const s = await loadSettings();
  $('lists').textContent = 'Updating…';
  try { await downloadLists(enabledCategories(s), s.listBaseUrl, indexedDbListStore()); } catch (e) { $('lists').textContent = `Update failed: ${(e as Error).message}`; return; }
  await render();
});

void render();
