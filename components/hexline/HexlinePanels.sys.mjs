/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline web panels (Hexline Browser design canvas: the 52px rail at the far left and the 340px panel beside the
// sidebar). Each panel is a real web page (Claude, Discord, WhatsApp, ...) in its own browser, kept alive while the
// window is open so chats stay where they were. The list is in hexline.webPanels (JSON); private windows have none.

const PREF = "hexline.webPanels";
const SHOW_PREF = "hexline.webPanels.show";
// Claude AI (Settings > Claude AI): on or off, and claude.ai or Hexline's own chat with an API key.
const CLAUDE_ENABLED_PREF = "hexline.claude.enabled";
const CLAUDE_CONNECTION_PREF = "hexline.claude.connection";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ClaudeChat: "resource:///modules/hexline/HexlineClaudeChat.sys.mjs",
  HexlineIcons: "resource:///modules/hexline/HexlineIcons.sys.mjs",
});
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

// The add-panel dialog's suggestions (design canvas: "Add web panel dialog").
export const SUGGESTED_PANELS = [
  { name: "Gmail", url: "https://mail.google.com/", mono: "M", bg: "#ea4335", fg: "#ffffff" },
  { name: "Google Calendar", url: "https://calendar.google.com/", mono: "31", bg: "#3b82f6", fg: "#ffffff" },
  { name: "Notion", url: "https://www.notion.so/", mono: "N", bg: "#191919", fg: "#ffffff" },
  { name: "ChatGPT", url: "https://chatgpt.com/", mono: "C", bg: "#10a37f", fg: "#ffffff" },
  { name: "YouTube Music", url: "https://music.youtube.com/", mono: "Y", bg: "#ff0000", fg: "#ffffff" },
];

// "Phone-sized layout": sites in such a panel see Firefox for Android, so they serve layouts that fit 340px.
const MOBILE_UA = `Mozilla/5.0 (Android 15; Mobile; rv:${Services.appinfo.platformVersion.split(".")[0]}.0) Gecko/${Services.appinfo.platformVersion.split(".")[0]}.0 Firefox/${Services.appinfo.platformVersion.split(".")[0]}.0`;

