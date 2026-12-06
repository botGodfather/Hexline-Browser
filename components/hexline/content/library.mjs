/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline Library (Hexline Browser design canvas: "Library: history, bookmarks, downloads, passwords"). A
// privileged page: titles and addresses from history go in with textContent and attributes only, never as markup.
// Passwords are never shown here; only sites and user names, with a strength note.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  HexlineFormat: "resource:///modules/hexline/HexlineFormat.sys.mjs",
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  MigrationUtils: "moz-src:///browser/components/migration/MigrationUtils.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  Sanitizer: "resource:///modules/Sanitizer.sys.mjs",
});

const PATHS = {
  history: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  bookmarks: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  downloads: "M12 4v11M7 10l5 5 5-5M5 20h14",
  passwords: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
};
const KINDS = {
  history: { label: "History", search: "Search history", action: "Clear history…" },
  bookmarks: { label: "Bookmarks", search: "Search bookmarks", action: "Import from Opera" },
  downloads: { label: "Downloads", search: "Search downloads", action: "Open folder" },
  passwords: { label: "Passwords", search: "Search passwords", action: "Add password" },
};
const MONO_COLOURS = ["#6d4aff", "#1f6feb", "#2a9468", "#e66000", "#c2410c", "#0b5394", "#6557d2", "#24292f"];
const LIMIT = 300;

const topWindow = () => window.browsingContext.topChromeWindow;
const locale = () => Services.locale.appLocaleAsBCP47;
let kind = new URLSearchParams(location.search).get("kind");
if (!KINDS[kind]) {
  kind = "history";
}

function el(tag, attrs = {}, ...children) {
  let node = document.createElement(tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (v == null) {
      continue;
    }
    if (k === "class") {
      node.className = v;
    } else if (k.startsWith("on")) {
      node.addEventListener(k.slice(2), v);
    } else {
      node.setAttribute(k, v);
    }
  }
  node.append(...children.filter(c => c != null));
  return node;
}

function icon(d) {
  let svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ic");
  svg.setAttribute("aria-hidden", "true");
  let path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function shortUrl(url) {
  try {
    let u = new URL(url);
    return u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname);
  } catch {
    return url;
  }
}

function monogram(text) {
  let letter = (text || "?").trim().charAt(0).toUpperCase() || "?";
  let span = el("span", { class: "favicon mono" }, letter);
  span.style.background = MONO_COLOURS[letter.charCodeAt(0) % MONO_COLOURS.length];
  return span;
}

function favicon(url, label) {
  if (!/^https?:/.test(url)) {
    return monogram(label);
  }
  let img = el("img", { class: "favicon", alt: "", src: `page-icon:${url}` });
  img.addEventListener("error", () => img.replaceWith(monogram(label)), { once: true });
  return img;
}

function dayLabel(date) {
  let today = new Date();
  let yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) {
    return "Today";
  }
  if (date.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  return lazy.HexlineFormat.longDate(date);
}

const time = date => lazy.HexlineFormat.time(date);

function size(bytes) {
  if (!bytes) {
    return "";
  }
  let units = ["B", "KB", "MB", "GB"];
  let i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

function groupBy(items, key) {
  let groups = new Map();
  for (let item of items) {
    let k = key(item);
    if (!groups.has(k)) {
      groups.set(k, []);
    }
    groups.get(k).push(item);
  }
  return [...groups].map(([label, rows]) => ({ label, rows }));
}

// ---------- Sources ----------

async function history(query) {
  let db = await lazy.PlacesUtils.promiseDBConnection();
  let rows = await db.executeCached(
    `SELECT h.url, h.title, v.visit_date FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
     WHERE h.hidden = 0 AND h.url LIKE :web AND (:q = '' OR h.title LIKE :pattern OR h.url LIKE :pattern)
     AND v.id = (SELECT MAX(v2.id) FROM moz_historyvisits v2 WHERE v2.place_id = h.id)
     ORDER BY v.visit_date DESC LIMIT ${LIMIT}`,
    { q: query, pattern: `%${query}%`, web: "http%" }
  );
  let items = rows.map(r => {
    let date = new Date(r.getResultByName("visit_date") / 1000);
    let url = r.getResultByName("url");
    return { url, title: r.getResultByName("title") || shortUrl(url), sub: shortUrl(url), meta: time(date), date };
  });
  return groupBy(items, i => dayLabel(i.date));
}

async function bookmarks(query) {
  let db = await lazy.PlacesUtils.promiseDBConnection();
  let rows = await db.executeCached(
    `SELECT b.title, h.url, p.guid AS folderGuid, p.title AS folder FROM moz_bookmarks b
     JOIN moz_places h ON b.fk = h.id JOIN moz_bookmarks p ON b.parent = p.id
     WHERE b.type = 1 AND h.url NOT LIKE :place AND (:q = '' OR b.title LIKE :pattern OR h.url LIKE :pattern)
     ORDER BY p.id, b.position LIMIT ${LIMIT}`,
    { q: query, pattern: `%${query}%`, place: "place:%" }
  );
  let { bookmarks: bm } = lazy.PlacesUtils;
  let folderName = (guid, title) =>
    guid === bm.toolbarGuid ? "Bookmarks bar" : guid === bm.menuGuid ? "Bookmarks menu" : guid === bm.unfiledGuid ? "Other bookmarks" : title || "Folder";
  let items = rows.map(r => {
    let url = r.getResultByName("url");
    return {
      url,
      title: r.getResultByName("title") || shortUrl(url),
      sub: shortUrl(url),
      meta: "",
      folder: folderName(r.getResultByName("folderGuid"), r.getResultByName("folder")),
    };
  });
  return groupBy(items, i => i.folder);
}

async function downloads(query) {
  let list = await lazy.Downloads.getList(lazy.Downloads.ALL);
  let all = (await list.getAll()).filter(d => d.target?.path);
  let q = query.toLowerCase();
  let items = all
    .map(d => {
      let name = PathUtils.filename(d.target.path);
      return {
        download: d,
        url: d.source.url,
        title: name,
        sub: hostOf(d.source.url),
        meta: d.succeeded ? size(d.target.size || d.totalBytes) : d.stopped ? (d.canceled ? "Cancelled" : "Failed") : `${d.progress}%`,
        date: d.startTime,
      };
    })
    .filter(i => !q || i.title.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q))
    .sort((a, b) => b.date - a.date)
    .slice(0, LIMIT);
  return groupBy(items, i => dayLabel(i.date));
}

