/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Three popovers from the Hexline Browser design canvas, in place of Firefox's: the tab right-click menu
// ("Tab menu"), the downloads panel ("Downloads") and the extensions panel ("Extensions and MultiTool").
// They run Firefox's own tab, download and extension functions underneath.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
  HexlineFolders: "resource:///modules/hexline/HexlineFolders.sys.mjs",
  HexlineWorkspaces: "resource:///modules/hexline/HexlineWorkspaces.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const LIBRARY_URL = "chrome://browser/content/hexline/library.html";
const UBLOCK_ID = "uBlock0@raymondhill.net";
const DARK_READER_ID = "addon@darkreader.org";

const ICONS = {
  reload: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  copy: "M8 8h12v12H8zM4 16V4h12",
  pin: "M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  mute: "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6",
  vol: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7",
  split: "M4 5h16v14H4zM12 5v14",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  link: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  x: "M18 6 6 18M6 6l12 12",
  chevR: "M9 6l6 6-6 6",
  back: "M15 18l-6-6 6-6",
  plus: "M12 5v14M5 12h14",
  pause: "M8 5v14M16 5v14",
  play: "M7 4v16l13-8z",
  trash: "M5 7h14M10 11v6M14 11v6M7 7l1 12h8l1-12M9.5 7V4.5h5V7",
  hex: "M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z",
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

function makePanel(document, id, label) {
  let panel = document.createXULElement("panel");
  panel.id = id;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", label);
  panel.setAttribute("noautofocus", "true");
  let body = html(document, "div", { class: "hexline-pop" });
  panel.append(body);
  document.getElementById("mainPopupSet").append(panel);
  // Up and down move between the panel's buttons.
  panel.addEventListener("keydown", e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") {
      return;
    }
    let items = [...body.querySelectorAll("button")];
    let i = items.indexOf(document.activeElement);
    items[e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length]?.focus();
    e.preventDefault();
  });
  return { panel, body };
}

