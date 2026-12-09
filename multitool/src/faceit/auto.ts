// Faceit automations, each off until switched on: accept a found match, ready up, copy the connect command, join the
// server, post positions in team chat. They only click Faceit's own buttons (or fill its own chat box and press its
// send button), the same as you would; nothing is sent to Faceit's API. Each acts at most once per match.
import { ATTR, NOTICE_ATTR, isOurNode, isOwnMutation, markOnce, type Route } from './dom';
import { normaliseMap, parseMatch, shouldPoll, type MatchInfo } from './matchroom-data';
import { showNotice } from './notices';
import { pageJson } from './shared';

// ---------- pure parts (tested on fake trees) ----------

/** The element shape findButton needs, so it can be tested without a DOM. */
export interface ButtonLike {
  readonly textContent: string | null;
  readonly disabled?: boolean;
  getAttribute(name: string): string | null;
  getClientRects?(): ArrayLike<unknown>;
  checkVisibility?(opts?: object): boolean;
  closest?(selector: string): unknown;
  matches?(selector: string): boolean;
}

export const BUTTON_SELECTOR = 'button, [role="button"]';

/** Lower case, single spaces, straight apostrophes: "I’m  Ready " → "i'm ready". */
const norm = (s: string): string => s.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

function ours(el: ButtonLike): boolean {
  if (el.getAttribute(ATTR) !== null || el.getAttribute(NOTICE_ATTR) !== null) return true;
  return typeof el.closest === 'function' && el.closest(`[${ATTR}], [${NOTICE_ATTR}]`) !== null;
}

/** Enabled and on screen. */
export function usable(el: ButtonLike): boolean {
  if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') return false;
  if (el.getAttribute('aria-hidden') === 'true' || el.getAttribute('hidden') !== null) return false;
  if (typeof el.matches === 'function' && el.matches(':disabled')) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  if (typeof el.getClientRects === 'function') return el.getClientRects().length > 0;
  return true;
}

/** The first visible, enabled button whose whole text (or aria-label) is one of the labels, ignoring case and spacing,
 *  and that `where` accepts. Never one of ours. Null when there is none. */
export function findButton<T extends ButtonLike>(
  root: { querySelectorAll(selector: string): ArrayLike<T> }, labels: string[], where: (el: T) => boolean = () => true,
): T | null {
  const wanted = new Set(labels.map(norm));
  const all = root.querySelectorAll(BUTTON_SELECTOR);
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const text = norm(el.textContent ?? '');
    const aria = norm(el.getAttribute('aria-label') ?? '');
    if (!wanted.has(text) && !wanted.has(aria)) continue;
    if (!ours(el) && usable(el) && where(el)) return el;
  }
  return null;
}

const DONE_TTL_MS = 12 * 3600_000;

export interface Once {
  /** Runs `action` the first time `key` is seen (it counts as done even if the action throws). True when it ran. */
  run(key: string, action: () => void): boolean;
  has(key: string): boolean;
  /** Adds keys done earlier (from storage); entries older than 12 hours are dropped. */
  seed(entries: Record<string, unknown>): void;
  /** What is done, for storage (key → when). */
  entries(): Record<string, number>;
}

export function createOnce(now: () => number, seed: Record<string, unknown> = {}): Once {
  const done = new Map<string, number>();
  const prune = (): void => { const t = now(); for (const [k, at] of done) if (t - at >= DONE_TTL_MS) done.delete(k); };
  const add = (entries: Record<string, unknown>): void => {
    const t = now();
    for (const [k, at] of Object.entries(entries ?? {})) if (typeof at === 'number' && t - at < DONE_TTL_MS) done.set(k, at);
  };
  add(seed);
  return {
    run(key, action) {
      prune();
      if (done.has(key)) return false;
      done.set(key, now());
      action();
      return true;
    },
    has: (key) => { prune(); return done.has(key); },
    seed: add,
    entries() { prune(); return Object.fromEntries(done); },
  };
}

/** What every automation has done in this tab (seeded from storage, so a reload doesn't repeat it). */
export const done = createOnce(Date.now);

/** Runs `action` once per key; callers key it as `<automation>:<match id>`. True when it ran. */
export function onceForMatch(key: string, action: () => void): boolean {
  return done.run(key, action);
}

const MATCH_RE = /\bmatch\b/i;
const AVOID_RE = /invit|party|friend|cookie|consent|privacy/i;

/** Is an Accept button in a match-found dialog? `texts` = the button's text, then each ancestor's, nearest first.
 *  The nearest text that says "match" must come before anything about invites, parties, friends or cookies. */
export function acceptContextOk(texts: string[]): boolean {
  for (const t of texts) {
    if (AVOID_RE.test(t)) return false;
    if (MATCH_RE.test(t)) return true;
  }
  return false;
}

