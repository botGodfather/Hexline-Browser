// Decides which sites and pages Clear my sins removes. A host is flagged when it or a parent domain is in the
// category lists; a page on a normal host is flagged when its URL matches a list URL, an expression, or is a search
// for a flagged domain. The keep list (a domain and its subdomains) always wins.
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
  private readonly prefixes: string[];

  constructor(private readonly hits: ListHits, keep: string[]) {
    this.keep = new Set(keep.map((d) => d.toLowerCase().replace(/\.$/, '')));
    this.prefixes = hits.urlPrefixes.map((p) => stripWww(p.toLowerCase()));
  }

  private isKept(host: string): boolean {
    return hostSuffixes(host).some((h) => this.keep.has(h));
  }

  isFlaggedHost(host: string): boolean {
    return !this.isKept(host) && hostSuffixes(host).some((h) => this.hits.domains.has(h));
  }

  classifyUrl(url: string): 'site' | 'page' | null {
    let u: URL;
    try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (this.isKept(host)) return null;
    if (this.isFlaggedHost(host)) return 'site';
    const noScheme = stripWww(host) + u.pathname + u.search;
    if (this.prefixes.some((p) => noScheme.startsWith(p))) return 'page';
    if (this.hits.expressions.some((re) => re.test(url))) return 'page';
    if (searchQueryDomains(url).some((d) => this.isFlaggedHost(d))) return 'page';
    return null;
  }
}
