// MultiTool settings (Clear my sins and cookie windows), kept in storage.local under "settings".
import { CATEGORIES, type Category } from './matcher';

export interface Settings {
  /** Clear my sins on or off as a whole (History button, automatic runs, list downloads). */
  clearMySinsEnabled: boolean;
  switchEnabled: boolean;
  days: number;
  categories: Record<Category, boolean>;
  keep: string[];
  listBaseUrl: string;
  /** Cookie windows on or off as a whole (cookie-windows.ts). */
  hideCookieWindows: boolean;
  /** Sites switched off one by one (site id → false); a site not listed is on. */
  cookieSites: Record<string, boolean>;
  /** Faceit tool on or off as a whole (content script on faceit.com). */
  faceitEnabled: boolean;
  /** How many recent matches the form summary looks at (5 to 30). */
  faceitFormMatches: number;
  faceitAutoAccept: boolean;
  faceitAutoReady: boolean;
  faceitAutoConnect: boolean;
  faceitPositions: boolean;
  faceitPositionsText: string;
}

export const DEFAULT_SETTINGS: Settings = {
  clearMySinsEnabled: true,
  switchEnabled: false,
  days: 14,
  categories: { adult: true, gambling: true, warez: true, dating: true },
  keep: [],
  listBaseUrl: 'https://dsi.ut-capitole.fr/blacklists/download/',
  hideCookieWindows: true,
  cookieSites: {},
  faceitEnabled: true,
  faceitFormMatches: 10,
  faceitAutoAccept: false,
  faceitAutoReady: false,
  faceitAutoConnect: false,
  faceitPositions: false,
  faceitPositionsText: '',
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = (await browser.storage.local.get('settings')) as { settings?: Partial<Settings> };
  const s = { ...DEFAULT_SETTINGS, ...settings, categories: { ...DEFAULT_SETTINGS.categories, ...settings?.categories },
    cookieSites: { ...settings?.cookieSites } };
  s.days = Math.max(1, Math.floor(Number(s.days) || DEFAULT_SETTINGS.days));
  s.faceitFormMatches = Math.min(30, Math.max(5, Math.floor(Number(s.faceitFormMatches) || DEFAULT_SETTINGS.faceitFormMatches)));
  return s;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  await browser.storage.local.set({ settings: { ...current, ...patch } });
}

export const enabledCategories = (s: Settings): Category[] => CATEGORIES.filter((c) => s.categories[c]);
