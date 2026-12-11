/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pinned tabs shared by every window. Firefox pins belong to one window; Hexline keeps one ordered list in the pref
// hexline.pins (JSON [{ url, title, icon }]) and mirrors it into every normal window as real pinned tabs: pin, unpin
// or drag a pin in one window and every other window follows. New windows get the pins unloaded (they load when
// clicked). A pin is known by the URL it was pinned with (tab value hexlinePinUrl), not where it has navigated since.
// Private windows have no pins and never touch the list. On first run the list is seeded from the pinned tabs of
// the most recently used window; after that the list wins over whatever session restore brings back. Closing a pin
// (close button, Ctrl+W, middle click) only unloads it in that window, back at its pinned URL; only Unpin removes it.
// A pin can go into a split view (Hexline's split button, "Split with next tab"): Firefox only splits unpinned tabs,
// so it is unpinned for the split, but it stays in the list (other windows keep it) and remembers it was a pin (tab
// value hexlineSplitPin, kept by session store). While it is in the split it stands in for the pin in its window;
// when the split is undone (or the tab is closed) it is a pin again, in its place in the list.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  E10SUtils: "resource://gre/modules/E10SUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

const PREF = "hexline.pins";
const TAB_KEY = "hexlinePinUrl";
const SPLIT_KEY = "hexlineSplitPin";
const LOCAL_ICON = /^(chrome|about|resource|data):/;
const CHROME_ICON = /^(page-icon|cached-favicon):/;

// Normal windows set up by onWindowReady.
const windows = new Set();
// Tabs dropped here from another window: reconcile keeps them over this window's own copy of the same pin.
const adopted = new WeakSet();
let initialized = false;
let ready = false;
// The list as last applied, to tell a pin removed from the list (closed or unpinned everywhere) from a stray pin
// the list never had (unpinned into the window's workspace).
let lastList = [];
// Start-up restore is done but the window to seed from (the most recently used) is not set up yet.
let pendingSeed = null;

// An empty pref means the list was never seeded: nothing is mirrored (and no restored pins are touched) until it is.
function seeded() {
  return !!Services.prefs.getStringPref(PREF, "");
}

function isPrivate(window) {
  return lazy.PrivateBrowsingUtils.isWindowPrivate(window);
}

function pinnedTabs(window) {
  return window.gBrowser.tabs.filter(t => t.pinned && !t.closing);
}

function storedPinUrl(tab) {
  try {
    return lazy.SessionStore.getCustomTabValue(tab, TAB_KEY) || "";
  } catch {
    return "";
  }
}

const BLANK = new Set(["", "about:blank"]);

// The page a tab is on, or is about to be on: a restored or still-loading tab shows about:blank as its currentURI
// until the first load commits, but its session history (or the URL being loaded) already has the real page.
// Empty when the tab really is blank.
function liveUrl(tab) {
  let browser = tab.linkedBrowser;
  try {
    let state = JSON.parse(lazy.SessionStore.getTabState(tab));
    let entry = state.entries?.[(state.index || state.entries.length) - 1];
    if (entry && !BLANK.has(entry.url)) {
      return entry.url;
    }
    if (state.userTypedValue && !BLANK.has(state.userTypedValue)) {
      return state.userTypedValue;
    }
  } catch {}
  let current = browser?.currentURI?.spec || "";
  if (!BLANK.has(current)) {
    return current;
  }
  let typed = browser?.userTypedValue || "";
  return BLANK.has(typed) ? "" : typed;
}

// A pin's identity: the URL it was pinned with, else where the tab is (or is going).
function pinUrl(tab) {
  return storedPinUrl(tab) || liveUrl(tab);
}

function setPinUrl(tab, url) {
  try {
    lazy.SessionStore.setCustomTabValue(tab, TAB_KEY, url);
  } catch {}
}

function clearPinUrl(tab) {
  try {
    lazy.SessionStore.deleteCustomTabValue(tab, TAB_KEY);
  } catch {}
}

