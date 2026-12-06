// UT1 category lists (https://dsi.ut-capitole.fr/blacklists/, CC BY-SA 4.0): downloaded as <category>.tar.gz, kept
// compressed, and at run time streamed against only the hosts and URLs actually in the profile — the lists (millions
// of lines) are never held in memory.
import { hostSuffixes, type Category, type ListHits } from './matcher';
import { searchQueryDomains } from './search-query';
import { tarEntries } from './tar';

export interface ListStore {
  get(c: Category): Promise<Blob | undefined>;
  put(c: Category, b: Blob): Promise<void>;
  updatedAt(): Promise<number | undefined>;
}

export async function downloadLists(categories: Category[], baseUrl: string, store: ListStore): Promise<void> {
  for (const c of categories) {
    const res = await fetch(`${baseUrl}${c}.tar.gz`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Downloading the ${c} list failed (HTTP ${res.status}).`);
    const blob = await res.blob();
    if (!(await isUt1List(blob, c))) throw new Error(`The ${c} download is not a UT1 list (a captive portal page?).`);
    await store.put(c, blob);
  }
}

const hostOf = (entry: string) => entry.split('/')[0].replace(/^www\./, '');
const WEEK = 7 * 86_400_000;

/** True when the lists were never downloaded or are more than a week old. */
export function listsStale(updatedAt: number | undefined, now: number): boolean {
  return updatedAt === undefined || now - updatedAt > WEEK;
}

/** A gzip'd tar that contains <category>/domains — anything else (an HTML login page, an error) is rejected. */
async function isUt1List(blob: Blob, c: Category): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) return false;
  try {
    for await (const entry of tarEntries(blob.stream().pipeThrough(new DecompressionStream('gzip')))) {
      if (entry.name === `${c}/domains`) return true;
    }
  } catch { return false; }
  return false;
}

export async function scanLists(categories: Category[], store: ListStore, hosts: Set<string>, urls: string[]): Promise<ListHits> {
  const candidates = new Set<string>();
  const addHost = (h: string) => { for (const s of hostSuffixes(h.replace(/^www\./, ''))) candidates.add(s); };
  for (const h of hosts) addHost(h);
  for (const u of urls) {
    try { addHost(new URL(u).hostname); } catch { /* not a URL */ }
    for (const d of searchQueryDomains(u)) addHost(d); // a search for a never-visited site
  }

  const hits: ListHits = { domains: new Set(), urlPrefixes: [], expressions: [] };
  for (const c of categories) {
    const blob = await store.get(c);
    if (!blob) continue;
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    for await (const entry of tarEntries(stream)) {
      const kind = entry.name.split('/').pop();
      if (kind === 'domains') {
        for await (const line of entry.lines) { const d = line.trim().toLowerCase().replace(/^www\./, ''); if (d && candidates.has(d)) hits.domains.add(d); }
      } else if (kind === 'urls') {
        for await (const line of entry.lines) { const u = line.trim().toLowerCase(); if (u && candidates.has(hostOf(u))) hits.urlPrefixes.push(u.replace(/^www\./, '')); }
      } else if (kind === 'expressions' && c === 'adult') {
        for await (const line of entry.lines) { const e = line.trim(); if (!e) continue; try { hits.expressions.push(new RegExp(e, 'i')); } catch { /* not a valid JS expression */ } }
      }
    }
  }
  return hits;
}

/** The lists in the extension's IndexedDB: one Blob per category, plus when they were last downloaded. */
export function indexedDbListStore(): ListStore {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('multitool-lists', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('lists'); req.result.createObjectStore('meta'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async <T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  return {
    get: (c) => run<Blob | undefined>('lists', 'readonly', (s) => s.get(c)),
    put: async (c, b) => { await run('lists', 'readwrite', (s) => s.put(b, c)); await run('meta', 'readwrite', (s) => s.put(Date.now(), 'updatedAt')); },
    updatedAt: () => run<number | undefined>('meta', 'readonly', (s) => s.get('updatedAt')),
  };
}
