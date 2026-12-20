/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's own window design (the Hexline Browser design canvas, HBWindow). chrome.css goes into every browser
// window before the first layout, after Firefox's own sheets so it wins ties. Once the window is up, the parts the
// design has that Firefox doesn't are added: the window title over the page and the sidebar's bottom bar.

const SHEET = "chrome://browser/content/hexline/chrome.css";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  HexlineFolders: "resource:///modules/hexline/HexlineFolders.sys.mjs",
  HexlineGlance: "resource:///modules/hexline/HexlineGlance.sys.mjs",
  HexlineMenu: "resource:///modules/hexline/HexlineMenu.sys.mjs",
  HexlineSelection: "resource:///modules/hexline/HexlineSelection.sys.mjs",
  HexlineSiteInfo: "resource:///modules/hexline/HexlineSiteInfo.sys.mjs",
  HexlineSwitcher: "resource:///modules/hexline/HexlineSwitcher.sys.mjs",
  HexlinePanels: "resource:///modules/hexline/HexlinePanels.sys.mjs",
  HexlinePins: "resource:///modules/hexline/HexlinePins.sys.mjs",
  HexlinePopovers: "resource:///modules/hexline/HexlinePopovers.sys.mjs",
  HexlineShortcuts: "resource:///modules/hexline/HexlineShortcuts.sys.mjs",
  HexlineTabList: "resource:///modules/hexline/HexlineTabList.sys.mjs",
  HexlineWorkspaces: "resource:///modules/hexline/HexlineWorkspaces.sys.mjs",
});

// Icon paths from the design (24 x 24, stroked).
export const ICONS = {
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.6-1.6L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .3 2.7L6.6 8.3 4 8 3 11l2 1v1.4l-2 1 1 3 2.6-.3 1.6 1.6L8 20.3l3 1 1-2h1.4l1 2 3-1-.3-2.7 1.6-1.6 2.7.3 1-3-2-1z",
  plus: "M12 5v14M5 12h14",
  split: "M4 5h16v14H4zM12 5v14",
  side: "M4 5h16v14H4zM9 5v14",
  lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
};

const COMPACT_PREF = "hexline.compact";
// The tab sidebar's width (design: 252px), set by dragging its edge. Everything sized from --hx-side-w follows.
const WIDTH_PREF = "hexline.sidebar.width";
export const SIDEBAR_WIDTH = { min: 200, max: 480, default: 252 };

export function clampSidebarWidth(px) {
  let n = Math.round(Number(px));
  if (!Number.isFinite(n)) {
    return SIDEBAR_WIDTH.default;
  }
  return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, n));
}
const LIBRARY_URL = "chrome://browser/content/hexline/library.html";

// Firefox's sidebar launcher draws its own tool buttons (bookmarks, history, ...) inside its shadow root; the
// design's sidebar ends with Hexline's bottom bar instead.
const SIDEBAR_MAIN_CSS = `
  .buttons-wrapper, .tools-splitter, #sidebar-tools-and-extensions-splitter, hr { display: none !important; }
  .wrapper { padding: 0 !important; gap: 0 !important; }
`;

function svgIcon(document, d) {
  let svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  let path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function html(document, tag, attrs = {}, ...children) {
  let el = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (k === "class") {
      el.className = v;
    } else if (k.startsWith("on")) {
      el.addEventListener(k.slice(2), v);
    } else {
      el.setAttribute(k, v);
    }
  }
  el.append(...children);
  return el;
}

function iconButton(document, { id, label, icon, onClick }) {
  let button = document.createElementNS("http://www.w3.org/1999/xhtml", "button");
  button.className = "hexline-ib";
  if (id) {
    button.id = id;
  }
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  button.append(svgIcon(document, icon));
  button.addEventListener("click", onClick);
  return button;
}

