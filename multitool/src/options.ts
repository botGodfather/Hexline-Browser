// MultiTool settings: every tool with its on/off switch and, below it while it's on, its own settings (ad blocker:
// lists and sites where ads are allowed; Clear my sins: the automatic switch, categories, lists and the last run;
// Faceit: features, form, automations; cookie windows: the sites). Every change saves at once.
import { CATEGORIES, type Category } from './matcher';
import { downloadLists, indexedDbListStore, ListDownloadError, storedLists, type ListProgress } from './lists';
import { enabledCategories, loadSettings, saveSettings, type Settings } from './settings';
import {
  categoryName, dateText, listsFailText, listsSummary, runChips, sizeText, triggerText,
} from './popup-text';
import type { RunCounts } from './clean';
import { COOKIE_SITES } from './cookie-windows';
import { BLOCK_LISTS, MANAGED_KEYS, listOn, parseAllowed, setAdBlockerOn } from './adblock';
import { onSwitch, setSwitch, stepper, switchOn } from './controls';
import { badgeSvg } from './faceit/badge';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  check: 'M5 12l5 5 9-10',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
};

// ---------- Saving: one change at a time, and the header says when it's saved ----------

let saving: Promise<void> = Promise.resolve();

function showSaved(ok: boolean): void {
  const el = $('save-state');
  el.className = `save-state ${ok ? 'saved' : 'failed'}`;
  el.replaceChildren();
  if (ok) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ic');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS.check);
    svg.append(path);
    el.append(svg, 'Saved');
  } else el.textContent = 'Not saved. Try again.';
}

/** Not saved: says so in the header and puts every control back to what is stored. */
function saveFailed(): void {
  showSaved(false);
  positionsSaved = null; // the positions text was not saved: the next blur or keystroke tries again
  void render().catch(() => { /* keep what is shown */ });
}

/** Saves a change to the stored settings (read fresh, so nothing else is lost), after any still being saved, and
 *  shows "Saved"; on failure the controls go back to what is stored. */
function saveWith(make: (s: Settings) => Partial<Settings>): Promise<void> {
  saving = saving.then(async () => saveSettings(make(await loadSettings()))).then(() => showSaved(true), saveFailed);
  return saving;
}

const save = (patch: Partial<Settings>): Promise<void> => saveWith(() => patch);

// ---------- Render from the stored settings ----------

/** A text field the user is typing in keeps what they typed. */
function setText(el: HTMLTextAreaElement, value: string): void {
  if (document.activeElement !== el) el.value = value;
}

let showDays: (v: number) => void = () => {};
let showForm: (v: number) => void = () => {};

async function render(): Promise<void> {
  const s = await loadSettings();
  // Clear my sins
  setSwitch($('sins-on'), s.clearMySinsEnabled);
  $('tool-sins').classList.toggle('on', s.clearMySinsEnabled);
  setSwitch($('switch'), s.switchEnabled);
  showDays(s.days);
  $('days-wrap').classList.toggle('dim', !s.switchEnabled);
  for (const c of CATEGORIES) setSwitch($(`cat-${c}`), s.categories[c]);
  // Faceit
  setSwitch($('faceit-on'), s.faceitEnabled);
  $('tool-faceit').classList.toggle('on', s.faceitEnabled);
  for (const [id, key] of FACEIT_SWITCHES) setSwitch($(id), s[key]);
  showForm(s.faceitFormMatches);
  $('positions-box').hidden = !s.faceitPositions;
  setText($('positions-text'), s.faceitPositionsText);
  // Cookie windows
  setSwitch($('cookies-on'), s.hideCookieWindows);
  $('tool-cookies').classList.toggle('on', s.hideCookieWindows);
  for (const c of COOKIE_SITES) setSwitch($(`site-${c.id}`), s.cookieSites[c.id] !== false);
  await Promise.all([renderLists(s), renderLastRun()]);
}

// ---------- Clear my sins ----------

onSwitch($('sins-on'), (on) => { $('tool-sins').classList.toggle('on', on); return save({ clearMySinsEnabled: on }); });
onSwitch($('switch'), (on) => { $('days-wrap').classList.toggle('dim', !on); return save({ switchEnabled: on }); });
for (const c of CATEGORIES) {
  onSwitch($(`cat-${c}`), (on) => saveWith((s) => ({ categories: { ...s.categories, [c]: on } })));
}
showDays = stepper($('days-dec'), $('days'), $('days-inc'), { min: 1, max: 999, step: 1, onChange: (days) => save({ days }) });

/** The category lists row: not downloaded, set up, updating (with progress) or failed. */
type ListsState = { kind: 'idle' } | { kind: 'updating'; p: ListProgress } | { kind: 'failed'; why: ListDownloadError['kind'] | 'other' };
let lists: ListsState = { kind: 'idle' };