const ADDRESS = '([a-z0-9.-]+:\\d{2,5})';
const CONNECT_RE = new RegExp(`\\bconnect\\s+${ADDRESS}(?:\\s*;\\s*password\\s+([^\\s;"']+))?`, 'i');
const STEAM_RE = new RegExp(`^steam://connect/${ADDRESS}(?:/.*)?$`, 'i');

/** The "connect host:port[; password x]" command in a piece of page text, and its address. */
export function parseConnect(text: string): { command: string; address: string } | null {
  const m = CONNECT_RE.exec(text);
  if (!m) return null;
  const address = m[1];
  return { command: `connect ${address}` + (m[2] ? `; password ${m[2]}` : ''), address };
}

/** The address in the page's steam://connect/… link, or null when it isn't one. */
export function steamConnectAddress(href: string): string | null {
  return STEAM_RE.exec(href.trim())?.[1] ?? null;
}

const KNOWN_MAPS = ['mirage', 'inferno', 'nuke', 'ancient', 'anubis', 'dust2', 'train', 'overpass', 'vertigo', 'cache'];
const MAX_CHAT = 500;

/** What to post for the picked map: lines "Map: …" for that map, else the lines that name no map, joined into one
 *  chat line. Null when nothing applies. */
export function positionsFor(text: string, mapKey: string, pool: string[]): string | null {
  const maps = new Set([...KNOWN_MAPS, ...pool, mapKey]);
  const specific: string[] = [];
  const generic: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^:]{1,30}):\s*(.*)$/.exec(line);
    const key = m ? normaliseMap(m[1]) : '';
    if (m && maps.has(key)) { if (key === mapKey && m[2].trim()) specific.push(m[2].trim()); }
    else generic.push(line);
  }
  const out = (specific.length > 0 ? specific : generic).join(' ').slice(0, MAX_CHAT);
  return out || null;
}

/** The map being played once the vote is over, else null. */
export function mapReady(m: MatchInfo | null): string | null {
  if (!m || m.voting || m.picked.length === 0) return null;
  return m.picked[0];
}

/** The parts of an element inChat needs, so it can be tested on a fake tree. */
export interface ChatNodeLike {
  readonly parentElement: ChatNodeLike | null;
  getAttribute?(name: string): string | null;
}

/** Is a node inside a chat: one of the chat roots, or a message log (role="log")? Text there is what players wrote,
 *  so nothing an automation acts on is ever read from it. */
export function inChat(node: ChatNodeLike | null, chatRoots: readonly unknown[]): boolean {
  for (let n = node; n; n = n.parentElement) {
    if (chatRoots.includes(n)) return true;
    if (typeof n.getAttribute === 'function' && n.getAttribute('role') === 'log') return true;
  }
  return false;
}

/** The connect command to copy: the one (outside chat) whose address is the page's own steam://connect link's.
 *  Null without such a link, so a command a player typed can never be the one copied. */
export function serverCommand(shown: { command: string; address: string }[], linkAddress: string | null): { command: string; address: string } | null {
  if (!linkAddress) return null;
  const want = linkAddress.toLowerCase();
  return shown.find((c) => c.address.toLowerCase() === want) ?? null;
}

/** Only a box labelled for the team chat gets positions (never match-wide chat, party or direct messages). */
export const isTeamChatHint = (hint: string): boolean => /\bteam\b/i.test(hint);

/** Another tab saved what it has done (storage.onChanged): merge it, so two tabs on one room don't both act. */
export function applyDoneChange(once: Once, changes: Record<string, { newValue?: unknown } | undefined>, storageKey: string): boolean {
  const v = changes[storageKey]?.newValue;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  once.seed(v as Record<string, unknown>);
  return true;
}

// ---------- the page side ----------

export interface AutoSwitches {
  accept: boolean;
  ready: boolean;
  copy: boolean;
  connect: boolean;
  positions: boolean;
  positionsText: string;
}

export interface AutoDeps {
  /** fetch that runs as the page (reads the match the room shows; read-only). */
  pageFetch: typeof fetch;
  /** The notice's "Turn off" button: switches auto-accept off. */
  turnOffAccept(): void;
  /** Saves `done` so a reload doesn't repeat an automation. */
  persist(entries: Record<string, number>): void;
}

const API = 'https://www.faceit.com/api/';
const THROTTLE_MS = 500;
const TICK_MS = 2000;
const POLL_MS = 5000;
/** Two Accept clicks outside a known match are at least this far apart. */
const ACCEPT_GAP_MS = 20_000;
const SEND_WAIT_MS = 200;
/** Tries at posting positions (box filled, no send button found) before giving up for this visit. */
const MAX_POST_TRIES = 3;
/** How far above a chat field its chat panel can start (when no message log marks it). */
const CHAT_LEVELS = 4;
const CHAT_FIELDS = 'textarea, input[type="text"], input:not([type])';
const CONTEXT_LEVELS = 8;
const CONTEXT_MAX_TEXT = 2000;
let lastAccept = 0;

