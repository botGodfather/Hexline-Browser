// Plain words for the popup and the settings page: Clear my sins runs, dates, sizes, the Faceit line.
import type { RunCounts } from './clean';
import type { Category } from './matcher';
import { levelFor } from './faceit/levels';
import { startOfDay } from './faceit/profile-data';
import type { FaceitSelf } from './faceit/self';

export function describeCounts(c: RunCounts): string {
  const parts: Array<[number, string, string]> = [
    [c.history, 'history entry', 'history entries'], [c.bookmarks, 'bookmark', 'bookmarks'], [c.logins, 'saved login', 'saved logins'],
    [c.downloads, 'download', 'downloads'], [c.openTabs + c.closedTabs, 'tab', 'tabs'], [c.sites, 'site’s data', 'sites’ data'],
  ];
  const text = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return text.length ? `Removed ${text.join(', ')}.` : 'Nothing to clear.';
}


const CATEGORY_NAMES: Record<Category, string> = { adult: 'adult', gambling: 'gambling', warez: 'piracy', dating: 'dating' };

/** "adult, gambling and dating" — the turned-on categories in plain words. */
export function describeCategories(cats: Category[]): string {
  const names = cats.map((c) => CATEGORY_NAMES[c]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? 'no';
}

// ---------- Settings page and popup wording ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');

/** "6 Dec 2026, 21:04": day month year, 24-hour time, local. */
export function dateText(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** "29 Nov", or "29 Nov 2025" when not this year. */
export function dayText(ts: number, now: number): string {
  const d = new Date(ts);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

const MB = 1024 * 1024;
/** "850 KB", "1.2 MB", "38 MB" (anything above nothing is at least "1 KB"). */
export function sizeText(bytes: number): string {
  if (bytes < MB) return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0} KB`;
  const mb = bytes / MB;
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

/** "Checked weekly in the background · 4 lists · 38 MB". */
export function listsSummary(count: number, bytes: number): string {
  return `Checked weekly in the background · ${count} ${count === 1 ? 'list' : 'lists'} · ${sizeText(bytes)}`;
}

const CATEGORY_TITLES: Record<Category, string> = { adult: 'Adult', gambling: 'Gambling', warez: 'Piracy', dating: 'Dating' };
export const categoryName = (c: Category): string => CATEGORY_TITLES[c];

/** The last run's counts as chips, in the design's order, leaving out zeros. */
export function runChips(c: RunCounts): Array<{ n: number; label: string }> {
  const parts: Array<[number, string, string]> = [
    [c.history, 'history entry', 'history entries'], [c.openTabs + c.closedTabs, 'tab', 'tabs'], [c.bookmarks, 'bookmark', 'bookmarks'],
    [c.logins, 'saved login', 'saved logins'], [c.downloads, 'download', 'downloads'], [c.sites, 'site’s data', 'sites’ data'],
  ];
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => ({ n, label: n === 1 ? one : many }));
}

/** The tag next to the last run's date. */
export const triggerText = (trigger: 'manual' | 'switch' | undefined): string => (trigger === 'switch' ? 'AUTOMATIC' : 'MANUAL');

/** Why updating the category lists failed, and what is used meanwhile. */
export function listsFailText(kind: 'network' | 'http' | 'invalid' | 'store' | 'other', host: string, copyAt: number | undefined,
  now: number): string {
  const why = kind === 'network' ? `Couldn’t reach ${host}.`
    : kind === 'http' ? `${host} answered with an error.`
    : kind === 'invalid' ? 'The download wasn’t a list. Does this network want you to sign in first?'
    : kind === 'store' ? 'Couldn’t keep the lists on this PC. Is the disk full?'
    : 'Something went wrong while updating.';
  return `${why} ${copyAt ? `The copy from ${dayText(copyAt, now)} is still used.` : 'Nothing is downloaded yet.'}`;
}

/** The popup's Faceit line: "Level 11 · 2380 Elo · −2 today". The today part only when known and saved today. */
export function faceitLine(self: FaceitSelf | null | undefined, now: number): string {
  const level = self ? levelFor(self.elo) : null;
  if (!self || self.elo === null || level === null) return 'Open faceit.com once to show your level.';
  const base = `Level ${level} · ${Math.round(self.elo)} Elo`;
  const d = self.todayDelta;
  if (d === null || startOfDay(self.at) !== startOfDay(now)) return base;
  return `${base} · ${d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0'} today`;
}
