// MultiTool settings (Clear my sins and cookie windows), kept in storage.local under "settings".
import { CATEGORIES, type Category } from './matcher';

export interface Settings {
  switchEnabled: boolean;
  days: number;
  categories: Record<Category, boolean>;
  keep: string[];
  listBaseUrl: string;
  /** Hide VG's pay-to-refuse cookie window (cookie-windows.ts). */
  hideCookieWindows: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  switchEnabled: false,
  days: 14,
  categories: { adult: true, gambling: true, warez: true, dating: true },
  keep: [],
  listBaseUrl: 'https://dsi.ut-capitole.fr/blacklists/download/',
  hideCookieWindows: true,
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = (await browser.storage.local.get('settings')) as { settings?: Partial<Settings> };
  const s = { ...DEFAULT_SETTINGS, ...settings, categories: { ...DEFAULT_SETTINGS.categories, ...settings?.categories } };
  s.days = Math.max(1, Math.floor(Number(s.days) || DEFAULT_SETTINGS.days));
  return s;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  await browser.storage.local.set({ settings: { ...current, ...patch } });
}

export const enabledCategories = (s: Settings): Category[] => CATEGORIES.filter((c) => s.categories[c]);
