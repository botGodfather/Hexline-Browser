// Plain-language summary of a Clear my sins run (popup and settings page).
import type { RunCounts } from './clean';
import type { Category } from './matcher';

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