// The pin a tab in a split view was, or "".
function splitPinUrl(tab) {
  try {
    return lazy.SessionStore.getCustomTabValue(tab, SPLIT_KEY) || "";
  } catch {
    return "";
  }
}

function setSplitPin(tab, url) {
  try {
    lazy.SessionStore.setCustomTabValue(tab, SPLIT_KEY, url);
  } catch {}
}

function clearSplitPin(tab) {
  try {
    lazy.SessionStore.deleteCustomTabValue(tab, SPLIT_KEY);
  } catch {}
}

function pinFor(tab, url = pinUrl(tab)) {
  let icon = tab.getAttribute("image") || "";
  if (icon && !LOCAL_ICON.test(icon) && !CHROME_ICON.test(icon)) {
    icon = `page-icon:${url}`;
  }
  return { url, title: tab.label || url, icon };
}

function sameList(a, b) {
  return a.length === b.length && a.every((p, i) => p.url === b[i].url);
}

function showIcon(gBrowser, tab, icon) {
  if (icon && LOCAL_ICON.test(icon)) {
    gBrowser.setIcon(tab, icon);
  } else if (icon && CHROME_ICON.test(icon)) {
    tab.setAttribute("image", icon);
  }
}

// A tab that stops being a pin joins the window's current workspace.
function joinWorkspace(window, tabs) {
  let ws = window.__hexlineWorkspaces;
  if (ws && !ws.isPrivate && tabs.length) {
    for (let tab of tabs) {
      ws.setTabWorkspace(tab, ws.current);
    }
    ws.apply();
  }
}