async function renderLists(s?: Settings): Promise<void> {
  const settings = s ?? await loadSettings();
  const store = indexedDbListStore();
  const stored = await storedLists(store);
  const title = $('lists-title');
  const desc = $('lists-desc');
  const button = $<HTMLButtonElement>('update');
  const noCategory = enabledCategories(settings).length === 0;
  button.disabled = noCategory && lists.kind !== 'updating';
  title.classList.toggle('bad', lists.kind === 'failed');
  $('lists-progress').hidden = lists.kind !== 'updating';
  button.hidden = lists.kind === 'updating';
  const action = (label: string, icon: keyof typeof ICONS) => {
    $('update-label').textContent = label;
    $('update-icon').setAttribute('d', ICONS[icon]);
  };
  if (lists.kind === 'updating') {
    const { p } = lists;
    title.textContent = 'Updating';
    desc.textContent = `${categoryName(p.category)} list · ${sizeText(p.bytes)}`;
    $('lists-progress-text').textContent = `Updating ${p.index} of ${p.total}…`;
  } else if (lists.kind === 'failed') {
    title.textContent = 'Update failed';
    // "The copy from …" names the oldest list still kept (one that failed keeps its old date).
    desc.textContent = listsFailText(lists.why, hostOf(settings.listBaseUrl), stored.oldest, Date.now());
    action('Try again', 'refresh');
  } else if (stored.count === 0 || stored.oldest === undefined) {
    title.textContent = 'Not downloaded yet';
    desc.textContent = noCategory ? 'Turn on a category first.' : 'They download the first time you use Clear my sins, then weekly.';
    action('Download lists', 'download');
  } else {
    // The oldest list's date: when every list was last brought up to date.
    title.textContent = `Updated ${dateText(stored.oldest)}`;
    desc.textContent = noCategory ? 'Turn on a category first.' : listsSummary(stored.count, stored.bytes);
    action('Update now', 'refresh');
  }
}

const hostOf = (url: string): string => { try { return new URL(url).hostname; } catch { return url; } };

$('update').addEventListener('click', async () => {
  if (lists.kind === 'updating') return;
  const s = await loadSettings();
  const cats: Category[] = enabledCategories(s);
  if (cats.length === 0) return;
  lists = { kind: 'updating', p: { category: cats[0], index: 1, total: cats.length, bytes: 0 } };
  await renderLists(s);
  let shown = 0;
  try {
    await downloadLists(cats, s.listBaseUrl, indexedDbListStore(), (p) => {
      lists = { kind: 'updating', p };
      // Bytes arrive in many small parts: redraw at most every 100 ms (and at each new list).
      const now = Date.now();
      if (p.bytes === 0 || now - shown > 100) { shown = now; void renderLists(s); }
    });
    lists = { kind: 'idle' };
  } catch (e) {
    lists = { kind: 'failed', why: e instanceof ListDownloadError ? e.kind : 'other' };
  }
  await renderLists(s);
});

async function renderLastRun(): Promise<void> {
  const { lastRun } = (await browser.storage.local.get('lastRun')) as
    { lastRun?: { at: number; trigger?: 'manual' | 'switch'; counts: RunCounts } };
  $('last-run-none').hidden = !!lastRun;
  $('last-run-done').hidden = !lastRun;
  if (!lastRun) return;
  $('last-run-date').textContent = dateText(lastRun.at);
  $('last-run-tag').textContent = triggerText(lastRun.trigger);
  const chips = runChips(lastRun.counts).map(({ n, label }) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    const count = document.createElement('b');
    count.textContent = String(n);
    chip.append(count, label);
    return chip;
  });
  $('last-run-chips').replaceChildren(...chips);
  $('last-run-chips').hidden = chips.length === 0;
  $('last-run-nothing').hidden = chips.length > 0;
}

// ---------- Faceit ----------

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
const FACEIT_SWITCHES: Array<[string, BoolKey]> = [
  ['faceit-room', 'faceitRoomStats'], ['faceit-veto', 'faceitVetoHelper'], ['faceit-profile', 'faceitProfile'],
  ['faceit-accept', 'faceitAutoAccept'], ['faceit-ready', 'faceitAutoReady'], ['faceit-copy', 'faceitCopyConnect'],
  ['faceit-connect', 'faceitAutoConnect'], ['faceit-positions', 'faceitPositions'],
];

onSwitch($('faceit-on'), (on) => { $('tool-faceit').classList.toggle('on', on); return save({ faceitEnabled: on }); });
for (const [id, key] of FACEIT_SWITCHES) {
  onSwitch($(id), (on) => {
    if (key === 'faceitPositions') $('positions-box').hidden = !on;
    return save({ [key]: on });
  });
}
showForm = stepper($('form-dec'), $('form-matches'), $('form-inc'), {
  min: 5, max: 30, step: 5, onChange: (faceitFormMatches) => save({ faceitFormMatches }),
});
// The positions text saves while you type (half a second after the last key) and when you leave the field.
let positionsTimer: ReturnType<typeof setTimeout> | undefined;
let positionsSaved: string | null = null;
function savePositions(): void {
  clearTimeout(positionsTimer);
  const text = $<HTMLTextAreaElement>('positions-text').value;
  if (text === positionsSaved) return;
  positionsSaved = text;
  void save({ faceitPositionsText: text });
}
$('positions-text').addEventListener('input', () => { clearTimeout(positionsTimer); positionsTimer = setTimeout(savePositions, 500); });
$('positions-text').addEventListener('change', savePositions);