/** The button's text and its ancestors' (nearest first), up to a dialog-sized container. */
function contextTexts(el: Element): string[] {
  const out: string[] = [];
  let n: Element | null = el;
  for (let i = 0; n && n !== document.body && i <= CONTEXT_LEVELS; i++, n = n.parentElement) {
    const t = n.textContent ?? '';
    if (t.length > CONTEXT_MAX_TEXT) break;
    out.push(t);
  }
  return out;
}

const hintOf = (f: Element): string => `${f.getAttribute('placeholder') ?? ''} ${f.getAttribute('aria-label') ?? ''}`;

/** Every chat panel on the page: message logs, and around each chat field the panel holding it (the nearest
 *  ancestor with a message log, else a few levels up). */
function chatRoots(root: HTMLElement): Element[] {
  const out: Element[] = Array.from(root.querySelectorAll('[role="log"]'));
  for (const f of Array.from(root.querySelectorAll(CHAT_FIELDS))) {
    if (isOurNode(f) || !/message|chat|team/i.test(hintOf(f))) continue;
    let panel: Element = f;
    for (let i = 0, n = f.parentElement; n && n !== root && i < CHAT_LEVELS; i++, n = n.parentElement) {
      panel = n;
      if (n.querySelector('[role="log"]')) break;
    }
    out.push(panel);
  }
  return out;
}

/** Every "connect …" command the page shows outside chat: in fields, then in text (never ours). */
function shownCommands(root: HTMLElement, chats: Element[]): { command: string; address: string }[] {
  const out: { command: string; address: string }[] = [];
  for (const f of Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))) {
    if (isOurNode(f) || inChat(f, chats)) continue;
    const c = parseConnect(f.value ?? '');
    if (c) out.push(c);
  }
  if (!/connect\s/i.test(root.textContent ?? '')) return out;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const c = /connect\s/i.test(t.nodeValue ?? '') ? parseConnect(t.nodeValue ?? '') : null;
    if (c && !isOurNode(t.parentElement) && !inChat(t.parentElement, chats)) out.push(c);
  }
  return out;
}

/** The page's steam://connect link: visible, not ours, not in a chat. */
function steamLink(root: HTMLElement, chats: Element[]): HTMLAnchorElement | null {
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href^="steam://connect/"]'))) {
    if (!isOurNode(a) && !inChat(a, chats) && usable(a) && steamConnectAddress(a.getAttribute('href') ?? '')) return a;
  }
  return null;
}

/** The team chat box: a text field labelled for the team. Null when there is none (nothing gets posted). */
function teamChatBox(root: HTMLElement): HTMLTextAreaElement | HTMLInputElement | null {
  for (const f of Array.from(root.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(CHAT_FIELDS))) {
    if (!isOurNode(f) && !f.readOnly && usable(f) && isTeamChatHint(hintOf(f))) return f;
  }
  return null;
}

/** The chat's send button: its form's submit button, else a nearby "Send" button. */
function sendButton(box: HTMLTextAreaElement | HTMLInputElement): HTMLElement | null {
  const submit = box.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit && !isOurNode(submit) && usable(submit)) return submit;
  let n: HTMLElement | null = box.parentElement;
  for (let i = 0; n && n !== document.body && i < 5; i++, n = n.parentElement) {
    const b = findButton<HTMLElement>(n, ['Send', 'Send message']);
    if (b) return b;
  }
  return null;
}

/** Sets a React-controlled field: the native value setter, then an input event React picks up. */
function setFieldValue(f: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto = f instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(f, value);
  f.dispatchEvent(new Event('input', { bubbles: true }));
}

const copy = (text: string): void => { void navigator.clipboard.writeText(text).catch(() => { /* no clipboard */ }); };

/** Runs the switched-on automations for this route (Accept on every page, the rest in a match room).
 *  Returns a function that stops them. */
