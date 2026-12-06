// Hides the cookie window on sites that make you pay to refuse personalised ads (VG: "Godta alle" or a paid
// "Avvis"). Only hides it and gives scrolling back; it never clicks anything, so no consent is given.
import { loadSettings } from './settings';

export const PAY_TO_REFUSE_SITES = ['*://*.vg.no/*'];

let registered: browser.contentScripts.RegisteredContentScript | undefined;

export async function syncCookieWindowHiding(): Promise<void> {
  const { hideCookieWindows } = await loadSettings();
  if (hideCookieWindows && !registered) {
    registered = await browser.contentScripts.register({
      matches: PAY_TO_REFUSE_SITES, css: [{ file: 'cookie-hide.css' }], runAt: 'document_start',
    });
  } else if (!hideCookieWindows && registered) {
    await registered.unregister();
    registered = undefined;
  }
}
