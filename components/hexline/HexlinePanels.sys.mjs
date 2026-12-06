/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline web panels (Hexline Browser design canvas: the 52px rail at the far left and the 340px panel beside the
// sidebar). Each panel is a real web page (Claude, Discord, WhatsApp, ...) in its own browser, kept alive while the
// window is open so chats stay where they were. The list is in hexline.webPanels (JSON); private windows have none.

const PREF = "hexline.webPanels";
const SHOW_PREF = "hexline.webPanels.show";
const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

export const DEFAULT_PANELS = [
  { id: "claude", name: "Claude", url: "https://claude.ai/new", mono: "✦", bg: "#1e1838", fg: "#a994ff" },
  { id: "discord", name: "Discord", url: "https://discord.com/app", mono: "D", bg: "#5865f2", fg: "#ffffff" },
  { id: "whatsapp", name: "WhatsApp", url: "https://web.whatsapp.com/", mono: "W", bg: "#25d366", fg: "#ffffff" },
  { id: "messenger", name: "Messenger", url: "https://www.messenger.com/", mono: "m", bg: "#0a7cff", fg: "#ffffff" },
  { id: "spotify", name: "Spotify", url: "https://open.spotify.com/", mono: "S", bg: "#1db954", fg: "#ffffff" },
  { id: "study", name: "Hexline Study", url: "https://study.rosvold.dev/", icon: "chrome://browser/content/hexline/icons/hexline-study.svg" },
];

const ICONS = {
  plus: "M12 5v14M5 12h14",
  pin: "M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z",
  x: "M18 6 6 18M6 6l12 12",
};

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

// The panel's icon: a bundled one, the site's stored favicon, or its letter tile.
function panelIcon(document, panel, size) {
  let tile = html(document, "span", { class: "hexline-panel-icon" });
  tile.style.width = tile.style.height = `${size}px`;
  let letter = () => {
    tile.textContent = panel.mono || panel.name.charAt(0);
    tile.style.background = panel.bg || "#1e1e23";
    tile.style.color = panel.fg || "#ffffff";
    tile.classList.add("mono");
  };
  if (panel.icon) {
    let img = html(document, "img", { src: panel.icon, alt: "" });
    tile.append(img);
    return tile;
  }
  if (panel.mono) {
    letter();
    return tile;
  }
  let img = html(document, "img", { src: `page-icon:${panel.url}`, alt: "" });
  img.addEventListener("error", () => (img.remove(), letter()), { once: true });
  tile.append(img);
  return tile;
}

export const HexlinePanels = {
  list() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(PREF, ""));
      if (Array.isArray(list)) {
        return list;
      }
    } catch {}
    return DEFAULT_PANELS;
  },

  save(list) {
    Services.prefs.setStringPref(PREF, JSON.stringify(list));
  },

  onWindowReady(window) {
    let isPrivate = window.document.documentElement.getAttribute("privatebrowsingmode") === "temporary";
    if (!window.gBrowser || isPrivate || window.__hexlinePanels) {
      return;
    }
    window.__hexlinePanels = new WindowPanels(window);
  },
};

