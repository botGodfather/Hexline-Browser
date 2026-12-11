/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's main menu (Hexline Browser design canvas: "Main menu"), in place of Firefox's app menu panel. Opened
// by the top bar's menu button. Its items run Firefox's own commands, so keyboard shortcuts and behaviour match.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  UIState: "resource://services-sync/UIState.sys.mjs",
});

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const LIBRARY_URL = "chrome://browser/content/hexline/library.html";

export const ICONS = {
  plus: "M12 5v14M5 12h14",
  win: "M3 5h18v14H3zM3 9h18",
  mask: "M3 10c0-2 1.5-3 3-3h12c1.5 0 3 1 3 3v1c0 3-2 5-4.5 5-2 0-3-1.5-4.5-1.5S9.5 16 7.5 16C5 16 3 14 3 11zM8 11h.01M16 11h.01",
  zoomin: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4M8 11h6M11 8v6",
  expand: "M13 17l5-5-5-5M6 17l5-5-5-5",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  dl: "M12 4v11M7 10l5 5 5-5M5 20h14",
  puzzle: "M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4h-4v-2a2 2 0 1 0-4 0v2H6v-4h2a2 2 0 1 0 0-4H6V6h4z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  reader: "M4 6h16M4 10h16M4 14h10M4 18h12",
  print: "M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.6-1.6L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .3 2.7L6.6 8.3 4 8 3 11l2 1v1.4l-2 1 1 3 2.6-.3 1.6 1.6L8 20.3l3 1 1-2h1.4l1 2 3-1-.3-2.7 1.6-1.6 2.7.3 1-3-2-1z",
  sync: "M20 11a8 8 0 0 0-14.9-3M4 13a8 8 0 0 0 14.9 3M20 4v4h-4M4 20v-4h4",
  chevR: "M9 6l6 6-6 6",
  back: "M15 18l-6-6 6-6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  cmd: "M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z",
  pip: "M3 5h18v14H3zM12 12h7v5h-7z",
  page: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  side: "M4 5h16v14H4zM9 5v14",
  check: "M5 12l5 5 9-10",
};

// The web panel rail ("side bar with quick buttons"); its own right-click menu hides it, this menu brings it back.
const SIDE_BAR_PREF = "hexline.webPanels.show";

function svg(document, d, size) {
  let el = document.createElementNS(SVG, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("width", size);
  el.setAttribute("height", size);
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("class", "hexline-ic");
  el.style.strokeWidth = 1.75;
  let path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  el.append(path);
  return el;
}

function html(document, tag, attrs = {}, ...children) {
  let el = document.createElementNS(XHTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (v == null) {
      continue;
    }
    if (k === "class") {
      el.className = v;
    } else if (k.startsWith("on")) {
      el.addEventListener(k.slice(2), v);
    } else {
      el.setAttribute(k, v);
    }
  }
  el.append(...children.filter(c => c != null));
  return el;
}

function timeAgo(date) {
  let minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  let hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

export const HexlineMenu = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineMenu) {
      return;
    }
    window.__hexlineMenu = new WindowMenu(window);
  },
};

class WindowMenu {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    let doc = this.document;
    this.panel = doc.createXULElement("panel");
    this.panel.id = "hexline-app-menu";
    this.panel.setAttribute("role", "menu");
    this.panel.setAttribute("aria-label", "Main menu");
    this.panel.setAttribute("noautofocus", "true");
    this.body = html(doc, "div", { class: "hexline-menu" });
    this.panel.append(this.body);
    doc.getElementById("mainPopupSet").append(this.panel);
    this.panel.addEventListener("keydown", e => this.onKey(e));
    this.panel.addEventListener("popuphidden", () => window.removeEventListener("FullZoomChange", this.onZoom));
    this.onZoom = () => this.updateZoom();

