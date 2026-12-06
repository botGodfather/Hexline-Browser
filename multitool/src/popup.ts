// MultiTool popup: every tool with its on/off switch; the ad blocker also for the current page (count, allow ads
// on this site, hide an element), plus links to the History page (Clear my sins) and the settings.
import { loadSettings, saveSettings } from './settings';
import { setAdBlockerOn } from './adblock';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// The ad blocker on the current page: how much was blocked, and allowing ads on this site.
async function renderAdblock(): Promise<void> {
  const on = await browser.adBlocker.isEnabled();
  $<HTMLInputElement>('adblock-on').checked = on;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  let page = { page: false, allowed: false, blocked: 0 };
  if (on && tab?.id !== undefined && tab.url) {
    try { page = await browser.adBlocker.tabState(tab.id, tab.url); } catch { /* still starting */ }
  }
  const host = page.page && tab?.url ? new URL(tab.url).hostname.replace(/^www\./, '') : '';
  $('adblock-page').textContent = !on ? 'Off: nothing is blocked.'
    : !page.page ? 'Blocks ads and trackers on every page.'
    : page.allowed ? `Ads are allowed on ${host}.`
    : `${page.blocked} blocked on this page.`;
  $('adblock-actions').hidden = !on || !page.page;
  $('allow-site').textContent = page.allowed ? `Block ads on ${host} again` : `Allow ads on ${host}`;
  $('allow-site').dataset.allowed = String(page.allowed);
  $('pick').hidden = page.allowed;
}

async function render(): Promise<void> {
  void renderAdblock();
  const s = await loadSettings();
  $<HTMLInputElement>('sins-on').checked = s.clearMySinsEnabled;
  $<HTMLInputElement>('cookies-on').checked = s.hideCookieWindows;
  $('history').hidden = !s.clearMySinsEnabled;
}

$('sins-on').addEventListener('change', async () => { await saveSettings({ clearMySinsEnabled: $<HTMLInputElement>('sins-on').checked }); await render(); });
$('cookies-on').addEventListener('change', () => void saveSettings({ hideCookieWindows: $<HTMLInputElement>('cookies-on').checked }));
$('adblock-on').addEventListener('change', async () => {
  await setAdBlockerOn($<HTMLInputElement>('adblock-on').checked);
  await renderAdblock();
});
$('allow-site').addEventListener('click', async (e) => {
  e.preventDefault();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url) return;
  await browser.adBlocker.allowOnSite(tab.id, tab.url, $('allow-site').dataset.allowed !== 'true');
  await browser.tabs.reload(tab.id);
  window.close();
});
$('pick').addEventListener('click', async (e) => {
  e.preventDefault();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) await browser.adBlocker.pickElement(tab.id);
  window.close();
});
$('history').addEventListener('click', async (e) => {
  e.preventDefault();
  await browser.clearMySins.openHistory();
  window.close();
});
$('settings').addEventListener('click', (e) => { e.preventDefault(); void browser.runtime.openOptionsPage(); window.close(); });

void render();