async function passwords(query) {
  if (!Services.logins.isLoggedIn) {
    return { locked: true };
  }
  let logins = await Services.logins.getAllLogins();
  let counts = new Map();
  for (let l of logins) {
    counts.set(l.password, (counts.get(l.password) ?? 0) + 1);
  }
  let q = query.toLowerCase();
  let items = logins
    .map(l => {
      let strength = counts.get(l.password) > 1 ? "Reused" : l.password.length < 10 ? "Weak" : "Strong";
      return { url: l.origin, title: hostOf(l.origin), sub: l.username || "(no user name)", meta: strength, login: l };
    })
    .filter(i => !q || i.title.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title));
  return [{ label: "Saved", rows: items }];
}

const SOURCES = { history, bookmarks, downloads, passwords };

async function counts() {
  let db = await lazy.PlacesUtils.promiseDBConnection();
  let [h] = await db.executeCached(
    `SELECT count(*) AS n FROM moz_places WHERE last_visit_date NOT NULL AND hidden = 0 AND url LIKE :web`,
    { web: "http%" }
  );
  let [b] = await db.executeCached(`SELECT count(*) AS n FROM moz_bookmarks WHERE type = 1`);
  let list = await lazy.Downloads.getList(lazy.Downloads.ALL);
  let d = (await list.getAll()).length;
  let p = Services.logins.isLoggedIn ? (await Services.logins.getAllLogins()).length : null;
  let fmt = n => (n == null ? "" : new Intl.NumberFormat(locale()).format(n));
  return { history: fmt(h.getResultByName("n")), bookmarks: fmt(b.getResultByName("n")), downloads: fmt(d), passwords: fmt(p) };
}

// ---------- Actions ----------

function openRow(item) {
  let win = topWindow();
  if (kind === "downloads") {
    if (item.download.succeeded) {
      item.download.launch().catch(() => item.download.showContainingDirectory());
    } else {
      item.download.showContainingDirectory();
    }
  } else if (kind === "passwords") {
    win.openTrustedLinkIn(`about:logins?filter=${encodeURIComponent(item.title)}`, "tab");
  } else {
    win.openTrustedLinkIn(item.url, "tab");
  }
}

async function runAction() {
  let win = topWindow();
  switch (kind) {
    case "history":
      lazy.Sanitizer.showUI(win);
      break;
    case "bookmarks":
      lazy.MigrationUtils.showMigrationWizard(win, { entrypoint: lazy.MigrationUtils.MIGRATION_ENTRYPOINTS.BOOKMARKS_MANAGER });
      break;
    case "downloads": {
      let dir = await lazy.Downloads.getPreferredDownloadsDirectory();
      let file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      file.initWithPath(dir);
      file.launch();
      break;
    }
    case "passwords":
      win.openTrustedLinkIn("about:logins", "tab");
      break;
  }
}

// ---------- Clear my sins (Hexline MultiTool does the work; this page asks it to) ----------

const SINS_REQUEST = "hexline-clear-my-sins:request";
const SINS_RESULT = "hexline-clear-my-sins:result";
const MULTITOOL_ID = "multitool@rosvold.dev";

// What the MultiTool published: { enabled, categories }. Turned off there, the button isn't shown.
const SINS_STATUS = "hexline.clearMySins.status";
function sinsStatus() {
  try {
    return JSON.parse(Services.prefs.getStringPref(SINS_STATUS, "{}"));
  } catch {
    return {};
  }
}
const sinsCategories = () => sinsStatus().categories || "";
const sinsEnabled = () => sinsStatus().enabled !== false;