    // The top bar's menu button opens this menu instead of Firefox's panel.
    let button = doc.getElementById("PanelUI-menu-button");
    let open = e => {
      if ((e.type === "mousedown" && e.button !== 0) || (e.type === "keypress" && e.key !== "Enter" && e.key !== " ")) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.panel.state === "open" || this.panel.state === "showing") {
        this.panel.hidePopup();
      } else {
        this.open(e.type === "keypress");
      }
    };
    button?.addEventListener("mousedown", open, true);
    button?.addEventListener("keypress", open, true);
    button?.addEventListener("command", e => (e.preventDefault(), e.stopImmediatePropagation()), true);
  }

  command(id) {
    this.panel.hidePopup();
    this.document.getElementById(id)?.doCommand();
  }

  run(fn) {
    this.panel.hidePopup();
    try {
      fn();
    } catch (e) {
      console.error("Hexline menu", e);
    }
  }

  library(kind) {
    this.run(() => {
      let url = `${LIBRARY_URL}?kind=${kind}`;
      let tab = this.window.gBrowser.tabs.find(t => t.linkedBrowser.currentURI?.spec.startsWith(LIBRARY_URL));
      if (tab) {
        this.window.gBrowser.selectedTab = tab;
        tab.linkedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      } else {
        this.window.openTrustedLinkIn(url, "tab");
      }
    });
  }

  item(icon, label, keys, action, { sub = false, id = null } = {}) {
    let doc = this.document;
    return html(
      doc,
      "button",
      { class: "hexline-mi", role: "menuitem", id, onclick: action, "aria-haspopup": sub ? "menu" : null },
      icon ? svg(doc, icon, 15) : html(doc, "span", { class: "hexline-mi-spacer" }),
      html(doc, "span", { class: "hexline-mi-label" }, label),
      sub ? svg(doc, ICONS.chevR, 12) : null,
      html(doc, "span", { class: "hexline-kbd-text" }, keys ?? "")
    );
  }

  sep() {
    return html(this.document, "div", { class: "hexline-sep", role: "separator" });
  }

  // An on/off item: a tick at the end while it is on.
  check(icon, label, checked, action) {
    let doc = this.document;
    let tick = svg(doc, ICONS.check, 14);
    tick.classList.add("hexline-mi-check");
    return html(
      doc,
      "button",
      { class: "hexline-mi", role: "menuitemcheckbox", "aria-checked": String(checked), onclick: action },
      svg(doc, icon, 15),
      html(doc, "span", { class: "hexline-mi-label" }, label),
      tick
    );
  }

  account() {
    let doc = this.document;
    let w = this.window;
    let state = lazy.UIState.get();
    let signedIn = state.status === lazy.UIState.STATUS_SIGNED_IN;
    let name = state.displayName || state.email || "";
    let avatar = html(doc, "span", { class: "hexline-menu-avatar" });
    if (signedIn && name) {
      avatar.textContent = name.trim().charAt(0).toUpperCase();
    } else {
      avatar.append(svg(doc, ICONS.user, 16));
    }
    let sub = signedIn
      ? state.syncEnabled && state.lastSync
        ? `Synced · ${timeAgo(state.lastSync)}`
        : "Signed in"
      : "Back up and sync bookmarks and passwords";
    return html(
      doc,
      "button",
      {
        class: "hexline-menu-account",
        onclick: e =>
          this.run(() =>
            signedIn ? w.gSync.openPrefsFromFxaMenu("sync_settings", e.currentTarget) : w.gSync.openFxAEmailFirstPageFromFxaMenu(e.currentTarget)
          ),
      },
      avatar,
      html(
        doc,
        "span",
        { class: "hexline-menu-account-text" },
        html(doc, "span", { class: "hexline-menu-account-name" }, signedIn ? name : "Sign in to sync"),
        html(doc, "span", { class: `hexline-menu-account-sub${signedIn ? " ok" : ""}` }, sub)
      ),
      svg(doc, ICONS.sync, 14)
    );
  }

  zoomRow() {
    let doc = this.document;
    this.zoomValue = html(doc, "span", { class: "hexline-zoom-value", "aria-live": "polite" });
    let row = html(
      doc,
      "div",
      { class: "hexline-menu-zoom", role: "group", "aria-label": "Zoom" },
      svg(doc, ICONS.zoomin, 15),
      html(doc, "span", { class: "hexline-mi-label" }, "Zoom"),
      html(
        doc,
        "span",
        { class: "hexline-zoom-stepper" },
        html(doc, "button", { class: "hexline-zoom-step", "aria-label": "Zoom out", onclick: () => this.document.getElementById("cmd_fullZoomReduce").doCommand() }, "−"),
        html(doc, "button", { class: "hexline-zoom-reset", "aria-label": "Reset zoom", onclick: () => this.document.getElementById("cmd_fullZoomReset").doCommand() }, this.zoomValue),
        html(doc, "button", { class: "hexline-zoom-step", "aria-label": "Zoom in", onclick: () => this.document.getElementById("cmd_fullZoomEnlarge").doCommand() }, "+")
      ),
      html(doc, "button", { class: "hexline-ib", "aria-label": "Full screen", title: "Full screen", onclick: () => this.command("View:FullScreen") }, svg(doc, ICONS.expand, 14))
    );
    this.updateZoom();
    return row;
  }

  updateZoom() {
    if (this.zoomValue) {
      let zoom = this.window.ZoomManager.getZoomForBrowser(this.window.gBrowser.selectedBrowser);
      this.zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    }
  }

  renderMain() {
    let w = this.window;
    this.body.textContent = "";
    this.body.append(
      this.account(),
      this.sep(),
      this.item(ICONS.plus, "New tab", "CTRL T", () => this.command("cmd_newNavigatorTab")),
      this.item(ICONS.win, "New window", "CTRL N", () => this.command("cmd_newNavigator")),
      this.item(ICONS.mask, "New private window", "CTRL SHIFT N", () => this.command("Tools:PrivateBrowsing")),
      this.sep(),
      this.zoomRow(),
      this.check(ICONS.side, "Side bar", Services.prefs.getBoolPref(SIDE_BAR_PREF, true), () =>
        this.run(() => Services.prefs.setBoolPref(SIDE_BAR_PREF, !Services.prefs.getBoolPref(SIDE_BAR_PREF, true)))
      ),
      this.sep(),
      this.item(ICONS.book, "Bookmarks", "CTRL SHIFT B", () => this.library("bookmarks")),
      this.item(ICONS.clock, "History", "CTRL H", () => this.library("history")),
      this.item(ICONS.dl, "Downloads", "CTRL J", () => this.library("downloads")),
      this.item(ICONS.puzzle, "Extensions and themes", "CTRL SHIFT E", () => this.command("Tools:Addons")),
      this.sep(),
      this.item(ICONS.search, "Find in page", "CTRL F", () => this.command("cmd_find")),
      this.item(ICONS.reader, "Reader view", "F9", () => this.command("View:ReaderView")),
      this.item(ICONS.print, "Print", "CTRL P", () => this.command("cmd_print")),
      this.item(ICONS.copy, "Save page as", "CTRL S", () => this.command("Browser:SavePage")),
      this.item(null, "More tools", "", () => this.renderMore(), { sub: true }),
      this.sep(),
      this.item(ICONS.gear, "Settings", "ALT P", () => this.run(() => w.openPreferences())),
      this.item(null, "Help and About Hexline", "", () => this.run(() => w.openAboutDialog()))
    );
  }

  renderMore() {
    let doc = this.document;
    let w = this.window;
    this.body.textContent = "";
    this.body.append(
      html(
        doc,
        "button",
        { class: "hexline-mi hexline-menu-back", role: "menuitem", onclick: () => (this.renderMain(), this.focusFirst()) },
        svg(doc, ICONS.back, 15),
        html(doc, "span", { class: "hexline-mi-label" }, "More tools")
      ),
      this.sep(),
      this.item(ICONS.cmd, "Web developer tools", "CTRL SHIFT I", () =>
        this.run(() => {
          let { require } = ChromeUtils.importESModule("resource://devtools/shared/loader/Loader.sys.mjs");
          require("devtools/client/framework/devtools-browser").gDevToolsBrowser.toggleToolboxCommand(w.gBrowser);
        })
      ),
      this.item(ICONS.page, "Task manager", "", () => this.run(() => w.switchToTabHavingURI("about:processes", true))),
      this.item(ICONS.pip, "Customize toolbar", "", () => this.run(() => w.gCustomizeMode.enter())),
      this.item(ICONS.copy, "Passwords", "", () => this.run(() => w.switchToTabHavingURI("about:logins", true))),
      this.sep(),
      this.item(null, "Quit Hexline Browser", "CTRL SHIFT Q", () => this.command("cmd_quitApplication"))
    );
    this.focusFirst();
  }

  open(keyboard) {
    this.renderMain();
    this.window.addEventListener("FullZoomChange", this.onZoom);
    let anchor = this.document.getElementById("PanelUI-menu-button");
    this.panel.openPopup(anchor, "bottomright topright", 0, 2);
    if (keyboard) {
      this.panel.addEventListener("popupshown", () => this.focusFirst(), { once: true });
    }
  }

  focusFirst() {
    this.body.querySelector("button")?.focus();
  }

  onKey(e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") {
      return;
    }
    let items = [...this.body.querySelectorAll("button")];
    let i = items.indexOf(this.document.activeElement);
    let next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
    e.preventDefault();
  }
}
