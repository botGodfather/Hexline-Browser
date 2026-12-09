// MultiTool popup: the list of tools, each with its on/off switch and a short status. The ad blocker also acts on the
// current page (count, allow ads on this site, hide an element); Faceit shows your level and today's Elo, toggles
// auto-accept and opens your profile; Clear my sins runs from the History page.
import { loadSettings, saveSettings } from './settings';
import { setAdBlockerOn } from './adblock';
import { onSwitch, setSwitch } from './controls';
import { faceitLine } from './popup-text';
import { SELF_KEY, type FaceitSelf } from './faceit/self';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// The ad blocker on the current page: how much was blocked, and allowing ads on this site.
async function renderAdblock(): Promise<void> {
  const on = await browser.adBlocker.isEnabled();
  setSwitch($('adblock-on'), on);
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
  setSwitch($('sins-on'), s.clearMySinsEnabled);
  $('history-links').hidden = !s.clearMySinsEnabled;
  setSwitch($('cookies-on'), s.hideCookieWindows);
  // Faceit: your level and today's Elo (saved by the tool while you use faceit.com), auto-accept and your profile.
  setSwitch($('faceit-on'), s.faceitEnabled);
  const self = ((await browser.storage.local.get(SELF_KEY)) as Record<string, FaceitSelf | undefined>)[SELF_KEY];
  $('faceit-line').textContent = s.faceitEnabled ? faceitLine(self, Date.now()) : 'Off.';
  $('faceit-links').hidden = !s.faceitEnabled;
  $('faceit-accept').textContent = s.faceitAutoAccept ? 'Auto-accept on' : 'Auto-accept off';
  $('faceit-accept').setAttribute('aria-pressed', String(s.faceitAutoAccept));
  const profile = $<HTMLAnchorElement>('faceit-profile');
  profile.hidden = !self?.nickname;
  if (self?.nickname) profile.href = `https://www.faceit.com/en/players/${encodeURIComponent(self.nickname)}`;
}

onSwitch($('sins-on'), async (on) => { await saveSettings({ clearMySinsEnabled: on }); await render(); });
onSwitch($('cookies-on'), (on) => saveSettings({ hideCookieWindows: on }));
onSwitch($('faceit-on'), async (on) => { await saveSettings({ faceitEnabled: on }); await render(); });
onSwitch($('adblock-on'), async (on) => {
  await setAdBlockerOn(on);
  await renderAdblock();
});
$('faceit-accept').addEventListener('click', async () => {
  const s = await loadSettings();
  await saveSettings({ faceitAutoAccept: !s.faceitAutoAccept });
  await render();
});
$('faceit-profile').addEventListener('click', async (e) => {
  e.preventDefault();
  await browser.tabs.create({ url: $<HTMLAnchorElement>('faceit-profile').href });
  window.close();
});
$('allow-site').addEventListener('click', async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url) return;
  await browser.adBlocker.allowOnSite(tab.id, tab.url, $('allow-site').dataset.allowed !== 'true');
  await browser.tabs.reload(tab.id);
  window.close();
});
$('pick').addEventListener('click', async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) await browser.adBlocker.pickElement(tab.id);
  window.close();
});
$('history').addEventListener('click', async () => {
  await browser.clearMySins.openHistory();
  window.close();
});
$('settings').addEventListener('click', () => { void browser.runtime.openOptionsPage(); window.close(); });

void render();