class WindowPanels {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    this.browsers = new Map();
    this.openId = null;
    this.pinned = false;
    this.build();
    this.render();
    this.prefObserver = () => this.render();
    Services.prefs.addObserver(PREF, this.prefObserver);
    this.showObserver = () => this.applyShown();
    Services.prefs.addObserver(SHOW_PREF, this.showObserver);
    window.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver(PREF, this.prefObserver);
        Services.prefs.removeObserver(SHOW_PREF, this.showObserver);
      },
      { once: true }
    );
    this.applyShown();
    // Clicking in the page closes an unpinned panel.
    window.gBrowser.tabpanels.addEventListener("mousedown", () => {
      if (this.openId && !this.pinned) {
        this.close();
      }
    });
  }

  build() {
    let doc = this.document;
    let browserBox = doc.getElementById("browser");
    this.rail = html(doc, "nav", { id: "hexline-rail", "aria-label": "Web panels" });
    this.railList = html(doc, "div", { class: "hexline-rail-list" });
    this.rail.append(
      this.railList,
      html(
        doc,
        "button",
        { class: "hexline-ib hexline-rail-add", "aria-label": "Add web panel", title: "Add web panel", onclick: () => this.add() },
        svg(doc, ICONS.plus, 14)
      )
    );

    this.headerIcon = html(doc, "span", { class: "hexline-panel-header-icon" });
    this.headerName = html(doc, "span", { class: "hexline-panel-name" });
    this.newChat = html(
      doc,
      "button",
      { class: "hexline-ib", "aria-label": "New chat", title: "New chat", onclick: () => this.load(this.openId, true) },
      svg(doc, ICONS.plus, 14)
    );
    this.pinButton = html(
      doc,
      "button",
      { class: "hexline-ib", "aria-label": "Pin panel open", title: "Pin panel open", "aria-pressed": "false", onclick: () => this.togglePin() },
      svg(doc, ICONS.pin, 13)
    );
    let closeButton = html(
      doc,
      "button",
      { class: "hexline-ib", "aria-label": "Close panel", title: "Close panel", onclick: () => this.close() },
      svg(doc, ICONS.x, 13)
    );
    this.body = doc.createXULElement("vbox");
    this.body.className = "hexline-panel-body";
    this.panel = html(
      doc,
      "section",
      { id: "hexline-webpanel", "aria-label": "Web panel", hidden: "true" },
      html(doc, "header", { class: "hexline-panel-header" }, this.headerIcon, this.headerName, this.newChat, this.pinButton, closeButton)
    );
    this.panel.append(this.body);

    let sidebar = doc.getElementById("sidebar-container");
    browserBox.prepend(this.rail);
    sidebar.after(this.panel);
  }

  // hexline.webPanels.show: the rail (and any open panel) come and go with the setting.
  applyShown() {
    let shown = Services.prefs.getBoolPref(SHOW_PREF, true);
    this.document.documentElement.toggleAttribute("hexline-rail", shown);
    if (!shown && this.openId) {
      this.close();
    }
  }

  render() {
    let doc = this.document;
    this.railList.textContent = "";
    for (let panel of HexlinePanels.list()) {
      let button = html(
        doc,
        "button",
        {
          class: "hexline-rail-button",
          title: panel.name,
          "aria-label": panel.name,
          "aria-pressed": String(panel.id === this.openId),
          onclick: () => this.toggle(panel.id),
          oncontextmenu: e => {
            e.preventDefault();
            this.remove(panel.id);
          },
        },
        html(doc, "span", { class: "hexline-rail-mark" }),
        panelIcon(doc, panel, 20)
      );
      this.railList.append(button);
    }
  }

  toggle(id) {
    if (this.openId === id) {
      this.close();
    } else {
      this.open(id);
    }
  }

  open(id) {
    let panel = HexlinePanels.list().find(p => p.id === id);
    if (!panel) {
      return;
    }
    this.openId = id;
    this.headerIcon.textContent = "";
    this.headerIcon.append(panelIcon(this.document, panel, 16));
    this.headerName.textContent = panel.name;
    this.newChat.hidden = id !== "claude";
    for (let [bid, b] of this.browsers) {
      b.hidden = bid !== id;
    }
    if (!this.browsers.has(id)) {
      this.load(id);
    }
    this.panel.hidden = false;
    this.document.documentElement.setAttribute("hexline-panel-open", "true");
    this.render();
  }

  load(id, reload = false) {
    let panel = HexlinePanels.list().find(p => p.id === id);
    if (!panel) {
      return;
    }
    let browser = this.browsers.get(id);
    if (!browser) {
      browser = this.document.createXULElement("browser");
      browser.setAttribute("disableglobalhistory", "true");
      browser.setAttribute("maychangeremoteness", "true");
      browser.setAttribute("messagemanagergroup", "hexline-webpanel");
      browser.setAttribute("nodefaultsrc", "true");
      browser.setAttribute("remote", "true");
      browser.setAttribute("type", "content");
      browser.setAttribute("flex", "1");
      this.body.append(browser);
      this.browsers.set(id, browser);
    } else if (!reload) {
      return;
    }
    browser.fixupAndLoadURIString(panel.url, {
      triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
    });
  }

  close() {
    this.openId = null;
    this.panel.hidden = true;
    this.document.documentElement.removeAttribute("hexline-panel-open");
    this.render();
  }

  togglePin() {
    this.pinned = !this.pinned;
    this.pinButton.setAttribute("aria-pressed", String(this.pinned));
  }

  add() {
    let w = this.window;
    let url = { value: w.gBrowser.currentURI?.spec?.startsWith("http") ? w.gBrowser.currentURI.spec : "https://" };
    if (!Services.prompt.prompt(w, "Add web panel", "Address of the page to keep in a panel:", url, null, {})) {
      return;
    }
    let uri;
    try {
      uri = Services.io.newURI(url.value.trim());
    } catch {
      return;
    }
    if (!uri.schemeIs("https") && !uri.schemeIs("http")) {
      return;
    }
    let host = uri.host.replace(/^www\./, "");
    let name = host.split(".")[0];
    name = name.charAt(0).toUpperCase() + name.slice(1);
    let list = HexlinePanels.list().slice();
    list.push({ id: `panel-${Date.now().toString(36)}`, name, url: uri.spec });
    HexlinePanels.save(list);
  }

  remove(id) {
    let panel = HexlinePanels.list().find(p => p.id === id);
    if (!panel || !Services.prompt.confirm(this.window, "Remove web panel", `Remove ${panel.name} from the web panels?`)) {
      return;
    }
    if (this.openId === id) {
      this.close();
    }
    this.browsers.get(id)?.remove();
    this.browsers.delete(id);
    HexlinePanels.save(HexlinePanels.list().filter(p => p.id !== id));
  }
}
