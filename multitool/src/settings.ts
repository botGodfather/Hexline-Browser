// MultiTool settings (Clear my sins and cookie windows), kept in storage.local under "settings".
import { CATEGORIES, type Category } from './matcher';

export interface Settings {
  /** Clear my sins on or off as a whole (History button, automatic runs, list downloads). */
  clearMySinsEnabled: boolean;
  switchEnabled: boolean;
  days: number;
  categories: Record<Category, boolean>;
  listBaseUrl: string;
  /** Cookie windows on or off as a whole (cookie-windows.ts). */
  hideCookieWindows: boolean;
  /** Sites switched off one by one (site id → false); a site not listed is on. */
  cookieSites: Record<string, boolean>;
  /** Faceit tool on or off as a whole (content script on faceit.com). */
  faceitEnabled: boolean;
  /** Stats under the player cards in the match room. */
  faceitRoomStats: boolean;
  /** The map vote helper (win rates per map, suggested pick or ban). */
  faceitVetoHelper: boolean;
  /** Profile card and Elo chips on match history. */
  faceitProfile: boolean;
  /** How many recent matches the form summary looks at (5 to 30). */
  faceitFormMatches: number;
  /** Automations: each clicks Faceit's own buttons on the page; all off until switched on. */
  faceitAutoAccept: boolean;
  faceitAutoReady: boolean;
  /** Copies the "connect ..." command the match room shows once the server is ready. */
  faceitCopyConnect: boolean;
  /** Opens the page's steam://connect link (starts CS2 and joins). */
  faceitAutoConnect: boolean;
  faceitPositions: boolean;
  /** What to post in team chat once the map is set; a line "Mirage: ..." applies to that map only. */
  faceitPositionsText: string;
}

export const DEFAULT_SETTINGS: Settings = {
  clearMySinsEnabled: true,
  switchEnabled: false,
  days: 14,
  categories: { adult: true, gambling: true, warez: true, dating: true },
  listBaseUrl: 'https://dsi.ut-capitole.fr/blacklists/download/',
  hideCookieWindows: true,
  cookieSites: {},
  faceitEnabled: true,
  faceitRoomStats: true,
  faceitVetoHelper: true,
  faceitProfile: true,
  faceitFormMatches: 20,
  faceitAutoAccept: false,
  faceitAutoReady: false,
  faceitCopyConnect: false,
  faceitAutoConnect: false,
  faceitPositions: false,
  faceitPositionsText: '',
};

export async function loadSettings(): Promise<Settings> {
  // `keep` (a keep list for Clear my sins, since removed) may still be stored: it is dropped, and gone after the next save.
  const { settings } = (await browser.storage.local.get('settings')) as { settings?: Partial<Settings> & { keep?: unknown } };
  const { keep: _keep, ...stored } = settings ?? {};
  const s = { ...DEFAULT_SETTINGS, ...stored, categories: { ...DEFAULT_SETTINGS.categories, ...stored.categories },
    cookieSites: { ...stored.cookieSites } };
  s.days = Math.max(1, Math.floor(Number(s.days) || DEFAULT_SETTINGS.days));
  s.faceitFormMatches = Math.min(30, Math.max(5, Math.floor(Number(s.faceitFormMatches) || DEFAULT_SETTINGS.faceitFormMatches)));
  return s;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  await browser.storage.local.set({ settings: { ...current, ...patch } });
}

export const enabledCategories = (s: Settings): Category[] => CATEGORIES.filter((c) => s.categories[c]);
