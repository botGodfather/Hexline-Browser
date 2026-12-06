/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Keyboard shortcuts as in Opera, where Firefox's differ. The ones the two share (Ctrl+T, Ctrl+W, Ctrl+Shift+T,
// Ctrl+L, Ctrl+R, Ctrl+D, Ctrl+F, Ctrl+Tab, Ctrl+1…9 for tabs, zoom, …) are left to Firefox. Handled before Firefox's
// own keys (capture phase, default prevented), so its versions of these never run.
//
//   Ctrl+Shift+N  new private window        (Firefox: reopen closed window)
//   Ctrl+H        History page              (Firefox: history sidebar)
//   Ctrl+J        Downloads page            (Firefox: Library window)
//   Ctrl+Shift+B  Bookmarks page            (Firefox: bookmarks toolbar)
//   Ctrl+Shift+E  Extensions                (Firefox: network monitor)
//   Alt+P         Settings
//   Shift+Esc     Task manager (about:processes)
//   Ctrl+Shift+5  Screenshot (Opera's Snapshot)
// Workspaces are Ctrl+Shift+1…9 (HexlineWorkspaces), since Ctrl+1…9 go to tabs, as in Opera.

const LIBRARY_URL = "chrome://browser/content/hexline/library.html";

export const SHORTCUTS = [
  { code: "KeyN", ctrl: true, shift: true, label: "CTRL SHIFT N", run: w => w.OpenBrowserWindow({ private: true }) },
  { code: "KeyH", ctrl: true, label: "CTRL H", run: w => openLibrary(w, "history") },
  { code: "KeyJ", ctrl: true, label: "CTRL J", run: w => openLibrary(w, "downloads") },
  { code: "KeyB", ctrl: true, shift: true, label: "CTRL SHIFT B", run: w => openLibrary(w, "bookmarks") },
  { code: "KeyE", ctrl: true, shift: true, label: "CTRL SHIFT E", run: w => w.BrowserAddonUI.openAddonsMgr("addons://discover/") },
  { code: "KeyP", alt: true, label: "ALT P", run: w => w.openPreferences() },
  { code: "Escape", shift: true, label: "SHIFT ESC", run: w => w.switchToTabHavingURI("about:processes", true) },
  { code: "Digit5", ctrl: true, shift: true, label: "CTRL SHIFT 5", run: w => w.document.getElementById("Browser:Screenshot")?.doCommand() },
];

function openLibrary(window, kind) {
  let url = `${LIBRARY_URL}?kind=${kind}`;
  let g = window.gBrowser;
  let tab = g.tabs.find(t => t.linkedBrowser.currentURI?.spec.startsWith(LIBRARY_URL));
  if (tab) {
    g.selectedTab = tab;
    tab.linkedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  } else {
    window.openTrustedLinkIn(url, "tab");
  }
}

export const HexlineShortcuts = {
  onWindowReady(window) {
    if (window.__hexlineShortcuts) {
      return;
    }
    window.__hexlineShortcuts = true;
    let mac = Services.appinfo.OS === "Darwin";
    window.addEventListener(
      "keydown",
      e => {
        if (e.repeat || e.defaultPrevented) {
          return;
        }
        let ctrl = mac ? e.metaKey : e.ctrlKey;
        let hit = SHORTCUTS.find(
          s => s.code === e.code && !!s.ctrl === ctrl && !!s.shift === e.shiftKey && !!s.alt === e.altKey
        );
        if (!hit) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        try {
          hit.run(window);
        } catch (err) {
          console.error("Hexline shortcut", hit.label, err);
        }
      },
      true
    );
  },
};
