// Clear my sins popup: one button, a confirmation, then the counts.
import { describeCategories, describeCounts } from './popup-text';
import { enabledCategories, loadSettings } from './settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

$('clear').addEventListener('click', async () => {
  const cats = enabledCategories(await loadSettings());
  $('confirm-text').textContent = `Removes every trace of ${describeCategories(cats)} sites. This can't be undone.`;
  $('confirm').hidden = false; $('result').textContent = '';
});
$('cancel').addEventListener('click', () => { $('confirm').hidden = true; });
$('confirm-clear').addEventListener('click', async () => {
  $('confirm').hidden = true;
  $<HTMLButtonElement>('clear').disabled = true;
  $('result').textContent = 'Clearing…';
  try { $('result').textContent = describeCounts(await browser.runtime.sendMessage({ type: 'clear-my-sins' })); }
  catch (e) { $('result').textContent = `Couldn't clear: ${(e as Error).message}`; }
  finally { $<HTMLButtonElement>('clear').disabled = false; }
});
$('settings').addEventListener('click', (e) => { e.preventDefault(); void browser.runtime.openOptionsPage(); });
