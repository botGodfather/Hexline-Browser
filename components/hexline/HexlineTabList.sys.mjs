/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The design's tab list (HBWindow, "Tab sidebar"): Essentials are Firefox's pinned tabs (the grid); "pinned" tabs
// are a workspace's own pinned rows at the top of its list, with a pin at the end. Under them a hairline with
// "Clear", which closes the workspace's other tabs. Tab groups show how many tabs they hold.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: "resource:///modules/sessionstore/SessionStore.sys.mjs",
});

const PIN_KEY = "hexlinePinned";
const PIN_ATTR = "hexline-pinned";
const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const DOWN = "M12 5v14M6 13l6 6 6-6";

export const HexlineTabList = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineTabList) {
      return;
    }
    window.__hexlineTabList = new WindowTabList(window);
  },
};

class WindowTabList {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    let g = window.gBrowser;
    this.addSeparator();
    for (let tab of g.tabs) {
      this.restore(tab);
    }
    let update = () => this.update();
    for (let type of ["TabOpen", "TabClose", "TabShow", "TabHide", "TabPinned", "TabUnpinned", "TabMove", "TabGrouped", "TabUngrouped", "TabGroupCreate", "TabGroupRemoved", "TabGroupCollapse", "TabGroupExpand"]) {
      g.tabContainer.addEventListener(type, () => window.requestAnimationFrame(update));
    }
    // Dragging a tab in among the pinned rows pins it; dragging a pinned row down among the tabs lets it go. That
    // keeps what you see (pinned rows first) the same as the tab order.
    g.tabContainer.addEventListener("TabMove", e => this.onTabMove(e.target));
    g.tabContainer.addEventListener("SSTabRestoring", e => {
      this.restore(e.target);
      update();
    });
    // Workspaces switch by hiding and showing tabs; that fires TabShow / TabHide above.
    this.update();
  }

  restore(tab) {
    let pinned = false;
    try {
      pinned = lazy.SessionStore.getCustomTabValue(tab, PIN_KEY) === "1";
    } catch {}
    tab.toggleAttribute(PIN_ATTR, pinned && !tab.pinned);
  }

  isPinned(tab) {
    return tab.hasAttribute(PIN_ATTR);
  }

  // Pin a tab to the top of its workspace's list, or let it go again.
  togglePin(tab) {
    let g = this.window.gBrowser;
    let pin = !this.isPinned(tab);
    if (pin) {
      if (tab.pinned) {
        g.unpinTab(tab);
      }
      if (tab.group) {
        g.ungroupTab(tab);
      }
    }
    // Pinning: to the end of the pinned rows. Unpinning: to just after them, the top of the ordinary tabs. Either way
    // the tab order matches what you see (pinned rows first).
    let pinnedRows = g.tabs.filter(t => !t.pinned && this.isPinned(t) && t !== tab).length;
    this._moving = true;
    try {
      g.moveTabTo(tab, { tabIndex: g.pinnedTabCount + pinnedRows });
    } finally {
      this._moving = false;
    }
    tab.toggleAttribute(PIN_ATTR, pin);
    try {
      lazy.SessionStore.setCustomTabValue(tab, PIN_KEY, pin ? "1" : "");
    } catch {}
    this.update();
  }

  onTabMove(tab) {
    if (tab.pinned || this._moving) {
      return;
    }
    let g = this.window.gBrowser;
    let rows = g.tabs.filter(t => !t.pinned && !t.closing);
    let i = rows.indexOf(tab);
    let pinnedBefore = rows.slice(0, i).every(t => this.isPinned(t));
    let pinnedAfter = rows.slice(i + 1).some(t => this.isPinned(t));
    if (!this.isPinned(tab) && pinnedAfter) {
      // Landed above a pinned row: it joins them.
      this.setPinned(tab, true);
    } else if (this.isPinned(tab) && !pinnedBefore) {
      // Landed below an ordinary tab: it is an ordinary tab again.
      this.setPinned(tab, false);
    }
  }

  setPinned(tab, pin) {
    tab.toggleAttribute(PIN_ATTR, pin);
    try {
      lazy.SessionStore.setCustomTabValue(tab, PIN_KEY, pin ? "1" : "");
    } catch {}
    this.update();
  }

  // "Clear": close this workspace's tabs that aren't Essentials or pinned rows.
  clear() {
    let g = this.window.gBrowser;
    let tabs = g.visibleTabs.filter(t => !t.pinned && !this.isPinned(t) && !t.closing);
    if (tabs.length) {
      g.removeTabs(tabs);
    }
  }

  addSeparator() {
    let doc = this.document;
    let periphery = doc.getElementById("tabbrowser-arrowscrollbox-periphery");
    if (!periphery || doc.getElementById("hexline-pin-sep")) {
      return;
    }
    let icon = doc.createElementNS(SVG, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("class", "hexline-ic");
    let path = doc.createElementNS(SVG, "path");
    path.setAttribute("d", DOWN);
    icon.append(path);
    let line = doc.createElementNS(XHTML, "span");
    line.className = "hexline-pin-line";
    let clear = doc.createElementNS(XHTML, "button");
    clear.className = "hexline-pin-clear";
    clear.title = "Close the tabs below";
    clear.append(icon, "Clear");
    clear.addEventListener("click", () => this.clear());
    this.separator = doc.createElementNS(XHTML, "div");
    this.separator.id = "hexline-pin-sep";
    this.separator.append(line, clear);
    periphery.prepend(this.separator);
  }

  update() {
    let g = this.window.gBrowser;
    let doc = this.document;
    // Firefox pinning a tab (Essentials) wins over a pinned row.
    for (let tab of g.tabs) {
      if (tab.pinned && this.isPinned(tab)) {
        tab.removeAttribute(PIN_ATTR);
      }
    }
    doc.documentElement.toggleAttribute("hexline-has-pins", g.visibleTabs.some(t => !t.pinned && this.isPinned(t)));
    for (let group of doc.querySelectorAll("tab-group")) {
      let n = group.tabs?.length ?? 0;
      group.querySelector(".tab-group-label-container")?.setAttribute("hexline-count", `${n} tab${n === 1 ? "" : "s"}`);
    }
  }
}
