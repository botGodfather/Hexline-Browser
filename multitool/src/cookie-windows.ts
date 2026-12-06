// Cookie windows: hides the cookie window on sites that make you pay to refuse personalised ads (Schibsted's
// "Godta alle" or a paid "Avvis": Schibsted annonsevalg). It only hides the window and gives scrolling back; it never
// clicks anything, so no consent is given. Each site can be switched off on its own in the MultiTool's settings.
import { loadSettings, type Settings } from './settings';

export interface CookieSite { id: string; name: string; country: 'Norway' | 'Sweden'; matches: string[] }

const site = (id: string, name: string, country: CookieSite['country']): CookieSite =>
  ({ id, name, country, matches: [`*://*.${id}/*`] });

/** Every site checked to show the pay-to-refuse window (December 2026). */
export const COOKIE_SITES: CookieSite[] = [
  site('vg.no', 'VG', 'Norway'),
  site('aftenposten.no', 'Aftenposten', 'Norway'),
  site('bt.no', 'Bergens Tidende', 'Norway'),
  site('aftenbladet.no', 'Stavanger Aftenblad', 'Norway'),
  site('e24.no', 'E24', 'Norway'),
  site('godt.no', 'Godt', 'Norway'),
  site('minmote.no', 'Minmote', 'Norway'),
  site('tek.no', 'Tek', 'Norway'),
  site('aftonbladet.se', 'Aftonbladet', 'Sweden'),
  site('svd.se', 'Svenska Dagbladet', 'Sweden'),
  site('omni.se', 'Omni', 'Sweden'),
];

/** The URL patterns to hide the window on: none when the tool is off, otherwise every site not switched off. */
export function cookieMatches(s: Pick<Settings, 'hideCookieWindows' | 'cookieSites'>): string[] {
  if (!s.hideCookieWindows) return [];
  return COOKIE_SITES.filter((c) => s.cookieSites[c.id] !== false).flatMap((c) => c.matches);
}

let registered: browser.contentScripts.RegisteredContentScript | undefined;
let current = '';
let queue = Promise.resolve();

/** Registers the hiding stylesheet for the sites that are on (again whenever the settings change). */
export function syncCookieWindowHiding(): Promise<void> {
  queue = queue.then(async () => {
    const matches = cookieMatches(await loadSettings());
    const key = matches.join(' ');
    if (key === current) return;
    await registered?.unregister();
    registered = undefined;
    current = key;
    if (matches.length) {
      registered = await browser.contentScripts.register({ matches, css: [{ file: 'cookie-hide.css' }], runAt: 'document_start' });
    }
  }).catch((e) => { current = ''; console.error('MultiTool cookie windows', e); });
  return queue;
}
