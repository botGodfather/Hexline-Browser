// Domains a search results page asks about, e.g. a Google search for "sinful.example" or just "sinful".
const SEARCH_HOSTS: Array<[RegExp, string[]]> = [
  [/(^|\.)google\.[a-z.]+$/, ['q']],
  [/(^|\.)bing\.com$/, ['q']],
  [/(^|\.)duckduckgo\.com$/, ['q']],
  [/^search\.brave\.com$/, ['q']],
  [/(^|\.)startpage\.com$/, ['query', 'q']],
  [/^search\.yahoo\.com$/, ['p']],
  [/(^|\.)ecosia\.org$/, ['q']],
];

/** Candidate domains named in a search URL's query: tokens with a dot as they are; a one-word search of 4+ letters as <word>.com. */
export function searchQueryDomains(url: string): string[] {
  let u: URL;
  try { u = new URL(url); } catch { return []; }
  const host = u.hostname.toLowerCase();
  const entry = SEARCH_HOSTS.find(([re]) => re.test(host));
  if (!entry) return [];
  const query = entry[1].map((k) => u.searchParams.get(k)).find((v) => v) ?? '';
  const out = new Set<string>();
  const tokens = query.toLowerCase().split(/\s+/).map((raw) => raw.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter(Boolean);
  for (const token of tokens) {
    if (token.includes('.')) { if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(token)) out.add(token); }
    // A plain word only when it is the whole search ("sinful"), so ordinary searches ("match results") stay.
    else if (tokens.length === 1 && /^[a-z0-9-]{4,}$/.test(token)) out.add(`${token}.com`);
  }
  return [...out];
}
