/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline new tab page. A privileged page: everything from history (titles, addresses) goes in with textContent
// and attributes only, never as markup.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  NewTabUtils: "resource://gre/modules/NewTabUtils.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
});

const SHORTCUT_COUNT = 6;
// Hexline Study first, then the sites you visit most, then these.
const STUDY = { url: "https://study.rosvold.dev/", title: "Study", icon: "chrome://browser/content/hexline/icons/hexline-study.svg" };
const DEFAULTS = [
  { url: "https://www.youtube.com/", title: "YouTube" },
  { url: "https://github.com/", title: "GitHub" },
  { url: "https://www.wikipedia.org/", title: "Wikipedia" },
  { url: "https://mail.google.com/", title: "Gmail" },
  { url: "https://www.reddit.com/", title: "Reddit" },
];
// Monogram colours for sites without a stored icon.
const MONO_COLOURS = ["#6d4aff", "#1f6feb", "#2a9468", "#e66000", "#c2410c", "#0b5394", "#6557d2", "#24292f"];

const chromeWindow = () => window.browsingContext.topChromeWindow;
const isPrivate = () => lazy.PrivateBrowsingUtils.isContentWindowPrivate(window);
const locale = () => Services.locale.appLocaleAsBCP47;

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function siteName(link) {
  if (link.title && link.title.length <= 18) {
    return link.title;
  }
  let h = host(link.url).split(".");
  let name = h.length > 1 ? h[h.length - 2] : h[0];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function monogram(text, size) {
  let span = document.createElement("span");
  span.className = "favicon mono";
  span.style.width = span.style.height = `${size}px`;
  let letter = (text || "?").trim().charAt(0).toUpperCase();
  span.textContent = letter;
  span.style.background = MONO_COLOURS[letter.charCodeAt(0) % MONO_COLOURS.length];
  return span;
}

// The site's stored icon, or a letter tile when history has none (instead of Firefox's grey globe).
function favicon(link, size) {
  let img = document.createElement("img");
  img.className = "favicon";
  img.alt = "";
  img.width = img.height = size;
  let fallback = () => img.replaceWith(monogram(siteName(link), size));
  img.addEventListener("error", fallback, { once: true });
  if (link.icon) {
    img.src = link.icon;
    return img;
  }
  img.src = `page-icon:${link.url}`;
  lazy.PlacesUtils.favicons
    .getFaviconForPage(Services.io.newURI(link.url))
    .then(icon => {
      if (!icon && img.isConnected) {
        fallback();
      }
    })
    .catch(() => {});
  return img;
}

function greeting() {
  let hour = new Date().getHours();
  let part = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  let name = Services.prefs.getStringPref("hexline.userName", "").trim();
  return name ? `${part}, ${name}` : part;
}

function dateLine() {
  let parts = new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long" }).formatToParts(new Date());
  let get = type => parts.find(p => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}`.toUpperCase();
}

async function engineName() {
  try {
    let search = lazy.SearchService;
    await search.init();
    let engine = null;
    if (isPrivate()) {
      engine = await search.getDefaultPrivate().catch(() => null);
    }
    engine ??= await search.getDefault();
    return engine?.name || "the web";
  } catch {
    return "the web";
  }
}

async function setUpSearch() {
  let input = document.getElementById("q");
  let name = await engineName();
  let text = isPrivate() ? `Search privately with ${name}` : `Search ${name} or type an address`;
  input.placeholder = text;
  document.getElementById("q-label").textContent = text;
  // Typing hands the text to the address bar, which shows its suggestions there (Firefox's own hand-off).
  input.addEventListener("input", () => {
    let value = input.value;
    let urlbar = chromeWindow()?.gURLBar;
    if (!value || !urlbar?.handoff) {
      return;
    }
    input.value = "";
    urlbar.handoff(value);
  });
  document.getElementById("search").addEventListener("submit", e => {
    e.preventDefault();
    let value = input.value.trim();
    if (value) {
      chromeWindow()?.gURLBar?.handoff(value);
    }
  });
  document.getElementById("search").addEventListener("click", e => {
    if (e.target !== input) {
      input.focus();
    }
  });
}

async function topSites() {
  let links = [STUDY];
  let seen = new Set([host(STUDY.url)]);
  let add = link => {
    let h = host(link.url);
    if (links.length < SHORTCUT_COUNT && !seen.has(h) && /^https?:/.test(link.url)) {
      seen.add(h);
      links.push({ url: link.url, title: link.label || link.title || "" });
    }
  };
  try {
    let sites = await lazy.NewTabUtils.activityStreamLinks.getTopSites({ numItems: 12, onePerDomain: true });
    sites.forEach(add);
  } catch (e) {
    console.error("Hexline new tab: top sites", e);
  }
  DEFAULTS.forEach(add);
  return links;
}

async function renderShortcuts() {
  let nav = document.getElementById("shortcuts");
  for (let link of await topSites()) {
    let a = document.createElement("a");
    a.className = "tile";
    a.href = link.url;
    let label = document.createElement("span");
    label.textContent = siteName(link);
    a.append(favicon(link, 26), label);
    nav.append(a);
  }
}

function timeLabel(microseconds) {
  let when = new Date(microseconds / 1000);
  let today = new Date();
  let yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (when.toDateString() === today.toDateString()) {
    return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(when);
  }
  if (when.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(when);
}

async function renderRecent() {
  let list = document.getElementById("recent");
  let rows = [];
  try {
    let db = await lazy.PlacesUtils.promiseDBConnection();
    rows = await db.executeCached(
      `SELECT url, title, last_visit_date FROM moz_places
       WHERE last_visit_date NOT NULL AND hidden = 0 AND url LIKE :web
       ORDER BY last_visit_date DESC LIMIT 3`,
      { web: "http%" }
    );
  } catch (e) {
    console.error("Hexline new tab: history", e);
  }
  if (!rows.length) {
    let li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Pages you visit will show up here.";
    list.append(li);
    return;
  }
  for (let row of rows) {
    let link = { url: row.getResultByName("url"), title: row.getResultByName("title") || "" };
    let li = document.createElement("li");
    let a = document.createElement("a");
    a.href = link.url;
    let title = document.createElement("span");
    title.className = "title";
    title.textContent = link.title || host(link.url);
    let time = document.createElement("span");
    time.className = "time";
    time.textContent = timeLabel(row.getResultByName("last_visit_date"));
    a.append(favicon(link, 14), title, time);
    li.append(a);
    list.append(li);
  }
}

async function init() {
  let priv = isPrivate();
  document.body.classList.toggle("private", priv);
  document.getElementById("eyebrow").textContent = priv ? "PRIVATE WINDOW" : dateLine();
  document.getElementById("headline").textContent = priv ? "Browse privately" : greeting();
  document.title = priv ? "New private tab" : "New tab";
  await setUpSearch();
  if (priv) {
    document.getElementById("shortcuts").remove();
    document.getElementById("widgets").remove();
    document.getElementById("private-card").hidden = false;
    return;
  }
  await Promise.all([renderShortcuts(), renderRecent()]);
}

init();
