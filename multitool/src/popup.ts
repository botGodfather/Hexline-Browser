// MultiTool popup: every tool with its on/off switch, plus links to the History page (Clear my sins) and the settings.
import { loadSettings, saveSettings } from './settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function render(): Promise<void> {
  const s = await loadSettings();
  $<HTMLInputElement>('sins-on').checked = s.clearMySinsEnabled;
  $<HTMLInputElement>('cookies-on').checked = s.hideCookieWindows;
  $('history').hidden = !s.clearMySinsEnabled;
}

$('sins-on').addEventListener('change', async () => { await saveSettings({ clearMySinsEnabled: $<HTMLInputElement>('sins-on').checked }); await render(); });
$('cookies-on').addEventListener('change', () => void saveSettings({ hideCookieWindows: $<HTMLInputElement>('cookies-on').checked }));
$('history').addEventListener('click', async (e) => {
  e.preventDefault();
  await browser.clearMySins.openHistory();
  window.close();
});
$('settings').addEventListener('click', (e) => { e.preventDefault(); void browser.runtime.openOptionsPage(); window.close(); });

void render();
