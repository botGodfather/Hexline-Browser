/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's own window design (the Hexline Browser design canvas, HBWindow). chrome.css goes into every browser
// window before the first layout, after Firefox's own sheets so it wins ties. Once the window is up, the parts the
// design has that Firefox doesn't are added: the window title over the page and the sidebar's bottom bar.

const SHEET = "chrome://browser/content/hexline/chrome.css";

// Icon paths from the design (24 x 24, stroked).
export const ICONS = {
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.6-1.6L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .3 2.7L6.6 8.3 4 8 3 11l2 1v1.4l-2 1 1 3 2.6-.3 1.6 1.6L8 20.3l3 1 1-2h1.4l1 2 3-1-.3-2.7 1.6-1.6 2.7.3 1-3-2-1z",
  plus: "M12 5v14M5 12h14",
  split: "M4 5h16v14H4zM12 5v14",
};

// Firefox's sidebar launcher draws its own tool buttons (bookmarks, history, ...) inside its shadow root; the
// design's sidebar ends with Hexline's bottom bar instead.
const SIDEBAR_MAIN_CSS = `
  .buttons-wrapper, .tools-splitter, hr { display: none !important; }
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
      this.addWindowTitle(window);
      this.addSplitButton(window);
      this.addSidebarBottom(window);
      this.styleSidebarLauncher(window);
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
        onClick: () => window.PlacesCommandHook.showPlacesOrganizer("History"),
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
