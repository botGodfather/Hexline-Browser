// MultiTool popup: Clear my sins lives on the Library's History page; this opens it, or the settings.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

$('history').addEventListener('click', async () => {
  await browser.clearMySins.openHistory();
  window.close();
});
$('settings').addEventListener('click', (e) => { e.preventDefault(); void browser.runtime.openOptionsPage(); });