export const HexlinePins = {
  // True while Hexline itself pins, unpins or moves tabs to match the list: the tab event handlers ignore events then.
  isMirroring: false,

  list() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(PREF, ""));
      if (Array.isArray(list)) {
        return list.filter(p => p && typeof p.url === "string" && p.url);
      }
    } catch {}
    return [];
  },

  save(list) {
    Services.prefs.setStringPref(PREF, JSON.stringify(list));
  },

  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlinePins) {
      return;
    }
    this.init();
    window.__hexlinePins = true;
    let tc = window.gBrowser.tabContainer;
    if (isPrivate(window)) {
      // No pins here, and pinning is refused.
      let onPinned = e => window.gBrowser.unpinTab(e.target);
      tc.addEventListener("TabPinned", onPinned);
      // Firefox refuses a tab from a normal window here, but only after making a new tab and moving the dropped
      // tab's session values (its pin URL) onto it; refuse before any of that.
      let adoptTab = window.gBrowser.adoptTab;
      window.gBrowser.adoptTab = function (aTab, options) {
        return isPrivate(aTab.documentGlobal) ? adoptTab.call(this, aTab, options) : null;
      };
      window.addEventListener("unload", () => tc.removeEventListener("TabPinned", onPinned), { once: true });
      return;
    }
    windows.add(window);
    let restoring = false;
    let ignore = () => this.isMirroring || !ready || restoring || !seeded();
    let onPinned = e => !ignore() && this.onPinned(window, e.target);
    let onUnpinned = e => !ignore() && this.onUnpinned(window, e.target);
    let onMove = e => !ignore() && e.target.pinned && this.onMoved(window, e.target);
    // A pin can leave this window without gBrowser.removeTab: dragged to another window or "Move to New Window"
    // (adoptTab swaps it into the other window and closes it here). The list still has it, so it comes back here.
    // A pin in a split view leaves the same ways (dragging the split out, "Move to new window"); the new window takes
    // the split with its hexlineSplitPin, and this window gets its pin back.
    let onClose = e => {
      let tab = e.target;
      let adoptedBy = e.detail?.adoptedBy;
      let splitUrls = [splitPinUrl(tab), adoptedBy && splitPinUrl(adoptedBy)].filter(Boolean);
      if (
        (!tab.pinned && !splitUrls.length) ||
        this.isMirroring ||
        restoring ||
        !ready ||
        !seeded() ||
        window.closed ||
        Services.startup.shuttingDown
      ) {
        return;
      }
      // SessionStore may already have moved the pin URL to the adopting tab.
      let urls = [tab.pinned && pinUrl(tab), adoptedBy && storedPinUrl(adoptedBy), ...splitUrls];
      let list = this.list();
      if (urls.some(url => url && list.some(p => p.url === url))) {
        window.setTimeout(() => {
          if (!window.closed && windows.has(window)) {
            this.reconcile(window);
          }
        }, 0);
      }
    };
    let onRestoring = () => (restoring = true);
    let onRestored = () => {
      restoring = false;
      if (ready) {
        this.reconcile(window);
      }
    };
    tc.addEventListener("TabPinned", onPinned);
    tc.addEventListener("TabUnpinned", onUnpinned);
    tc.addEventListener("TabMove", onMove);
    tc.addEventListener("TabClose", onClose);
    this.keepPinsOnClose(window, () => restoring);
    this.adoptPins(window, ignore);
    this.splitPins(window, ignore);
    window.addEventListener("SSWindowRestoring", onRestoring);
    window.addEventListener("SSWindowRestored", onRestored);
    window.addEventListener(
      "unload",
      () => {
        windows.delete(window);
        tc.removeEventListener("TabPinned", onPinned);
        tc.removeEventListener("TabUnpinned", onUnpinned);
        tc.removeEventListener("TabMove", onMove);
        tc.removeEventListener("TabClose", onClose);
        window.removeEventListener("SSWindowRestoring", onRestoring);
        window.removeEventListener("SSWindowRestored", onRestored);
      },
      { once: true }
    );
    // Before start-up restore is done, the first reconcile happens once it is (init).
    if (ready && !seeded() && (!pendingSeed || pendingSeed === window || pendingSeed.closed)) {
      pendingSeed = null;
      this.seedFrom(window);
    } else if (ready) {
      this.reconcile(window);
    }
  },

  init() {
    if (initialized) {
      return;
    }
    initialized = true;
    Services.prefs.addObserver(PREF, () => {
      let list = this.list();
      let removed = new Set(lastList.map(p => p.url).filter(url => !list.some(p => p.url === url)));
      lastList = list;
      // Before start-up restore is done, init reconciles every window once it is.
      if (ready) {
        this.reconcileAll(removed);
      }
    });
    lazy.SessionStore.promiseAllWindowsRestored.then(() => {
      ready = true;
      if (!seeded()) {
        let top = lazy.BrowserWindowTracker.getTopWindow({ private: false });
        if (top && windows.has(top)) {
          this.seedFrom(top);
        } else {
          // Seeded when that window (or, without one, the first normal window) is set up.
          pendingSeed = top;
        }
        return;
      }
      lastList = this.list();
      this.reconcileAll();
    });
  },

  // First run: the list becomes the pinned tabs of this window (old per-window pins), then every window follows.
  seedFrom(window) {
    let list = [];
    for (let tab of pinnedTabs(window)) {
      // Never about:blank: a pin still loading is known by its session history (pinUrl); a really blank one is
      // not seeded.
      let url = pinUrl(tab);
      if (url && !list.some(p => p.url === url)) {
        setPinUrl(tab, url);
        list.push(pinFor(tab, url));
      }
    }
    lastList = list;
    // The pref observer reconciles every window.
    this.save(list);
  },

  reconcileAll(removed = new Set()) {
    for (let window of windows) {
      if (!window.closed) {
        this.reconcile(window, removed);
      }
    }
  },

  // Makes this window's pinned tabs exactly the list, in order. Idempotent: nothing happens when they already are.
  reconcile(window, removed = new Set()) {
    if (!seeded()) {
      return;
    }
    let { gBrowser } = window;
    let all = this.list();
    let wasMirroring = this.isMirroring;
    this.isMirroring = true;
    try {
      // Pins in a split view stand in for themselves here (no copy is made); out of the split, they are pins again.
      let held = new Set();
      for (let tab of gBrowser.tabs) {
        let url = splitPinUrl(tab);
        if (!url || tab.closing) {
          continue;
        }
        if (tab.pinned) {
          clearSplitPin(tab);
        } else if (!all.some(p => p.url === url)) {
          // Unpinned everywhere meanwhile: it stays an ordinary tab, and is no pin any more.
          clearSplitPin(tab);
          clearPinUrl(tab);
        } else if (tab.splitview) {
          held.add(url);
        } else {
          setPinUrl(tab, url);
          gBrowser.pinTab(tab);
          clearSplitPin(tab);
        }
      }
      let list = all.filter(p => !held.has(p.url));
      let pins = pinnedTabs(window);
      let free = pins.slice();
      // For each pin: a loaded tab wins over an unloaded copy, then a tab dropped here from another window wins over
      // this window's own copy.
      let rank = t => (t.linkedPanel ? 0 : adopted.has(t) ? 1 : 2);
      let tabs = list.map(pin => {
        let i = -1;
        free.forEach((t, j) => {
          if (pinUrl(t) === pin.url && (i < 0 || rank(t) < rank(free[i]))) {
            i = j;
          }
        });
        return i < 0 ? null : free.splice(i, 1)[0];
      });
      let matched = new Set(tabs.filter(Boolean).map(t => pinUrl(t)));
      if (!free.length && tabs.every((t, i) => t && t === pins[i])) {
        return;
      }
      // Pins not in the list (or a second copy of one): one unpinned everywhere, or an unloaded second copy, goes away
      // (kept as a normal tab if it was in use here); one the list never had (old per-window pins) becomes a normal tab
      // of the current workspace. Nothing in use is lost.
      let strays = [];
      for (let tab of free) {
        let url = pinUrl(tab);
        // Unpinned everywhere, or a second unloaded copy of a pin this window already has: nothing in it to keep.
        if (
          (removed.has(url) || matched.has(url) || held.has(url)) &&
          !tab.linkedPanel &&
          !tab.selected &&
          gBrowser.tabs.length > 1
        ) {
          gBrowser.removeTab(tab, { animate: false, skipPermitUnload: true });
          continue;
        }
        gBrowser.unpinTab(tab);
        clearPinUrl(tab);
        strays.push(tab);
      }
      joinWorkspace(window, strays);
      list.forEach((pin, i) => {
        let tab = tabs[i];
        if (!tab) {
          // Not addTab's pinned option: the lazy tab's session state (no "pinned") would unpin it again.
          tab = gBrowser.addTrustedTab(pin.url, {
            createLazyBrowser: true,
            lazyTabTitle: pin.title || pin.url,
            inBackground: true,
            skipAnimation: true,
          });
          setPinUrl(tab, pin.url);
          gBrowser.pinTab(tab);
          showIcon(gBrowser, tab, pin.icon);
        } else if (!storedPinUrl(tab)) {
          setPinUrl(tab, pin.url);
        }
        if (gBrowser.tabs.indexOf(tab) !== i) {
          gBrowser.moveTabTo(tab, { tabIndex: i });
        }
      });
    } catch (e) {
      console.error("Hexline pins: reconcile failed", e);
    } finally {
      this.isMirroring = wasMirroring;
    }
  },

  // Closing a pin only unloads it. Every close of a tab goes through gBrowser.removeTab (removeTabs, the close
  // button, middle click, a page calling window.close), so that is wrapped; closing a whole window does not call it.
  // Tabs that close as usual: unpinned ones, pins the list does not have, Hexline's own removals (isMirroring) and
  // anything during session restore or shutdown.
  keepPinsOnClose(window, isRestoring) {
    let { gBrowser } = window;
    let keeps = tab =>
      tab?.pinned &&
      !tab.closing &&
      !this.isMirroring &&
      !isRestoring() &&
      !window.closed &&
      windows.has(window) &&
      !Services.startup.shuttingDown &&
      seeded() &&
      this.list().some(p => p.url === pinUrl(tab));
    // A pin in a split view: closing it ends the split and it is a pin again, unloaded.
    let inSplit = tab =>
      tab &&
      !tab.pinned &&
      !tab.closing &&
      tab.splitview &&
      !this.isMirroring &&
      !isRestoring() &&
      !window.closed &&
      windows.has(window) &&
      !Services.startup.shuttingDown &&
      seeded() &&
      this.list().some(p => p.url === splitPinUrl(tab));
    let removeTab = gBrowser.removeTab;
    gBrowser.removeTab = function (tab, options = {}) {
      if (inSplit(tab)) {
        tab.splitview.unsplitTabs();
        HexlinePins.reconcile(window);
      }
      if (keeps(tab)) {
        HexlinePins.unloadPin(window, tab, options);
        return undefined;
      }
      return removeTab.call(this, tab, options);
    };
    // Firefox's Ctrl+W on a pin selects another tab and leaves the pin as it is; here it unloads the pin, like any
    // other close. Several selected tabs still go to Firefox (removeMultiSelectedTabs leaves pins out for keys).
    let commands = window.BrowserCommands;
    let closeTabOrWindow = commands.closeTabOrWindow;
    commands.closeTabOrWindow = function (event) {
      if (
        event &&
        (event.ctrlKey || event.metaKey || event.altKey) &&
        !gBrowser.multiSelectedTabsCount &&
        keeps(gBrowser.selectedTab)
      ) {
        gBrowser.removeTab(gBrowser.selectedTab, { animate: true });
        return;
      }
      closeTabOrWindow.call(this, event);
    };
  },

  // A tab dropped here from another window (drag, Move to New Window, moving several tabs) goes through adoptTab: a
  // new tab here takes over the dropped tab's browser and the dropped tab closes in its window, without removeTab.
  // On the way Firefox may unpin the new tab (an unloaded tab's session state is applied to it), which would look like
  // Unpin and remove the pin everywhere, so the adopt runs as mirroring and the user's intent is applied from where
  // the tab was dropped: among the pins it is (or becomes) a pin, after them a pin is unpinned (as dragging it there in
  // one window does).
  // Then both windows are reconciled: a pin moved away comes back, unloaded, in the window it left.
  adoptPins(window, ignore) {
    let { gBrowser } = window;
    let adoptTab = gBrowser.adoptTab;
    gBrowser.adoptTab = function (aTab, options = {}) {
      let source = aTab.documentGlobal;
      if (isPrivate(source)) {
        return null;
      }
      if (ignore()) {
        return adoptTab.call(this, aTab, options);
      }
      let wasPinned = aTab.pinned;
      let url = pinUrl(aTab);
      // Where Firefox decides whether the new tab is pinned (Tabbrowser adoptTab).
      let index = typeof options.elementIndex == "number" ? options.elementIndex : options.tabIndex;
      let numPinned = this.pinnedTabCount;
      let intoPins = index < numPinned || (wasPinned && index == numPinned);
      let wasMirroring = HexlinePins.isMirroring;
      HexlinePins.isMirroring = true;
      let newTab;
      try {
        newTab = adoptTab.call(this, aTab, options);
        if (newTab && intoPins && !newTab.pinned) {
          gBrowser.pinTab(newTab);
        } else if (newTab && !intoPins && newTab.pinned) {
          gBrowser.unpinTab(newTab);
        }
        // The dropped tab (with its history) replaces this window's unloaded copy of the same pin, but only in the
        // reconcile below: while several tabs are dropped, Firefox places each one by index against the tabs as they
        // were, and removing a tab now would put the next one past the pins (unpinned) and shift the selection.
        if (newTab) {
          adopted.add(newTab);
        }
      } finally {
        HexlinePins.isMirroring = wasMirroring;
      }
      if (newTab) {
        let listed = !!url && HexlinePins.list().some(p => p.url === url);
        if (newTab.pinned && !listed) {
          HexlinePins.onPinned(window, newTab);
        } else if (!newTab.pinned && wasPinned && listed) {
          HexlinePins.onUnpinned(window, newTab);
        }
      }
      window.setTimeout(() => {
        for (let w of [window, source]) {
          if (!w.closed && windows.has(w)) {
            HexlinePins.reconcile(w);
          }
        }
      }, 0);
      return newTab;
    };
  },

  // Split view on pins. Firefox only splits unpinned tabs, so the pins going into a split are unpinned first, as
  // mirroring (onUnpinned would take them out of the list everywhere), remembering the pin they were. Hexline's split
  // button (BrowserCommands.addTabSplitView) and "Split with next tab" (gBrowser.addTabSplitView) both come here.
  // Undoing the split (Separate, closing the other tab, the split button again) is seen as SplitViewRemoved: the
  // window is reconciled, which pins them again in their places.
  splitPins(window, ignore) {
    let { gBrowser } = window;
    let unpinForSplit = tabs => {
      if (ignore()) {
        return [];
      }
      let list = this.list();
      let pins = (tabs ?? []).filter(t => t?.pinned && !t.closing && list.some(p => p.url === pinUrl(t)));
      if (!pins.length) {
        return [];
      }
      let wasMirroring = this.isMirroring;
      this.isMirroring = true;
      // Firefox puts an unpinned tab first in the tab list, where the tab list (HexlineTabList) would take it for one
      // of the workspace's pinned rows. It goes to the top of the ordinary tabs instead (after the pinned rows and
      // folders), where the split is made.
      let tabList = window.__hexlineTabList;
      let wasMoving = tabList?._moving;
      if (tabList) {
        tabList._moving = true;
      }
      try {
        for (let tab of pins) {
          let url = pinUrl(tab);
          setPinUrl(tab, url);
          setSplitPin(tab, url);
          gBrowser.unpinTab(tab);
          let first = gBrowser.tabs.find(
            t => !t.pinned && !t.closing && t !== tab && !pins.includes(t) && !t.group && !t.hasAttribute("hexline-pinned")
          );
          if (first) {
            gBrowser.moveTabBefore(tab, first.splitview ?? first);
          } else {
            let last = gBrowser.tabs.at(-1);
            if (last !== tab) {
              gBrowser.moveTabAfter(tab, last.group ?? last.splitview ?? last);
            }
          }
        }
      } finally {
        this.isMirroring = wasMirroring;
        if (tabList) {
          tabList._moving = wasMoving;
        }
      }
      joinWorkspace(window, pins);
      return pins;
    };
    let addTabSplitView = gBrowser.addTabSplitView;
    gBrowser.addTabSplitView = function (tabs, options = {}) {
      let unpinned = unpinForSplit(tabs);
      let split = null;
      try {
        split = addTabSplitView.call(this, tabs, options);
      } finally {
        // Not split after all: they are pins again.
        if (unpinned.length && !split) {
          HexlinePins.reconcile(window);
        }
      }
      return split;
    };
    let commands = window.BrowserCommands;
    let addSplit = commands.addTabSplitView;
    commands.addTabSplitView = function (...args) {
      let tab = gBrowser.selectedTab;
      let unpinned = tab && !tab.hidden && !tab.splitview ? unpinForSplit([tab]) : [];
      try {
        return addSplit.apply(this, args);
      } finally {
        if (unpinned.length && !tab.splitview) {
          HexlinePins.reconcile(window);
        }
      }
    };
    let onSplitRemoved = () =>
      window.setTimeout(() => {
        if (!window.closed && windows.has(window) && !ignore() && gBrowser.tabs.some(t => splitPinUrl(t))) {
          HexlinePins.reconcile(window);
        }
      }, 0);
    gBrowser.tabContainer.addEventListener("SplitViewRemoved", onSplitRemoved);
    window.addEventListener(
      "unload",
      () => gBrowser.tabContainer.removeEventListener("SplitViewRemoved", onSplitRemoved),
      { once: true }
    );
  },

  // Unloads a pin and puts it back at its pinned URL, where it stays.
  unloadPin(window, tab, { skipPermitUnload = false } = {}) {
    let { gBrowser } = window;
    let browser = tab.linkedBrowser;
    // A page with unsaved changes may ask to stay, as when closing.
    if (
      tab.linkedPanel &&
      !skipPermitUnload &&
      (!browser.isRemoteBrowser || browser.hasBeforeUnload) &&
      !browser.permitUnload().permitUnload
    ) {
      return;
    }
    if (tab.selected) {
      // The tab Firefox would go to, but never a pin that is not loaded (selecting it would load it). With no such
      // tab, a new tab, so the window does not close.
      let skip = gBrowser.tabs.filter(t => t === tab || t.closing || (t.pinned && !t.linkedPanel));
      gBrowser.selectedTab =
        gBrowser._findTabToBlurTo(tab, skip) ||
        gBrowser.addTrustedTab(window.BROWSER_NEW_TAB_URL, { skipAnimation: true });
    }
    this.resetPin(window, tab, pinUrl(tab));
  },

  async resetPin(window, tab, url) {
    let { gBrowser } = window;
    let pin = this.list().find(p => p.url === url);
    try {
      if (tab.linkedPanel) {
        // Session history still on its way from the page would otherwise land after the reset below.
        await gBrowser.prepareDiscardBrowser(tab);
        // Closed, unpinned or selected again meanwhile: leave it.
        if (tab.closing || !tab.pinned || tab.selected || window.closed) {
          return;
        }
        gBrowser.discardBrowser(tab, { forceDiscard: true, renderDiscarded: false });
      }
      // Back to the pinned URL with no history; custom values (pin URL, workspace) and attributes stay.
      let state = JSON.parse(lazy.SessionStore.getTabState(tab));
      for (let key of ["formdata", "scroll", "storage", "userTypedValue", "userTypedClear", "searchMode"]) {
        delete state[key];
      }
      state.entries = [
        {
          url,
          title: pin?.title || url,
          triggeringPrincipal_base64: lazy.E10SUtils.SERIALIZED_SYSTEMPRINCIPAL,
        },
      ];
      state.index = 1;
      state.pinned = true;
      lazy.SessionStore.setTabState(tab, state);
      showIcon(gBrowser, tab, pin?.icon);
    } catch (e) {
      console.error("Hexline pins: unloading a pin failed", e);
    }
  },

  // Where a pinned tab goes in the list: just after the last listed pin before it in this window. (Pins in a split
  // view are not pinned tabs here; this keeps their places in the list.)
  positionIn(window, tab, list) {
    let urls = new Set(list.map(p => p.url));
    let before = null;
    for (let t of pinnedTabs(window)) {
      if (t === tab) {
        break;
      }
      let url = pinUrl(t);
      if (urls.has(url)) {
        before = url;
      }
    }
    return before ? list.findIndex(p => p.url === before) + 1 : 0;
  },

  onPinned(window, tab) {
    // A blank tab pinned on purpose is still a pin.
    let url = pinUrl(tab) || tab.linkedBrowser?.currentURI?.spec;
    if (!url) {
      return;
    }
    let list = this.list();
    if (!list.some(p => p.url === url)) {
      setPinUrl(tab, url);
      list.splice(this.positionIn(window, tab, list), 0, pinFor(tab, url));
      this.save(list);
    }
    // Already a pin: the duplicate is unpinned again here.
    this.reconcile(window);
  },

  onUnpinned(window, tab) {
    let url = pinUrl(tab);
    clearPinUrl(tab);
    joinWorkspace(window, [tab]);
    let list = this.list();
    if (list.some(p => p.url === url)) {
      this.save(list.filter(p => p.url !== url));
    }
  },

  onMoved(window, tab) {
    let url = pinUrl(tab);
    let list = this.list();
    let from = list.findIndex(p => p.url === url);
    if (from < 0) {
      return;
    }
    let [pin] = list.splice(from, 1);
    let to = this.positionIn(window, tab, list);
    if (to === from) {
      return;
    }
    list.splice(to, 0, pin);
    this.save(list);
  },
};