export function startAutomations(route: Route, sw: AutoSwitches, deps: AutoDeps): () => void {
  const matchId = route.kind === 'match' ? route.matchId : null;
  const key = (what: string): string => `${what}:${matchId}`;
  const positionsOn = sw.positions && sw.positionsText.trim() !== '';
  const room = {
    ready: !!matchId && sw.ready,
    copy: !!matchId && sw.copy,
    connect: !!matchId && sw.connect,
    positions: !!matchId && positionsOn,
  };
  const pendingRoom = (): boolean => (room.ready && !done.has(key('ready'))) || (room.copy && !done.has(key('copy')))
    || (room.connect && !done.has(key('connect'))) || (room.positions && !done.has(key('positions')) && postTries < MAX_POST_TRIES);
  if (!sw.accept && !pendingRoom()) return () => {};

  /** Done watching (everything this route needs has run, or stopped from outside). */
  let stopped = false;
  /** Stopped from outside (route or settings changed, tool off): a pending chat post is taken back. */
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastRun = 0;
  let match: MatchInfo | null = null;
  let polls = 0;
  let misses = 0;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let posting = false;
  let postTries = 0;

  const run = (what: string, action: () => void): void => {
    if (done.run(key(what), action)) deps.persist(done.entries());
  };

  function tryAccept(body: HTMLElement): void {
    const b = findButton<HTMLElement>(body, ['Accept'], (el) => acceptContextOk(contextTexts(el)));
    if (!b) return;
    // The dialog doesn't name its match, so: once per Accept button, and never twice in quick succession.
    if (Date.now() - lastAccept < ACCEPT_GAP_MS || !markOnce(b, 'faceit-accept')) return;
    lastAccept = Date.now();
    b.click();
    showNotice({ kind: 'accepted' }, { onButton: deps.turnOffAccept });
  }

  /** Copy and connect both go by the page's own steam://connect link (outside chat); nothing typed in chat counts. */
  function tryServer(body: HTMLElement): void {
    const wantCopy = room.copy && !done.has(key('copy'));
    const wantConnect = room.connect && !done.has(key('connect'));
    if (!wantCopy && !wantConnect) return;
    const chats = chatRoots(body);
    const link = steamLink(body, chats);
    const address = link ? steamConnectAddress(link.getAttribute('href') ?? '') : null;
    if (!link || !address) return;
    if (wantCopy) {
      const c = serverCommand(shownCommands(body, chats), address);
      if (c) run('copy', () => {
        copy(c.command);
        showNotice({ kind: 'copied', address: c.address }, { onButton: () => copy(c.command) });
      });
    }
    if (wantConnect) run('connect', () => {
      link.click();
      showNotice({ kind: 'joining', address });
    });
  }

  async function poll(): Promise<void> {
    pollTimer = undefined;
    polls++;
    const next = parseMatch(await pageJson(deps.pageFetch, `${API}match/v2/match/${encodeURIComponent(matchId!)}`));
    if (stopped) return;
    if (next) { match = next; misses = 0; } else misses++;
    if (mapReady(match)) schedule();
    else if (shouldPoll(match?.state ?? '', polls, misses)) pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  function tryPositions(body: HTMLElement): void {
    if (posting || postTries >= MAX_POST_TRIES || done.has(key('positions'))) return;
    const map = mapReady(match);
    if (!map) { if (pollTimer === undefined && polls === 0) void poll(); return; }
    const text = positionsFor(sw.positionsText, map, match!.pool.map((p) => p.key));
    if (!text) return;
    const box = teamChatBox(body);
    // Never overwrite something the user is typing.
    if (!box || box.value.trim() !== '') return;
    posting = true;
    setFieldValue(box, text);
    // The send button usually turns on only once the box has text. Done counts only once it was pressed.
    setTimeout(() => {
      posting = false;
      const send = cancelled || !box.isConnected || box.value !== text ? null : sendButton(box);
      const sent = !!send && done.run(key('positions'), () => {
        send.click();
        showNotice({ kind: 'positions', map, text });
      });
      if (sent) { deps.persist(done.entries()); return; }
      if (box.value === text) setFieldValue(box, '');
      postTries++;
      schedule();
    }, SEND_WAIT_MS);
  }

  function check(): void {
    timer = undefined;
    lastRun = Date.now();
    const body = document.body;
    if (stopped || !body) return;
    try {
      if (sw.accept) tryAccept(body);
      if (room.ready && !done.has(key('ready'))) {
        const b = findButton<HTMLElement>(body, ['Ready', "I'm ready"]);
        if (b) run('ready', () => { b.click(); showNotice({ kind: 'ready' }); });
      }
      if (room.copy || room.connect) tryServer(body);
      if (room.positions) tryPositions(body);
    } catch { /* never throw into the page */ }
    if (!sw.accept && !pendingRoom()) halt();
  }

  /** At most one check per THROTTLE_MS, the last change always followed by one. */
  function schedule(): void {
    if (stopped || timer !== undefined) return;
    timer = setTimeout(check, Math.max(0, THROTTLE_MS - (Date.now() - lastRun)));
  }

  const mo = new MutationObserver((records) => {
    if (records.every((r) => isOwnMutation(r, isOurNode))) return;
    schedule();
  });
  mo.observe(document.body ?? document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'hidden', 'href'],
  });
  // Backstop for buttons that appear through a class or style change, which the observer doesn't watch.
  const tick = setInterval(schedule, TICK_MS);
  schedule();

  function halt(): void {
    stopped = true;
    mo.disconnect();
    clearInterval(tick);
    clearTimeout(timer);
    clearTimeout(pollTimer);
  }
  return () => { cancelled = true; halt(); };
}