export const HexlineChrome = {
  beforeLayout(window) {
    try {
      window.windowUtils.loadSheetUsingURIString(SHEET, window.windowUtils.AUTHOR_SHEET);
    } catch (e) {
      console.error("Hexline chrome stylesheet failed to load", e);
    }
    window.document.documentElement.setAttribute("hexline", "true");
  },

  onWindowReady(window) {
    try {
      // Hexline's own pages show an empty address field, like the new tab page.
      if (Array.isArray(window.gInitialPages) && !window.gInitialPages.includes(LIBRARY_URL)) {
        window.gInitialPages.push(LIBRARY_URL);
      }
      this.addWindowTitle(window);
      this.addSplitButton(window);
      this.addSidebarBottom(window);
      this.styleSidebarLauncher(window);
      this.setUpCompactMode(window);
      this.setUpSidebarWidth(window);
      this.usePrivateNewTab(window);
      this.moveNotificationBars(window);
    } catch (e) {
      console.error("Hexline window setup failed", e);
    }
    // Workspaces use the sidebar bottom bar made above.
    try {
      lazy.HexlineWorkspaces.onWindowReady(window);
      lazy.HexlinePins.onWindowReady(window);
      lazy.HexlinePanels.onWindowReady(window);
      lazy.HexlineGlance.onWindowReady(window);
      lazy.HexlineMenu.onWindowReady(window);
      lazy.HexlineSiteInfo.onWindowReady(window);
      lazy.HexlineSelection.onWindowReady(window);
      lazy.HexlineSwitcher.onWindowReady(window);
      lazy.HexlinePopovers.onWindowReady(window);
      lazy.HexlineTabList.onWindowReady(window);
      lazy.HexlineFolders.onWindowReady(window);
      lazy.HexlineShortcuts.onWindowReady(window);
    } catch (e) {
      console.error("Hexline window setup failed", e);
    }
  },

  // The page title over the page, at the start of the top bar.
  addWindowTitle(window) {
    let { document, gBrowser } = window;
    let target = document.getElementById("nav-bar-customization-target");
    if (!target || document.getElementById("hexline-window-title")) {
      return;
    }
    let title = document.createXULElement("label");
    title.id = "hexline-window-title";
    title.setAttribute("crop", "end");
    let update = () => {
      let tab = gBrowser.selectedTab;
      let browser = tab.linkedBrowser;
      let label = tab.label;
      let url = browser?.currentURI?.spec ?? "";
      // Hexline pages and new tabs show just their name; web pages add the browser's name, like the design.
      let own = /^(about|chrome|hexline):/.test(url) || url === window.BROWSER_NEW_TAB_URL;
      title.value = own ? label : `${label} — Hexline Browser`;
    };
    update();
    gBrowser.tabContainer.addEventListener("TabSelect", update);
    gBrowser.tabContainer.addEventListener("TabAttrModified", e => {
      if (e.target === gBrowser.selectedTab) {
        update();
      }
    });
    target.append(title);
  },

  // Private windows open on Firefox's about:privatebrowsing; Hexline's new tab page has its own private version,
  // so that page is swapped for it whenever it loads in a private window.
  usePrivateNewTab(window) {
    let { gBrowser } = window;
    if (window.document.documentElement.getAttribute("privatebrowsingmode") !== "temporary") {
      return;
    }
    let swap = browser => {
      let url = window.BROWSER_NEW_TAB_URL;
      if (url && url !== "about:privatebrowsing" && browser.currentURI?.spec === "about:privatebrowsing") {
        browser.fixupAndLoadURIString(url, {
          triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        });
      }
    };
    gBrowser.addTabsProgressListener({
      onLocationChange: browser => swap(browser),
    });
    for (let tab of gBrowser.tabs) {
      swap(tab.linkedBrowser);
    }
  },

  // Split view (Firefox's own), in the top bar before Extensions.
  addSplitButton(window) {
    let { document } = window;
    let target = document.getElementById("nav-bar-customization-target");
    if (!target || document.getElementById("hexline-split-button")) {
      return;
    }
    let button = document.createXULElement("toolbarbutton");
    button.id = "hexline-split-button";
    button.className = "toolbarbutton-1 chromeclass-toolbar-additional";
    button.setAttribute("tooltiptext", "Split view");
    button.setAttribute("aria-label", "Split view");
    button.addEventListener("command", () => {
      if (window.gBrowser.selectedTab.splitview) {
        window.BrowserCommands.separateTabSplitView();
      } else {
        window.BrowserCommands.addTabSplitView();
      }
    });
    target.append(button);
  },

  // Bottom of the sidebar: library and settings (workspace buttons come with workspaces).
  addSidebarBottom(window) {
    let { document } = window;
    let sidebarMain = document.querySelector("sidebar-main");
    if (!sidebarMain || document.getElementById("hexline-sidebar-bottom")) {
      return;
    }
    let bar = document.createXULElement("hbox");
    bar.id = "hexline-sidebar-bottom";
    bar.setAttribute("slot", "tabstrip");
    let spacer = document.createXULElement("spacer");
    spacer.className = "hexline-spacer";
    bar.append(
      spacer,
      iconButton(document, {
        id: "hexline-library-button",
        label: "Library",
        icon: ICONS.book,
        onClick: () => window.switchToTabHavingURI(LIBRARY_URL, true, { ignoreQueryString: true }),
      }),
      iconButton(document, {
        id: "hexline-settings-button",
        label: "Settings",
        icon: ICONS.gear,
        onClick: () => window.openPreferences(),
      })
    );
    sidebarMain.append(bar);
  },

  // Compact mode (design: HBWindow compact): sidebar and top bar hidden, the page inset 8px all round, a floating
  // address pill at the top, and the sidebar sliding in from the left edge. The sidebar header's first button
  // turns it on; the pill's button turns it off. hexline.compact keeps the choice.
  setUpCompactMode(window) {
    let { document, gBrowser, gURLBar } = window;
    let root = document.documentElement;
    let browserBox = document.getElementById("browser");
    if (!browserBox || document.getElementById("hexline-compact-pill")) {
      return;
    }
    let host = html(document, "span", { class: "hexline-pill-host" });
    let siteIcon = svgIcon(document, ICONS.lock);
    let exit = iconButton(document, {
      label: "Show sidebar",
      icon: ICONS.side,
      onClick: () => Services.prefs.setBoolPref(COMPACT_PREF, false),
    });
    let address = html(
      document,
      "button",
      { class: "hexline-pill-address", "aria-label": "Address", onclick: () => this.openCompactAddress(window) },
      siteIcon,
      host
    );
    let pill = html(document, "div", { id: "hexline-compact-pill" }, address, html(document, "span", { class: "hexline-pill-divider" }), exit);
    let edge = html(document, "div", { id: "hexline-compact-edge", "aria-hidden": "true" }, html(document, "span"));
    browserBox.append(pill, edge);

    let update = () => {
      let uri = gBrowser.currentURI;
      let secure = uri?.schemeIs("https");
      let initial = window.isInitialPage?.(uri) ?? false;
      host.textContent = initial || !uri?.asciiHost ? "Search or enter address" : uri.asciiHost.replace(/^www\./, "");
      siteIcon.firstChild.setAttribute("d", secure ? ICONS.lock : ICONS.search);
      siteIcon.classList.toggle("secure", !!secure);
    };
    gBrowser.addProgressListener({
      onLocationChange: () => update(),
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    });
    gBrowser.tabContainer.addEventListener("TabSelect", update);

    let sidebar = document.getElementById("sidebar-container");
    let peekTimer = 0;
    edge.addEventListener("mouseenter", () => root.setAttribute("hexline-peek", "true"));
    sidebar?.addEventListener("mouseleave", () => {
      window.clearTimeout(peekTimer);
      peekTimer = window.setTimeout(() => root.removeAttribute("hexline-peek"), 300);
    });
    sidebar?.addEventListener("mouseenter", () => window.clearTimeout(peekTimer));

    // The address field leaves address mode when it loses focus.
    gURLBar.inputField?.addEventListener("blur", () => root.removeAttribute("hexline-compact-url"));

    // The sidebar header's first button: compact mode instead of Firefox's sidebar collapse.
    document.getElementById("sidebar-button")?.addEventListener(
      "command",
      e => {
        e.stopImmediatePropagation();
        e.preventDefault();
        Services.prefs.setBoolPref(COMPACT_PREF, true);
      },
      true
    );

    // Hexline's sidebar is never Firefox's collapsed icon strip: the layout (address field, header, tabs) assumes
    // it's expanded. A saved session or sidebar.backupState from a profile that had it collapsed (as Firefox 162
    // restores it) would otherwise show an empty sidebar, so it's expanded again whenever compact mode is off.
    let expand = () => {
      let state = window.SidebarController?._state;
      if (!root.hasAttribute("hexline-compact") && state && !state.launcherExpanded) {
        state.launcherExpanded = true;
      }
    };
    if (sidebar) {
      new window.MutationObserver(expand).observe(sidebar, { attributes: true, attributeFilter: ["sidebar-launcher-expanded"] });
    }

    let apply = () => {
      let on = Services.prefs.getBoolPref(COMPACT_PREF, false);
      root.toggleAttribute("hexline-compact", on);
      root.removeAttribute("hexline-peek");
      root.removeAttribute("hexline-compact-url");
      update();
      expand();
    };
    apply();
    Services.prefs.addObserver(COMPACT_PREF, apply);
    window.addEventListener("unload", () => Services.prefs.removeObserver(COMPACT_PREF, apply), { once: true });
  },

  // Dragging the sidebar's edge (Firefox's launcher splitter) sets its width. Firefox's own drag would set a width on
  // the launcher that chrome.css overrides (the top bar is laid out from the same width), so Hexline drives it
  // instead: --hx-side-w on the window, from hexline.sidebar.width, live while dragging and saved on release for every
  // window. The pointer is captured so the drag keeps going over the page. Double-click resets it. Not in compact mode.
  setUpSidebarWidth(window) {
    let doc = window.document;
    let root = doc.documentElement;
    let saved = () => {
      try {
        return clampSidebarWidth(Services.prefs.getIntPref(WIDTH_PREF, SIDEBAR_WIDTH.default));
      } catch {
        return SIDEBAR_WIDTH.default;
      }
    };
    // The width used: the chosen one, but the sidebar and Firefox's panel beside it (bookmarks, history; #sidebar-box)
    // never take more than 40% of a small window (the pref keeps the choice).
    let panelBox = doc.getElementById("sidebar-box");
    let panelWidth = () => (panelBox && !panelBox.hidden ? panelBox.getBoundingClientRect().width : 0);
    let fit = px =>
      Math.min(
        clampSidebarWidth(px),
        Math.max(SIDEBAR_WIDTH.min, Math.floor(window.innerWidth * 0.4 - panelWidth()))
      );
    let current = saved();
    let apply = (px = saved()) => {
      current = clampSidebarWidth(px);
      root.style.setProperty("--hx-side-w", `${fit(current)}px`);
    };
    apply();
    let observer = () => apply();
    Services.prefs.addObserver(WIDTH_PREF, observer);
    let onResize = () => apply(current);
    window.addEventListener("resize", onResize);
    // The panel opening, closing or being resized changes the room left.
    let panelObserver = panelBox ? new window.ResizeObserver(() => apply(current)) : null;
    panelObserver?.observe(panelBox);
    window.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver(WIDTH_PREF, observer);
        window.removeEventListener("resize", onResize);
        panelObserver?.disconnect();
      },
      { once: true }
    );
    let isSplitter = e => e.target?.id === "sidebar-launcher-splitter";
    window.addEventListener(
      "pointerdown",
      e => {
        if (!isSplitter(e) || e.button !== 0 || root.hasAttribute("hexline-compact")) {
          return;
        }
        // Instead of Firefox's splitter drag (preventing pointerdown also holds back its mousedown).
        e.preventDefault();
        e.stopPropagation();
        let splitter = e.target;
        let side = doc.querySelector("sidebar-main");
        let start = side?.getBoundingClientRect().width || SIDEBAR_WIDTH.default;
        let x0 = e.screenX;
        // The edge is on the sidebar's far side: dragging away from the sidebar widens it, whichever side it is on.
        let sideBox = side?.getBoundingClientRect();
        let edge = splitter.getBoundingClientRect();
        let sign = sideBox && edge.left + edge.width / 2 < sideBox.left + sideBox.width / 2 ? -1 : 1;
        let width = clampSidebarWidth(start);
        let move = ev => {
          width = clampSidebarWidth(start + sign * (ev.screenX - x0));
          apply(width);
        };
        let ended = false;
        let done = ev => {
          if (ended) {
            return;
          }
          ended = true;
          if (ev.type === "pointerup") {
            move(ev);
          }
          splitter.removeEventListener("pointermove", move);
          splitter.removeEventListener("pointerup", done);
          splitter.removeEventListener("pointercancel", done);
          splitter.removeEventListener("lostpointercapture", done);
          root.removeAttribute("hexline-resizing");
          if (width !== Services.prefs.getIntPref(WIDTH_PREF, SIDEBAR_WIDTH.default)) {
            Services.prefs.setIntPref(WIDTH_PREF, width);
          }
        };
        try {
          splitter.setPointerCapture(e.pointerId);
        } catch {}
        splitter.addEventListener("pointermove", move);
        splitter.addEventListener("pointerup", done);
        splitter.addEventListener("pointercancel", done);
        splitter.addEventListener("lostpointercapture", done);
        root.setAttribute("hexline-resizing", "true");
      },
      true
    );
    window.addEventListener(
      "dblclick",
      e => {
        if (isSplitter(e) && !root.hasAttribute("hexline-compact")) {
          e.preventDefault();
          e.stopPropagation();
          Services.prefs.setIntPref(WIDTH_PREF, SIDEBAR_WIDTH.default);
        }
      },
      true
    );
  },

  // Firefox's window-wide notification bars ("Open previous tabs?" and the like) live in a toolbar under the top bar,
  // which spans the whole window and covers the sidebar. They go at the top of the page card instead.
  moveNotificationBars(window) {
    let doc = window.document;
    let bars = doc.getElementById("notifications-toolbar");
    let card = doc.getElementById("tabbrowser-tabbox");
    if (bars && card && bars.parentNode !== card) {
      card.prepend(bars);
    }
  },

  openCompactAddress(window) {
    window.document.documentElement.setAttribute("hexline-compact-url", "true");
    window.gURLBar.select();
  },

  styleSidebarLauncher(window) {
    let sidebarMain = window.document.querySelector("sidebar-main");
    let apply = () => {
      let root = sidebarMain?.shadowRoot;
      if (!root || root.__hexline) {
        return !!root;
      }
      let sheet = new window.CSSStyleSheet();
      sheet.replaceSync(SIDEBAR_MAIN_CSS);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      root.__hexline = true;
      return true;
    };
    if (!apply()) {
      window.setTimeout(apply, 500);
    }
  },
};
