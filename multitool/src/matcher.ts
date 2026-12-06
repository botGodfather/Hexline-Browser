// Decides which sites and pages Clear my sins removes. A host is flagged when it or a parent domain is in the
// category lists; a page on a normal host is flagged when its URL matches a list URL, an expression, or is a search
// for a flagged domain. Kept domains (and subdomains) are never flagged as sites; only their flagged pages go, from history.
import { searchQueryDomains } from './search-query';

export type Category = 'adult' | 'gambling' | 'warez' | 'dating';
export const CATEGORIES: Category[] = ['adult', 'gambling', 'warez', 'dating'];

export interface ListHits { domains: Set<string>; urlPrefixes: string[]; expressions: RegExp[] }

/** The host and each parent domain down to two labels: a.b.example.com → a.b.example.com, b.example.com, example.com. */
export function hostSuffixes(host: string): string[] {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join('.'));
  return out;
}

const stripWww = (s: string) => s.replace(/^www\./, '');

export class Matcher {
  private readonly keep: Set<string>;
  /** UT1 url entries by host (www. stripped): "reddit.com/r/x" → reddit.com → ["/r/x"]. */
  private readonly prefixes = new Map<string, string[]>();

  constructor(private readonly hits: ListHits, keep: string[]) {
    this.keep = new Set(keep.map((d) => d.toLowerCase().replace(/\.$/, '')));
    for (const entry of hits.urlPrefixes) {
      const e = stripWww(entry.toLowerCase());
      const slash = e.indexOf('/');
      const host = slash === -1 ? e : e.slice(0, slash);
      const path = slash === -1 ? '/' : e.slice(slash);
      this.prefixes.set(host, [...(this.prefixes.get(host) ?? []), path]);
    }
  }

  isKept(host: string): boolean {
    return hostSuffixes(host).some((h) => this.keep.has(h));
  }

  isFlaggedHost(host: string): boolean {
    return !this.isKept(host) && hostSuffixes(host).some((h) => this.hits.domains.has(h));
  }

  private matchesUrlList(host: string, pathAndQuery: string): boolean {
    const path = pathAndQuery.toLowerCase();
    return hostSuffixes(stripWww(host)).some((h) => (this.prefixes.get(h) ?? []).some((p) =>
      path.startsWith(p) && (p.endsWith('/') || path.length === p.length || '/?#&'.includes(path[p.length]))));
  }

  /** 'site': the host is flagged (all its traces go). 'page': only this URL is (history only) — also on kept domains. */
  classifyUrl(url: string): 'site' | 'page' | null {
    let u: URL;
    try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (this.isFlaggedHost(host)) return 'site';
    if (this.matchesUrlList(host, u.pathname + u.search)) return 'page';
    if (this.hits.expressions.some((re) => re.test(url))) return 'page';
    if (searchQueryDomains(url).some((d) => this.isFlaggedHost(d))) return 'page';
    return null;
  }
}
