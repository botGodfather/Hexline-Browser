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
  SearchSuggestionController: "moz-src:///toolkit/components/search/SearchSuggestionController.sys.mjs",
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

async function defaultEngine() {
  let search = lazy.SearchService;
  await search.init();
  let engine = null;
  if (isPrivate()) {
    engine = await search.getDefaultPrivate().catch(() => null);
  }
  return engine ?? (await search.getDefault());
}

async function engineName() {
  try {
    return (await defaultEngine())?.name || "the web";
  } catch {
    return "the web";
  }
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICON_PATHS = {
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
};

function svgIcon(name) {
  let svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ic");
  svg.setAttribute("aria-hidden", "true");
  let path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", ICON_PATHS[name]);
  svg.append(path);
  return svg;
}

// What Enter does with the text: an address to open, or words to search for (Firefox's own rules, as in the
// address bar).
function resolve(text) {
  try {
    let info = Services.uriFixup.getFixupURIInfo(text, Ci.nsIURIFixup.FIXUP_FLAG_ALLOW_KEYWORD_LOOKUP);
    let isSearch = !!(info.keywordProviderName || info.keywordAsSent);
    if (!isSearch && info.preferredURI && /^(https?|file|about|chrome|view-source):/.test(info.preferredURI.scheme + ":")) {
      return { url: info.preferredURI.spec };
    }
  } catch {}
  return { search: text };
}

// History and bookmarks whose address or title has the text, best first.
async function placesMatches(text, limit = 4) {
  try {
    let db = await lazy.PlacesUtils.promiseDBConnection();
    let pattern = `%${text.replace(/[\\%_]/g, c => "\\" + c)}%`;
    let rows = await db.executeCached(
      `SELECT h.url, h.title,
              EXISTS(SELECT 1 FROM moz_bookmarks b WHERE b.fk = h.id) AS bookmarked
       FROM moz_places h
       WHERE (h.url LIKE :pattern ESCAPE '\\' OR h.title LIKE :pattern ESCAPE '\\')
         AND (h.visit_count > 0 OR EXISTS(SELECT 1 FROM moz_bookmarks b WHERE b.fk = h.id))
       ORDER BY bookmarked DESC, h.frecency DESC
       LIMIT :limit`,
      { pattern, limit }
    );
    return rows
      .map(r => ({ url: r.getResultByName("url"), title: r.getResultByName("title") || "", bookmarked: !!r.getResultByName("bookmarked") }))
      .filter(r => /^https?:/.test(r.url));
  } catch (e) {
    console.error("Hexline new tab: history matches", e);
    return [];
  }
}

// The search box works on its own, like the address bar: suggestions under it, arrow keys to pick, Enter to search or
// open the address in this tab (Alt+Enter: a new tab).
async function setUpSearch() {
  let form = document.getElementById("search");
  let input = document.getElementById("q");
  let list = document.getElementById("suggestions");
  // The handlers go on first; the engine's name follows once the search service is up (slow on a fresh start).
  let name = "Google";
  engineName().then(n => {
    name = n;
    let text = isPrivate() ? `Search privately with ${name}` : `Search ${name} or type an address`;
    input.placeholder = text;
    document.getElementById("q-label").textContent = text;
  });

  let controller = null;
  let rows = [];
  let selected = -1;
  let generation = 0;

  let open = (target, where) => {
    let win = chromeWindow();
    if (!win) {
      return;
    }
    if (target.url) {
      win.openTrustedLinkIn(target.url, where);
      return;
    }
    defaultEngine().then(engine => {
      let submission = engine.getSubmission(target.search, null, "searchbar");
      win.openTrustedLinkIn(submission.uri.spec, where, { postData: submission.postData });
    });
  };

  let close = () => {
    controller?.stop();
    list.hidden = true;
    list.textContent = "";
    rows = [];
    selected = -1;
    form.classList.remove("open");
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };

  let select = i => {
    rows.forEach((r, n) => r.el.setAttribute("aria-selected", String(n === i)));
    selected = i;
    if (i >= 0) {
      input.setAttribute("aria-activedescendant", rows[i].el.id);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  let row = (icon, title, sub, action, target) => {
    let el = document.createElement("li");
    el.id = `suggestion-${rows.length}`;
    el.className = "sg";
    el.setAttribute("role", "option");
    let cell = document.createElement("span");
    cell.className = "sg-icon";
    cell.append(svgIcon(icon));
    let t = document.createElement("span");
    t.className = "sg-text";
    t.textContent = title;
    if (sub) {
      let s = document.createElement("span");
      s.className = "sg-sub";
      s.textContent = ` ${sub}`;
      t.append(s);
    }
    let a = document.createElement("span");
    a.className = "sg-action";
    a.textContent = action || "";
    el.append(cell, t, a);
    let index = rows.length;
    el.addEventListener("mousemove", () => selected !== index && select(index));
    el.addEventListener("mousedown", e => e.preventDefault());
    el.addEventListener("click", e => {
      close();
      open(target, e.altKey || e.button === 1 ? "tab" : "current");
    });
    rows.push({ el, target });
    return el;
  };

  let label = textContent => {
    let el = document.createElement("li");
    el.className = "sg-label";
    el.setAttribute("role", "presentation");
    el.textContent = textContent;
    return el;
  };

  let render = (value, remote, places) => {
    list.textContent = "";
    rows = [];
    let first = resolve(value);
    list.append(label(first.url ? "GO TO" : "SEARCH"));
    list.append(first.url ? row("globe", value, "", "Enter", first) : row("search", value, name, "Enter", first));
    for (let suggestion of remote) {
      list.append(row("search", suggestion, "", "", { search: suggestion }));
    }
    if (places.length) {
      list.append(label("HISTORY AND BOOKMARKS"));
      for (let p of places) {
        list.append(row(p.bookmarked ? "star" : "clock", p.title || host(p.url), host(p.url), "", { url: p.url }));
      }
    }
    list.hidden = false;
    form.classList.add("open");
    input.setAttribute("aria-expanded", "true");
    select(0);
  };

  input.addEventListener("input", async () => {
    let value = input.value.trim();
    let mine = ++generation;
    if (!value) {
      close();
      return;
    }
    render(value, [], []);
    let [remote, places] = await Promise.all([
      (async () => {
        try {
          let engine = await defaultEngine();
          controller ??= new lazy.SearchSuggestionController();
          let result = await controller.fetch({ searchString: value, inPrivateBrowsing: isPrivate(), engine, maxLocalResults: 0, maxRemoteResults: 5 });
          return (result?.remote ?? []).map(r => r.value).filter(v => v && v !== value).slice(0, 4);
        } catch {
          return [];
        }
      })(),
      isPrivate() ? [] : placesMatches(value),
    ]);
    if (mine === generation && input.value.trim() === value) {
      let keep = selected;
      render(value, remote, places);
      select(Math.min(Math.max(keep, 0), rows.length - 1));
    }
  });

  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!rows.length) {
        return;
      }
      e.preventDefault();
      let n = rows.length;
      select(((selected + (e.key === "ArrowDown" ? 1 : -1)) % n + n) % n);
    } else if (e.key === "Escape") {
      if (!list.hidden) {
        e.preventDefault();
        close();
      } else {
        input.value = "";
      }
    }
  });

  form.addEventListener("submit", e => {
    e.preventDefault();
    let value = input.value.trim();
    if (!value) {
      return;
    }
    let target = selected >= 0 && rows[selected] ? rows[selected].target : resolve(value);
    let where = e.submitter?.dataset.where ?? (lastAlt ? "tab" : "current");
    close();
    open(target, where);
  });

  let lastAlt = false;
  input.addEventListener("keydown", e => (lastAlt = e.key === "Enter" && e.altKey), true);
  input.addEventListener("blur", () => setTimeout(() => document.activeElement !== input && close(), 100));
  form.addEventListener("click", e => {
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