function buildBadges(): void {
  const box = $('faceit-badges');
  for (const level of [4, 11, 20]) {
    const doc = new DOMParser().parseFromString(badgeSvg(level, 18), 'image/svg+xml');
    box.append(document.importNode(doc.documentElement, true));
  }
}

// ---------- Cookie windows: one switch per site, by country ----------

function row(title: string, desc: string, control: HTMLElement): HTMLElement {
  const r = document.createElement('div');
  r.className = 'row';
  const text = document.createElement('div');
  text.className = 'text';
  const t = document.createElement('span');
  t.className = 'title';
  t.textContent = title;
  const d = document.createElement('span');
  d.className = 'desc';
  d.textContent = desc;
  text.append(t, d);
  r.append(text, control);
  return r;
}

function switchButton(id: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sw';
  b.id = id;
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', 'false');
  b.setAttribute('aria-label', label);
  return b;
}

function group(label: string, rows: HTMLElement[]): HTMLElement {
  const g = document.createElement('div');
  g.className = 'group';
  const head = document.createElement('span');
  head.className = 'eyebrow';
  head.textContent = label;
  const box = document.createElement('div');
  box.className = 'rows';
  box.append(...rows);
  g.append(head, box);
  return g;
}

onSwitch($('cookies-on'), (on) => { $('tool-cookies').classList.toggle('on', on); return save({ hideCookieWindows: on }); });

function buildCookieSites(): void {
  const box = $('cookie-sites');
  for (const country of [...new Set(COOKIE_SITES.map((c) => c.country))]) {
    box.append(group(country, COOKIE_SITES.filter((x) => x.country === country).map((c) => {
      const sw = switchButton(`site-${c.id}`, c.name);
      onSwitch(sw, (on) => saveWith((s) => ({ cookieSites: { ...s.cookieSites, [c.id]: on } })));
      return row(c.name, c.id, sw);
    })));
  }
}

// ---------- Ad blocker (uBlock Origin does the blocking; its on/off is Hexline's, not stored here) ----------

async function renderAdblock(): Promise<void> {
  const on = await browser.adBlocker.isEnabled();
  setSwitch($('adblock-on'), on);
  $('tool-adblock').classList.toggle('on', on);
  $('adblock-error').textContent = '';
  if (!on) return;
  try {
    const state = await browser.adBlocker.state();
    for (const l of BLOCK_LISTS) setSwitch($(`list-${l.id}`), listOn(l, state.lists));
    setText($('allowed'), state.allowed.join('\n'));
  } catch (e) {
    // Just turned on: the blocker is still starting.
    $('adblock-error').textContent = (e as Error).message;
    setTimeout(() => void renderAdblock(), 1500);
  }
}

function buildBlockLists(): void {
  const box = $('block-lists');
  for (const name of [...new Set(BLOCK_LISTS.map((l) => l.group))]) {
    box.append(group(name, BLOCK_LISTS.filter((x) => x.group === name).map((l) => {
      const sw = switchButton(`list-${l.id}`, l.name);
      onSwitch(sw, () => applyLists());
      return row(l.name, l.hint, sw);
    })));
  }
}

async function applyLists(): Promise<void> {
  const keys = BLOCK_LISTS.filter((l) => switchOn($(`list-${l.id}`))).flatMap((l) => l.keys);
  $('lists-status').textContent = 'Updating lists…';
  try {
    await browser.adBlocker.setLists(keys, MANAGED_KEYS);
    $('lists-status').textContent = '';
    showSaved(true);
  } catch (e) {
    $('lists-status').textContent = `Couldn't update the lists: ${(e as Error).message}`;
    showSaved(false);
    await renderAdblock(); // the switches go back to the lists uBlock has
  }
}

onSwitch($('adblock-on'), async (on) => {
  $('tool-adblock').classList.toggle('on', on);
  try { await setAdBlockerOn(on); showSaved(true); } catch { showSaved(false); }
  await renderAdblock();
});
$('allowed').addEventListener('change', async () => {
  const lines = parseAllowed($<HTMLTextAreaElement>('allowed').value);
  try {
    await browser.adBlocker.setAllowed(lines);
    $<HTMLTextAreaElement>('allowed').value = lines.join('\n');
    $('allowed-status').textContent = '';
    showSaved(true);
  } catch (e) {
    $('allowed-status').textContent = `Not saved: ${(e as Error).message}`;
    showSaved(false);
  }
});
$('dashboard').addEventListener('click', () => void browser.adBlocker.openDashboard());

// ---------- Start ----------

buildBlockLists();
buildCookieSites();
buildBadges();
void renderAdblock();
void render();
// Changes made elsewhere (the popup, a run finishing) show here too.
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) void render();
  else if (changes.lastRun) void renderLastRun();
});
