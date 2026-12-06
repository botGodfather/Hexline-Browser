// MultiTool settings: every tool with its on/off switch and, below it, its own settings (ad blocker: lists and sites
// where ads are allowed; Clear my sins: the automatic switch, categories and keep list; cookie windows: the sites).
import { CATEGORIES } from './matcher';
import { downloadLists, indexedDbListStore } from './lists';
import { enabledCategories, loadSettings, saveSettings } from './settings';
import { describeCounts } from './popup-text';
import { COOKIE_SITES } from './cookie-windows';
import { BLOCK_LISTS, MANAGED_KEYS, listOn, parseAllowed, setAdBlockerOn } from './adblock';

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

// ---------- Ad blocker (uBlock Origin does the blocking; its on/off is Hexline's, not stored here) ----------

async function renderAdblock(): Promise<void> {
  const on = await browser.adBlocker.isEnabled();
  $<HTMLInputElement>('adblock-on').checked = on;
  $('tool-adblock').classList.toggle('on', on);
  $('adblock-error').textContent = '';
  if (!on) return;
  try {
    const state = await browser.adBlocker.state();
    for (const l of BLOCK_LISTS) $<HTMLInputElement>(`list-${l.id}`).checked = listOn(l, state.lists);
    $<HTMLTextAreaElement>('allowed').value = state.allowed.join('\n');
  } catch (e) {
    // Just turned on: the blocker is still starting.
    $('adblock-error').textContent = (e as Error).message;
    setTimeout(() => void renderAdblock(), 1500);
  }
}

function buildBlockLists(): void {
  const box = $('block-lists');
  for (const group of [...new Set(BLOCK_LISTS.map((l) => l.group))]) {
    const head = document.createElement('p');
    head.className = 'hint country';
    head.textContent = group;
    box.append(head);
    for (const l of BLOCK_LISTS.filter((x) => x.group === group)) {
      const label = document.createElement('label');
      label.className = 'list';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `list-${l.id}`;
      input.addEventListener('change', () => void applyLists());
      const text = document.createElement('span');
      const hint = document.createElement('small');
      hint.textContent = l.hint;
      text.append(l.name, hint);
      label.append(input, text);
      box.append(label);
    }
  }
}

async function applyLists(): Promise<void> {
  const keys = BLOCK_LISTS.filter((l) => $<HTMLInputElement>(`list-${l.id}`).checked).flatMap((l) => l.keys);
  $('lists-status').textContent = 'Updating lists…';
  try {
    await browser.adBlocker.setLists(keys, MANAGED_KEYS);
    $('lists-status').textContent = 'Lists updated.';
  } catch (e) { $('lists-status').textContent = `Couldn't update the lists: ${(e as Error).message}`; }
}

$('adblock-on').addEventListener('change', async () => {
  await setAdBlockerOn($<HTMLInputElement>('adblock-on').checked);
  await renderAdblock();
});
$('save-allowed').addEventListener('click', async () => {
  const lines = parseAllowed($<HTMLTextAreaElement>('allowed').value);
  try {
    await browser.adBlocker.setAllowed(lines);
    $<HTMLTextAreaElement>('allowed').value = lines.join('\n');
    $('allowed-status').textContent = 'Saved.';
  } catch (e) { $('allowed-status').textContent = `Not saved: ${(e as Error).message}`; }
});
$('dashboard').addEventListener('click', () => void browser.adBlocker.openDashboard());

buildBlockLists();
void renderAdblock();
void render();