const ICONS = {
  plus: "M12 5v14M5 12h14",
  pin: "M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z",
  x: "M18 6 6 18M6 6l12 12",
  lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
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

// The panel's icon: a bundled one, else the site's real icon (HexlineIcons), else its letter tile.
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
  tile.append(
    lazy.HexlineIcons.img(document, panel.url, {
      fallback: () => {
        letter();
        return document.createTextNode("");
      },
    })
  );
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
    // Switching between claude.ai and the API key chat, or turning Claude off, applies to an open panel at once.
    this.claudeObserver = () => {
      this.render();
      if (this.openId === "claude") {
        if (Services.prefs.getBoolPref(CLAUDE_ENABLED_PREF, true)) {
          this.open("claude");
        } else {
          this.close();
        }
      }
    };
    Services.prefs.addObserver(CLAUDE_ENABLED_PREF, this.claudeObserver);
    Services.prefs.addObserver(CLAUDE_CONNECTION_PREF, this.claudeObserver);
    this.onKey = e => this.handleKey(e);
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver(PREF, this.prefObserver);
        Services.prefs.removeObserver(SHOW_PREF, this.showObserver);
        Services.prefs.removeObserver(CLAUDE_ENABLED_PREF, this.claudeObserver);
        Services.prefs.removeObserver(CLAUDE_CONNECTION_PREF, this.claudeObserver);
        window.removeEventListener("keydown", this.onKey, true);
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
    this.rail = html(doc, "nav", {
      id: "hexline-rail",
      "aria-label": "Web panels",
      // Right-click on the bar itself (not a panel button): just "Hide this bar".
      oncontextmenu: e => {
        if (!e.target.closest?.(".hexline-rail-button")) {
          this.openRailMenu(e, null);
        }
      },
    });
    this.railList = html(doc, "div", { class: "hexline-rail-list" });
    this.rail.append(
      this.railList,
      html(
        doc,
        "button",
        { class: "hexline-ib hexline-rail-add", "aria-label": "Add web panel", title: "Add web panel", onclick: e => this.openAddDialog(e.currentTarget) },
        svg(doc, ICONS.plus, 14)
      )
    );

    this.headerIcon = html(doc, "span", { class: "hexline-panel-header-icon" });
    this.headerName = html(doc, "span", { class: "hexline-panel-name" });
    this.newChat = html(
      doc,
      "button",
      { class: "hexline-ib", "aria-label": "New chat", title: "New chat", onclick: () => this.newClaudeChat() },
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

  // Alt+C opens or closes the Claude panel (Settings > Claude AI > Open Claude).
  handleKey(e) {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.code !== "KeyC") {
      return;
    }
    if (!this.document.documentElement.hasAttribute("hexline-rail") || !this.claudeEnabled()) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.toggle("claude");
  }

  claudeEnabled() {
    return Services.prefs.getBoolPref(CLAUDE_ENABLED_PREF, true) && HexlinePanels.list().some(p => p.id === "claude");
  }

  // With an API key Claude is Hexline's own chat; with a Claude account it is claude.ai.
  claudeNative() {
    return Services.prefs.getStringPref(CLAUDE_CONNECTION_PREF, "account") === "api";
  }

  newClaudeChat() {
    if (this.claudeNative()) {
      this.claudeChat?.startNew();
    } else {
      this.load("claude", true);
    }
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
    let claudeOn = Services.prefs.getBoolPref(CLAUDE_ENABLED_PREF, true);
    for (let panel of HexlinePanels.list()) {
      if (panel.id === "claude" && !claudeOn) {
        continue;
      }
      let button = html(
        doc,
        "button",
        {
          class: "hexline-rail-button",
          title: panel.name,
          "aria-label": panel.name,
          "aria-pressed": String(panel.id === this.openId),
          onclick: () => this.toggle(panel.id),
          oncontextmenu: e => this.openRailMenu(e, panel),
        },
        html(doc, "span", { class: "hexline-rail-mark" }),
        panelIcon(doc, panel, 20)
      );
      this.railList.append(button);
    }
  }

  // The bar's right-click menu: for a panel button "Remove <name>" first, then (for the bar too) "Hide this bar".
  // The bar comes back from the main menu (Side bar) or Settings.
  openRailMenu(e, panel) {
    e.preventDefault();
    e.stopPropagation();
    let doc = this.document;
    if (!this.railMenu) {
      this.railMenu = doc.createXULElement("menupopup");
      this.railMenu.id = "hexline-rail-menu";
      doc.getElementById("mainPopupSet").append(this.railMenu);
    }
    let menu = this.railMenu;
    menu.textContent = "";
    let item = (label, action) => {
      let mi = doc.createXULElement("menuitem");
      mi.setAttribute("label", label);
      mi.addEventListener("command", action);
      return mi;
    };
    if (panel) {
      menu.append(item(`Remove ${panel.name}…`, () => this.remove(panel.id)), doc.createXULElement("menuseparator"));
    }
    menu.append(item("Hide this bar", () => Services.prefs.setBoolPref(SHOW_PREF, false)));
    // From the keyboard (context menu key, Shift+F10) there is no pointer position: open beside the button or bar.
    if (!e.screenX && !e.screenY) {
      menu.openPopup(e.target?.closest?.(".hexline-rail-button") ?? this.rail, "end_before", 4, 0, true);
    } else {
      menu.openPopupAtScreen(e.screenX, e.screenY, true);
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
    let native = id === "claude" && this.claudeNative();
    for (let [bid, b] of this.browsers) {
      b.hidden = native || bid !== id;
    }
    if (native) {
      this.claudeChat ??= new lazy.ClaudeChat(this.window, this.body);
    } else if (!this.browsers.has(id)) {
      this.load(id);
    }
    this.claudeChat?.show(native);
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
    if (panel.mobile && browser.browsingContext) {
      browser.browsingContext.customUserAgent = MOBILE_UA;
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

  // The add-panel dialog: an address (the page you are on, to start with), suggestions and the phone-sized
  // layout switch, anchored beside the rail's + button.
  openAddDialog(anchor) {
    let doc = this.document;
    let w = this.window;
    if (!this.dialog) {
      this.dialog = doc.createXULElement("panel");
      this.dialog.id = "hexline-panel-dialog";
      this.dialog.setAttribute("type", "arrow");
      this.dialog.setAttribute("role", "dialog");
      this.dialog.setAttribute("aria-label", "Add web panel");
      this.dialogBody = html(doc, "div", { class: "hexline-dialog wide" });
      this.dialog.append(this.dialogBody);
      doc.getElementById("mainPopupSet").append(this.dialog);
    }
    let body = this.dialogBody;
    body.textContent = "";
    let current = w.gBrowser.currentURI;
    let state = { mobile: true };
    let close = () => this.dialog.hidePopup();
    let input = html(doc, "input", {
      class: "hexline-field-input",
      type: "url",
      placeholder: "https://",
      onkeydown: e => {
        if (e.key === "Enter") {
          e.preventDefault();
          submit();
        }
      },
    });
    // The current site, as its address (the design shows the host); "https://" is added when it is used.
    input.value = current?.schemeIs("https") || current?.schemeIs("http") ? current.host : "";
    let siteIcon = svg(doc, current?.schemeIs("https") ? ICONS.lock : ICONS.search, 13);
    siteIcon.classList.toggle("secure", !!current?.schemeIs("https"));
    let toggle = html(doc, "button", {
      class: "hexline-switch",
      role: "switch",
      "aria-checked": "true",
      "aria-label": "Phone-sized layout",
      onclick: () => {
        state.mobile = !state.mobile;
        toggle.setAttribute("aria-checked", String(state.mobile));
      },
    }, html(doc, "span"));
    let submit = (url = input.value, name = null) => {
      let added = this.addPanel(url, name, state.mobile);
      if (added) {
        close();
        this.open(added.id);
      } else {
        input.focus();
        input.select();
      }
    };
    let existing = new Set(HexlinePanels.list().map(p => {
      try {
        return new URL(p.url).hostname;
      } catch {
        return "";
      }
    }));
    let suggestions = SUGGESTED_PANELS.filter(p => !existing.has(new URL(p.url).hostname)).slice(0, 4);
    body.append(
      html(
        doc,
        "div",
        { class: "hexline-dialog-head" },
        html(doc, "span", { class: "hexline-dialog-title" }, "Add web panel"),
        html(doc, "button", { class: "hexline-ib", "aria-label": "Close", title: "Close", onclick: close }, svg(doc, ICONS.x, 13))
      ),
      html(doc, "p", { class: "hexline-dialog-note" }, "A panel keeps a site open beside your tabs, signed in, in every workspace."),
      html(
        doc,
        "label",
        { class: "hexline-field" },
        html(doc, "span", { class: "hexline-field-label" }, "ADDRESS"),
        html(doc, "span", { class: "hexline-field-input-box" }, siteIcon, input)
      ),
      suggestions.length
        ? html(
            doc,
            "div",
            { class: "hexline-field hexline-suggested" },
            html(doc, "span", { class: "hexline-field-label" }, "SUGGESTED"),
            ...suggestions.map(p =>
              html(
                doc,
                "div",
                { class: "hexline-suggestion" },
                panelIcon(doc, p, 20),
                html(
                  doc,
                  "span",
                  { class: "hexline-ws-text" },
                  html(doc, "span", { class: "hexline-ws-row-name" }, p.name),
                  html(doc, "span", { class: "hexline-ws-row-sub" }, new URL(p.url).hostname)
                ),
                html(doc, "button", { class: "hexline-btn small", onclick: () => submit(p.url, p.name) }, "Add")
              )
            )
          )
        : null,
      html(
        doc,
        "div",
        { class: "hexline-dialog-row" },
        html(
          doc,
          "span",
          { class: "hexline-ws-text" },
          html(doc, "span", { class: "hexline-ws-row-name" }, "Phone-sized layout"),
          html(doc, "span", { class: "hexline-ws-row-sub" }, "Most sites fit a 340px panel better this way.")
        ),
        toggle
      ),
      html(
        doc,
        "div",
        { class: "hexline-dialog-buttons" },
        html(doc, "button", { class: "hexline-btn", onclick: close }, "Cancel"),
        html(doc, "button", { class: "hexline-btn primary", onclick: () => submit() }, "Add panel")
      )
    );
    this.dialog.openPopup(anchor, "end_before", 8, -12);
    this.dialog.addEventListener("popupshown", () => input.focus(), { once: true });
  }

  // Adds a panel for an http(s) address; returns it, or null when the address isn't usable.
  addPanel(address, name, mobile) {
    let uri;
    try {
      let text = address.trim();
      // A bare host ("notes.rosvold.dev") means its https:// site.
      if (text && !/^[a-z][a-z0-9+.-]*:/i.test(text)) {
        text = `https://${text}`;
      }
      uri = Services.uriFixup.getFixupURIInfo(text, Ci.nsIURIFixup.FIXUP_FLAG_NONE).preferredURI;
    } catch {
      return null;
    }
    if (!uri || (!uri.schemeIs("https") && !uri.schemeIs("http"))) {
      return null;
    }
    if (!name) {
      let host = uri.host.replace(/^www\./, "");
      name = host.split(".")[0];
      name = name.charAt(0).toUpperCase() + name.slice(1);
    }
    let suggestion = SUGGESTED_PANELS.find(p => p.url === uri.spec);
    let panel = { id: `panel-${Date.now().toString(36)}`, name, url: uri.spec, mobile: !!mobile };
    if (suggestion) {
      Object.assign(panel, { mono: suggestion.mono, bg: suggestion.bg, fg: suggestion.fg });
    }
    HexlinePanels.save([...HexlinePanels.list(), panel]);
    return panel;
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