// Asks the MultiTool to run and waits for its answer ({ ok, text }).
function requestClearMySins() {
  let id = Services.uuid.generateUUID().toString();
  return new Promise(resolve => {
    let timer = null;
    let observer = (subject, topic, data) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (msg.id !== id) {
        return;
      }
      Services.obs.removeObserver(observer, SINS_RESULT);
      clearTimeout(timer);
      try {
        resolve(JSON.parse(msg.result));
      } catch {
        resolve({ ok: false, text: "Couldn't clear." });
      }
    };
    Services.obs.addObserver(observer, SINS_RESULT);
    timer = setTimeout(() => {
      Services.obs.removeObserver(observer, SINS_RESULT);
      resolve({ ok: false, text: "Hexline MultiTool didn't answer. Is it turned on in Extensions?" });
    }, 5 * 60 * 1000);
    Services.obs.notifyObservers(null, SINS_REQUEST, id);
  });
}

function setUpClearMySins() {
  let button = document.getElementById("sins");
  let dialog = document.getElementById("sins-dialog");
  let result = document.getElementById("sins-result");
  button.addEventListener("click", async () => {
    let addon = await lazy.AddonManager.getAddonByID(MULTITOOL_ID);
    if (!addon?.isActive) {
      result.hidden = false;
      result.textContent = "Clear my sins needs Hexline MultiTool, which is turned off in Extensions.";
      return;
    }
    let cats = sinsCategories();
    document.getElementById("sins-text").textContent = `Removes every trace of ${cats || "the flagged"} sites: history, cookies and site data, saved logins, downloads, tabs and bookmarks. This can't be undone.`;
    dialog.showModal();
  });
  document.getElementById("sins-cancel").addEventListener("click", () => dialog.close());
  let onStatus = () => (document.getElementById("sins").hidden = kind !== "history" || !sinsEnabled());
  Services.prefs.addObserver(SINS_STATUS, onStatus);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SINS_STATUS, onStatus));
  document.getElementById("sins-confirm").addEventListener("click", async () => {
    dialog.close();
    button.disabled = true;
    result.hidden = false;
    result.textContent = "Clearing…";
    let answer = await requestClearMySins();
    result.textContent = answer.text;
    button.disabled = false;
    render();
  });
}

// ---------- Render ----------

let renderToken = 0;
async function render() {
  let token = ++renderToken;
  let k = KINDS[kind];
  document.getElementById("title").textContent = k.label;
  document.title = "Library";
  let search = document.getElementById("search");
  search.placeholder = k.search;
  search.setAttribute("aria-label", k.search);
  document.getElementById("action").textContent = k.action;
  document.getElementById("sins").hidden = kind !== "history" || !sinsEnabled();
  for (let b of document.querySelectorAll(".kind")) {
    b.setAttribute("aria-selected", String(b.dataset.kind === kind));
  }
  let result = await SOURCES[kind](search.value.trim());
  if (token !== renderToken) {
    return;
  }
  let groups = document.getElementById("groups");
  groups.textContent = "";
  let empty = document.getElementById("empty");
  if (result.locked) {
    empty.textContent = "Your passwords are locked with your primary password. Open Passwords to unlock them.";
    empty.hidden = false;
    return;
  }
  let total = 0;
  for (let group of result) {
    if (!group.rows.length) {
      continue;
    }
    let node = el("section", { class: "group", role: "group", "aria-label": group.label }, el("span", { class: "group-label" }, group.label));
    for (let item of group.rows) {
      total++;
      let row = el(
        "div",
        { class: "row", role: "listitem", tabindex: "0", title: item.url, onclick: () => openRow(item), onkeydown: e => e.key === "Enter" && openRow(item) },
        favicon(item.url, item.title),
        el("span", { class: "title" }, item.title),
        el("span", { class: "url" }, item.sub),
        el("span", { class: `meta ${item.meta.toLowerCase()}` }, item.meta)
      );
      node.append(row);
    }
    groups.append(node);
  }
  empty.textContent = search.value.trim() ? "Nothing matches." : `No ${k.label.toLowerCase()} yet.`;
  empty.hidden = total > 0;
}

async function init() {
  let nav = document.getElementById("kinds");
  for (let [id, k] of Object.entries(KINDS)) {
    nav.append(
      el(
        "button",
        {
          class: "kind",
          role: "tab",
          "data-kind": id,
          onclick: () => {
            kind = id;
            window.history.replaceState(null, "", `?kind=${id}`);
            document.getElementById("search").value = "";
            render();
          },
        },
        icon(PATHS[id]),
        el("span", { class: "label" }, k.label),
        el("span", { class: "count", "data-count": id })
      )
    );
  }
  let timer = 0;
  document.getElementById("search").addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });
  document.getElementById("action").addEventListener("click", runAction);
  setUpClearMySins();
  await render();
  let n = await counts();
  for (let [id, value] of Object.entries(n)) {
    document.querySelector(`[data-count="${id}"]`).textContent = value;
  }
}

init();