function size(bytes) {
  if (!bytes) {
    return "0 B";
  }
  let units = ["B", "KB", "MB", "GB"];
  let i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i > 1 ? 1 : 0).replace(/\.0$/, "")} ${units[i]}`;
}

// File-type tile colours, as in the design (PDF red, programs violet, documents blue, blocked amber).
function fileType(name, blocked) {
  let ext = (name.match(/\.([a-z0-9]{1,4})$/i)?.[1] ?? "").toUpperCase();
  if (blocked) {
    return { ext: ext || "FILE", c: "#f2b546", bg: "rgba(242,181,70,0.14)" };
  }
  let map = {
    PDF: ["#ff6b6b", "rgba(255,107,107,0.14)"],
    EXE: ["#a994ff", "#1e1838"],
    MSI: ["#a994ff", "#1e1838"],
    DOC: ["#5b9cf0", "rgba(91,156,240,0.14)"],
    DOCX: ["#5b9cf0", "rgba(91,156,240,0.14)"],
    XLSX: ["#4fd18b", "rgba(79,209,139,0.12)"],
    CSV: ["#4fd18b", "rgba(79,209,139,0.12)"],
    PNG: ["#4fd18b", "rgba(79,209,139,0.12)"],
    JPG: ["#4fd18b", "rgba(79,209,139,0.12)"],
    ZIP: ["#f2b546", "rgba(242,181,70,0.14)"],
  };
  let [c, bg] = map[ext] ?? ["#9a9aa4", "#1e1e23"];
  return { ext: (ext === "DOCX" ? "DOC" : ext) || "FILE", c, bg };
}

export const HexlinePopovers = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlinePopovers) {
      return;
    }
    window.__hexlinePopovers = {
      tabMenu: new TabMenu(window),
      downloads: new DownloadsPopover(window),
      extensions: new ExtensionsPopover(window),
    };
    // Permission prompts: the design's buttons have no underlined access keys.
    // The buttons inherit their access keys from these attributes on each notification.
    window.document.getElementById("notification-popup")?.addEventListener("popupshowing", e => {
      for (let n of e.currentTarget.querySelectorAll("popupnotification")) {
        n.removeAttribute("buttonaccesskey");
        n.removeAttribute("secondarybuttonaccesskey");
        for (let button of n.querySelectorAll(".panel-footer > moz-button")) {
          button.removeAttribute("accesskey");
          button.accessKey = null;
        }
      }
    });
  },
};

// ---------- Tab right-click menu ----------

class TabMenu {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    ({ panel: this.panel, body: this.body } = makePanel(this.document, "hexline-tab-menu", "Tab"));
    this.body.classList.add("hexline-tab-menu");
    // Firefox's tab menu is asked for first; it stays closed and this one opens at the same spot.
    this.document.getElementById("tabContextMenu")?.addEventListener(
      "popupshowing",
      e => {
        if (e.target.id !== "tabContextMenu") {
          return;
        }
        let tab = e.target.triggerNode?.closest?.("tab.tabbrowser-tab");
        if (!tab) {
          return;
        }
        e.preventDefault();
        let { screenX, screenY } = this.window.__hexlineLastContextPoint ?? {};
        this.open(tab, screenX, screenY);
      },
      true
    );
    window.addEventListener(
      "contextmenu",
      e => (window.__hexlineLastContextPoint = { screenX: e.screenX, screenY: e.screenY }),
      true
    );
  }

  item(icon, label, keys, action, { sub = false } = {}) {
    let doc = this.document;
    return html(
      doc,
      "button",
      { class: "hexline-mi", role: "menuitem", onclick: action, "aria-haspopup": sub ? "menu" : null },
      icon ? svg(doc, icon, 15) : html(doc, "span", { class: "hexline-mi-spacer" }),
      html(doc, "span", { class: "hexline-mi-label" }, label),
      sub ? svg(doc, ICONS.chevR, 12) : null,
      html(doc, "span", { class: "hexline-kbd-text" }, keys ?? "")
    );
  }

  sep() {
    return html(this.document, "div", { class: "hexline-sep", role: "separator" });
  }

  run(fn) {
    this.panel.hidePopup();
    try {
      fn();
    } catch (e) {
      console.error("Hexline tab menu", e);
    }
  }

  open(tab, x, y) {
    this.tab = tab;
    this.renderMain();
    if (x != null) {
      this.panel.openPopupAtScreen(x + 2, y + 2, true);
    } else {
      this.panel.openPopup(tab, "end_before", 4, 0);
    }
  }

  back(title) {
    let doc = this.document;
    return html(
      doc,
      "button",
      { class: "hexline-mi hexline-menu-back", role: "menuitem", onclick: () => this.renderMain() },
      svg(doc, ICONS.back, 15),
      html(doc, "span", { class: "hexline-mi-label" }, title)
    );
  }

  renderMain() {
    let w = this.window;
    let g = w.gBrowser;
    let tab = this.tab;
    let index = g.visibleTabs.indexOf(tab);
    let next = g.visibleTabs[index + 1];
    let url = tab.linkedBrowser.currentURI?.spec ?? "";
    let web = /^https?:/.test(url);
    let muted = tab.hasAttribute("muted");
    this.body.textContent = "";
    let items = [
      this.item(ICONS.reload, "Reload tab", "CTRL R", () => this.run(() => g.reloadTab(tab))),
      this.item(ICONS.copy, "Duplicate tab", "", () => this.run(() => (g.selectedTab = g.duplicateTab(tab)))),
      // Pin tab: a pinned row at the top of the workspace's list. Essentials: the tile grid (Firefox's pinned tabs).
      !tab.pinned && w.__hexlineTabList
        ? this.item(ICONS.pin, w.__hexlineTabList.isPinned(tab) ? "Unpin tab" : "Pin tab", "", () => this.run(() => w.__hexlineTabList.togglePin(tab)))
        : null,
      this.item(ICONS.star, tab.pinned ? "Remove from Essentials" : "Add to Essentials", "", () =>
        this.run(() => (tab.pinned ? g.unpinTab(tab) : g.pinTab(tab)))
      ),
      this.item(muted ? ICONS.vol : ICONS.mute, muted ? "Unmute tab" : "Mute tab", "CTRL M", () => this.run(() => tab.toggleMuteAudio())),
      this.sep(),
      // Pins can be split too (HexlinePins keeps them pinned everywhere else and pins them again afterwards).
      next && !tab.splitview && !next.splitview
        ? this.item(ICONS.split, "Split with next tab", "", () => this.run(() => g.addTabSplitView([tab, next])))
        : null,
      !tab.pinned ? this.item(ICONS.folder, tab.group ? "Folder" : "Add to folder", "", () => this.renderGroups(), { sub: true }) : null,
      // A folder's tabs are in every workspace.
      w.__hexlineWorkspaces && !tab.pinned && !tab.group ? this.item(null, "Move to workspace", "", () => this.renderWorkspaces(), { sub: true }) : null,
      web
        ? this.item(ICONS.link, "Copy link", "", () =>
            this.run(() => Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(url))
          )
        : null,
      this.sep(),
      this.item(ICONS.x, "Close tab", "CTRL W", () => this.run(() => g.removeTab(tab, { animate: true }))),
      this.item(null, "Close tabs below", "", () => this.run(() => g.removeTabsToTheEndFrom(tab))),
      this.item(null, "Reopen closed tab", "CTRL SHIFT T", () => this.run(() => w.undoCloseTab())),
    ];
    this.body.append(...items.filter(Boolean));
  }

  renderGroups() {
    let g = this.window.gBrowser;
    let tab = this.tab;
    this.body.textContent = "";
    // A new folder opens Firefox's create panel with the name field focused (a user-triggered group does).
    let user = g.TabMetrics.userTriggeredContext();
    let newFolder = this.item(null, "New folder", "", () => this.run(() => g.addTabGroup([tab], { metricsContext: user })));
    newFolder.firstChild.replaceWith(lazy.HexlineFolders.folderIcon(this.document, { kinds: ["add"] }));
    this.body.append(
      ...[
        this.back(tab.group ? "Folder" : "Add to folder"),
        this.sep(),
        newFolder,
        tab.group ? this.item(ICONS.x, "Remove from folder", "", () => this.run(() => g.ungroupTab(tab))) : null,
      ].filter(Boolean)
    );
    for (let group of g.tabGroups) {
      if (group === tab.group) {
        continue;
      }
      // Each folder with its folder icon, in its colour.
      let icon = lazy.HexlineFolders.folderIcon(this.document, { color: `var(--tab-group-${group.color}, ${group.color})` });
      let row = this.item(null, group.label || "Folder", "", () => this.run(() => g.moveTabToExistingGroup(tab, group)));
      row.firstChild.replaceWith(icon);
      this.body.append(row);
    }
  }

  renderWorkspaces() {
    let ws = this.window.__hexlineWorkspaces;
    let tab = this.tab;
    this.body.textContent = "";
    this.body.append(this.back("Move to workspace"), this.sep());
    for (let w of lazy.HexlineWorkspaces.list()) {
      let current = ws.tabWorkspace(tab) === w.id;
      let chip = html(this.document, "span", { class: "hexline-ws-chip" }, w.icon);
      chip.style.color = w.color;
      let row = this.item(null, w.name, current ? "HERE" : "", () =>
        this.run(() => {
          if (current) {
            return;
          }
          ws.setTabWorkspace(tab, w.id);
          if (tab.selected) {
            ws.switchTo(w.id, { keepSelection: true });
          } else {
            ws.apply();
          }
          ws.render();
        })
      );
      row.firstChild.replaceWith(chip);
      this.body.append(row);
    }
  }
}

// ---------- Downloads ----------

class DownloadsPopover {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    ({ panel: this.panel, body: this.body } = makePanel(this.document, "hexline-downloads", "Downloads"));
    this.body.classList.add("hexline-dl");
    // Firefox opens its downloads panel from the button and when a download starts; this one opens instead.
    let dp = window.DownloadsPanel;
    if (dp) {
      dp.showPanel = () => this.open();
      dp.hidePanel = () => this.panel.hidePopup();
    }
    this.panel.addEventListener("popuphidden", () => this.stopWatching());
  }

  async open() {
    let anchor = this.document.getElementById("downloads-button");
    if (!anchor || anchor.hidden) {
      anchor = this.document.getElementById("PanelUI-menu-button");
    }
    await this.watch();
    this.render();
    if (this.panel.state !== "open" && this.panel.state !== "showing") {
      this.panel.openPopup(anchor, "bottomright topright", 0, 2);
    }
  }

  async watch() {
    if (this.view) {
      return;
    }
    this.list = await lazy.Downloads.getList(lazy.Downloads.ALL);
    this.downloads = new Set();
    this.view = {
      onDownloadAdded: d => (this.downloads.add(d), this.scheduleRender()),
      onDownloadChanged: () => this.scheduleRender(),
      onDownloadRemoved: d => (this.downloads.delete(d), this.scheduleRender()),
    };
    await this.list.addView(this.view);
  }

  stopWatching() {
    if (this.view) {
      this.list?.removeView(this.view);
      this.view = null;
    }
  }

  scheduleRender() {
    if (this.pending) {
      return;
    }
    this.pending = true;
    this.window.requestAnimationFrame(() => {
      this.pending = false;
      this.render();
    });
  }

  meta(d) {
    let blocked = d.error?.becauseBlocked || d.hasBlockedData;
    if (blocked) {
      return [`Blocked: ${d.error?.becauseBlockedByReputationCheck ? "not commonly downloaded" : "may be unsafe"}`, true];
    }
    if (d.succeeded) {
      return [`${size(d.target.size || d.totalBytes)} · Done`, false];
    }
    if (d.canceled && !d.hasPartialData) {
      return ["Cancelled", false];
    }
    if (d.error) {
      return ["Failed", false];
    }
    if (d.stopped) {
      return [`Paused · ${size(d.currentBytes)} of ${size(d.totalBytes)}`, false];
    }
    let left = d.speed > 0 && d.totalBytes ? Math.max(1, Math.round((d.totalBytes - d.currentBytes) / d.speed)) : null;
    let time = left == null ? "" : left < 60 ? ` · ${left} s left` : ` · ${Math.round(left / 60)} min left`;
    return [`${size(d.currentBytes)} of ${size(d.totalBytes)}${time}`, false];
  }

  render() {
    let doc = this.document;
    let w = this.window;
    let items = [...(this.downloads ?? [])].sort((a, b) => b.startTime - a.startTime).slice(0, 6);
    this.body.textContent = "";
    this.body.append(
      html(
        doc,
        "div",
        { class: "hexline-pop-head" },
        html(doc, "span", { class: "hexline-pop-title" }, "Downloads"),
        html(
          doc,
          "button",
          {
            class: "hexline-pop-link",
            onclick: () => {
              this.panel.hidePopup();
              w.switchToTabHavingURI(`${LIBRARY_URL}?kind=downloads`, true, { ignoreQueryString: true });
            },
          },
          "Show all"
        )
      )
    );
    if (!items.length) {
      this.body.append(html(doc, "p", { class: "hexline-pop-empty" }, "Files you download show up here."));
      return;
    }
    for (let d of items) {
      let name = d.target?.path ? PathUtils.filename(d.target.path) : d.source.url.split("/").pop();
      let [meta, blocked] = this.meta(d);
      let type = fileType(name, blocked);
      let tile = html(doc, "span", { class: "hexline-dl-tile" }, type.ext);
      tile.style.color = type.c;
      tile.style.background = type.bg;
      let running = !d.stopped && !d.succeeded;
      let progress = running
        ? html(doc, "span", { class: "hexline-dl-progress" }, html(doc, "span", { style: `width: ${d.progress ?? 0}%` }))
        : null;
      let action;
      if (blocked) {
        action = ["Remove", ICONS.trash, () => d.manuallyRemoveData?.() ?? this.list.remove(d)];
      } else if (running) {
        action = ["Pause", ICONS.pause, () => d.cancel()];
      } else if (d.stopped && !d.succeeded && d.hasPartialData) {
        action = ["Resume", ICONS.play, () => d.start()];
      } else {
        action = ["Open folder", ICONS.folder, () => d.showContainingDirectory()];
      }
      this.body.append(
        html(
          doc,
          "div",
          {
            class: "hexline-dl-row",
            role: "listitem",
            ondblclick: () => d.succeeded && d.launch().catch(() => {}),
            onclick: e => {
              if (!e.target.closest("button") && d.succeeded) {
                this.panel.hidePopup();
                d.launch().catch(() => d.showContainingDirectory());
              }
            },
          },
          tile,
          html(
            doc,
            "span",
            { class: "hexline-dl-text" },
            html(doc, "span", { class: "hexline-dl-name" }, name),
            progress,
            html(doc, "span", { class: `hexline-dl-meta${blocked ? " blocked" : ""}` }, meta)
          ),
          html(doc, "button", { class: "hexline-ib", "aria-label": action[0], title: action[0], onclick: action[2] }, svg(doc, action[1], 14))
        )
      );
    }
  }
}

// ---------- Extensions ----------

class ExtensionsPopover {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    ({ panel: this.panel, body: this.body } = makePanel(this.document, "hexline-extensions", "Extensions"));
    this.body.classList.add("hexline-ext");
    // The toolbar's puzzle-piece button opens this panel instead of Firefox's.
    let ue = window.gUnifiedExtensions;
    if (ue) {
      ue.togglePanel = () => this.toggle();
    }
  }

  toggle() {
    if (this.panel.state === "open" || this.panel.state === "showing") {
      this.panel.hidePopup();
      return;
    }
    this.render().then(() => {
      let anchor = this.document.getElementById("unified-extensions-button");
      this.panel.openPopup(anchor, "bottomright topright", 0, 2);
    });
  }

  widgetId(addon) {
    let policy = WebExtensionPolicy.getByID(addon.id);
    return policy ? `${lazy.ExtensionParent.apiManager.global.makeWidgetId?.(addon.id) ?? addon.id.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}-browser-action` : null;
  }

  isPinned(widgetId) {
    let placement = widgetId && lazy.CustomizableUI.getPlacementOfWidget(widgetId);
    return placement?.area === lazy.CustomizableUI.AREA_NAVBAR;
  }

  sub(addon) {
    if (addon.id === DARK_READER_ID) {
      return Services.prefs.getBoolPref("hexline.forceDark.enabled", true) ? "Force dark pages · on" : "Force dark pages · off";
    }
    if (addon.id === "multitool@rosvold.dev") {
      return "Ad blocker, Clear my sins and more";
    }
    let text = (addon.description ?? "").split(/[.!]/)[0].trim();
    return text.length > 42 ? `${text.slice(0, 40)}…` : text || "Extension";
  }

  async render() {
    let doc = this.document;
    let w = this.window;
    // uBlock Origin isn't listed: it's the MultiTool's ad blocker.
    let addons = (await lazy.AddonManager.getAddonsByTypes(["extension"])).filter(a => a.isActive && a.id !== UBLOCK_ID && (!a.hidden || a.id === "multitool@rosvold.dev"));
    // Hexline's own first, then the built-ins, then the rest by name.
    let rank = a => (a.id === "multitool@rosvold.dev" ? 0 : a.id === DARK_READER_ID ? 1 : 2);
    addons.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    this.body.textContent = "";
    this.body.append(html(doc, "div", { class: "hexline-pop-head" }, html(doc, "span", { class: "hexline-pop-title" }, "Extensions")));
    for (let addon of addons) {
      let widgetId = this.widgetId(addon);
      let hasAction = widgetId && lazy.CustomizableUI.getWidget(widgetId)?.provider === lazy.CustomizableUI.PROVIDER_API;
      let pinned = hasAction && this.isPinned(widgetId);
      let tile = html(doc, "span", { class: "hexline-ext-tile" });
      if (addon.iconURL) {
        tile.append(html(doc, "img", { src: addon.iconURL, alt: "" }));
      } else {
        tile.append(svg(doc, ICONS.hex, 15));
      }
      let pin = hasAction
        ? html(
            doc,
            "button",
            {
              class: `hexline-ib hexline-ext-pin${pinned ? " on" : ""}`,
              "aria-pressed": String(pinned),
              "aria-label": pinned ? `Unpin ${addon.name} from the toolbar` : `Pin ${addon.name} to the toolbar`,
              title: pinned ? "Unpin from toolbar" : "Pin to toolbar",
              onclick: () => {
                w.gUnifiedExtensions.pinToToolbar(widgetId, !pinned);
                this.render();
              },
            },
            svg(doc, ICONS.pin, 13)
          )
        : null;
      this.body.append(
        html(
          doc,
          "div",
          {
            class: "hexline-ext-row",
            role: "button",
            tabindex: "0",
            onclick: e => {
              if (e.target.closest(".hexline-ext-pin")) {
                return;
              }
              this.panel.hidePopup();
              this.activate(addon);
            },
          },
          tile,
          html(
            doc,
            "span",
            { class: "hexline-ext-text" },
            html(doc, "span", { class: "hexline-ext-name" }, addon.id === DARK_READER_ID ? "Dark Reader" : addon.name),
            html(doc, "span", { class: "hexline-ext-sub" }, this.sub(addon))
          ),
          pin
        )
      );
    }
    this.body.append(
      html(
        doc,
        "div",
        { class: "hexline-ext-foot" },
        html(doc, "button", { class: "hexline-pop-link", onclick: () => (this.panel.hidePopup(), w.BrowserAddonUI.openAddonsMgr("addons://list/extension")) }, "Manage extensions"),
        html(doc, "button", { class: "hexline-pop-link muted", onclick: () => (this.panel.hidePopup(), w.BrowserAddonUI.openAddonsMgr("addons://discover/")) }, "Get more")
      )
    );
  }

  // A row opens the extension's own popup (its toolbar action); without one, its page in Add-ons.
  activate(addon) {
    let w = this.window;
    try {
      let extension = WebExtensionPolicy.getByID(addon.id)?.extension;
      let action = extension && lazy.ExtensionParent.apiManager.global.browserActionFor?.(extension);
      if (action) {
        action.triggerAction(w);
        return;
      }
    } catch (e) {
      console.error("Hexline extensions panel", e);
    }
    w.BrowserAddonUI.openAddonsMgr(`addons://detail/${encodeURIComponent(addon.id)}`);
  }
}
