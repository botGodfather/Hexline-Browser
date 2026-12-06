// The ad blocker tool: a front for the uBlock Origin built into Hexline (it does the blocking). The MultiTool shows
// the lists that matter in plain words; uBlock's own dashboard stays one click away for anything else.

export interface BlockList { id: string; name: string; hint: string; group: string; keys: string[] }

/** The lists the MultiTool offers, by group. Each may stand for several uBlock lists. */
export const BLOCK_LISTS: BlockList[] = [
  { id: 'ads', group: 'Ads', name: 'Ads', hint: 'uBlock filters and EasyList', keys: ['ublock-filters', 'easylist'] },
  { id: 'trackers', group: 'Privacy', name: 'Trackers', hint: 'EasyPrivacy and uBlock privacy filters', keys: ['easyprivacy', 'ublock-privacy'] },
  { id: 'url-tracking', group: 'Privacy', name: 'Tracking parameters in links', hint: 'Removes tracking bits such as ?fbclid from addresses', keys: ['adguard-spyware-url'] },
  { id: 'malware', group: 'Security', name: 'Malware and scam sites', hint: 'uBlock badware list and the malicious URL list', keys: ['ublock-badware', 'urlhaus-1'] },
  { id: 'phishing', group: 'Security', name: 'Phishing sites', hint: 'Phishing URL blocklist', keys: ['curben-phishing'] },
  { id: 'cookies', group: 'Annoyances', name: 'Cookie notices', hint: 'Hides cookie banners without accepting them', keys: ['fanboy-cookiemonster', 'ublock-cookies-easylist'] },
  { id: 'social', group: 'Annoyances', name: 'Social media buttons', hint: 'Share and like buttons on other sites', keys: ['fanboy-social'] },
  { id: 'newsletters', group: 'Annoyances', name: 'Newsletter pop-ups', hint: '“Sign up for our newsletter” windows', keys: ['easylist-newsletters'] },
  { id: 'chat', group: 'Annoyances', name: 'Chat bubbles', hint: 'Support chat widgets', keys: ['easylist-chat'] },
  { id: 'nordic', group: 'Regional', name: 'Norwegian, Danish and Icelandic sites', hint: 'Dandelion Sprout’s Nordic filters', keys: ['NOR-0'] },
  { id: 'swedish', group: 'Regional', name: 'Swedish sites', hint: 'Frellwit’s Swedish filter', keys: ['SWE-1'] },
];

export const MANAGED_KEYS = BLOCK_LISTS.flatMap((l) => l.keys);

/** A list counts as on when all of its uBlock lists are. */
export const listOn = (l: BlockList, selected: string[]) => l.keys.every((k) => selected.includes(k));

/** One site per line: a bare hostname (www. kept off), or anything else uBlock accepts as a trusted-site line. */
export function parseAllowed(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().toLowerCase();
    if (!line) continue;
    if (/^[a-z]+:\/\//.test(line)) { try { line = new URL(line).hostname; } catch { continue; } }
    out.add(line.replace(/^www\./, ''));
  }
  return [...out];
}

/** Turns blocking on or off: remembered by Hexline, applied in uBlock (paused while off). */
export async function setAdBlockerOn(on: boolean): Promise<void> {
  await browser.adBlocker.setEnabled(on);
  await browser.adBlocker.setPaused(!on);
}

/** At start: makes uBlock match the switch, waiting for it to come up. */
export async function syncAdBlocker(tries = 20): Promise<void> {
  try { await browser.adBlocker.setPaused(!(await browser.adBlocker.isEnabled())); }
  catch { if (tries > 0) setTimeout(() => void syncAdBlocker(tries - 1), 1000); }
}
