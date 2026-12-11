/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// "Are you sure you want to close Hexline?": asked every time the whole browser quits, whether by closing the last
// window, Ctrl+Shift+Q or the menu's Quit. Not when one window closes and others stay open, not for restarts
// (updates, about:support) and not when Windows shuts down or logs off. The windows and tabs come back on the next
// start (browser.startup.page 3, HexlineDefaults.sys.mjs). "Don’t ask me again" turns hexline.quit.confirm off;
// Settings > General turns it back on. browser.warnOnQuit off (Firefox's switch for every quit prompt, which
// automation turns off) also keeps it quiet.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

const PREF = "hexline.quit.confirm";
// The second notification of a quit already answered "Close Hexline" (closing the last window after Ctrl+Shift+Q,
// say) is let through without asking again within this time.
const APPROVED_FOR_MS = 5000;

const plural = (n, one, many) => `${n} ${n == 1 ? one : many}`;

/**
 * The prompt's title and body for `windows` normal windows with `tabs` tabs, and `privateWindows` private ones.
 * `restores` false: the next start opens a new tab instead (Settings > General > When Hexline starts).
 */
export function quitPromptText(windows, tabs, privateWindows, restores = true) {
  let parts = [];
  if (windows > 0) {
    let what = `Your ${plural(windows, "window", "windows")} and ${plural(tabs, "tab", "tabs")}`;
    parts.push(
      restores ? `${what} will come back just as they are the next time you open Hexline.` : `${what} will close.`
    );
  }
  if (privateWindows > 0) {
    parts.push("Private windows won’t come back.");
  }
  return { title: "Are you sure you want to close Hexline?", body: parts.join("\n\n") };
}

// Normal windows, their tabs and private windows open now. Pins are shared by every normal window
// (HexlinePins.sys.mjs), so each counts once.
function count() {
  let windows = 0;
  let tabs = 0;
  let pins = 0;
  let privateWindows = 0;
  for (let win of lazy.BrowserWindowTracker.orderedWindows) {
    if (win.closed || !win.gBrowser) {
      continue;
    }
    if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      privateWindows++;
      continue;
    }
    windows++;
    let open = win.gBrowser.tabs.filter(t => !t.closing);
    let pinned = open.filter(t => t.pinned).length;
    tabs += open.length - pinned;
    pins = Math.max(pins, pinned);
  }
  return { windows, tabs: tabs + pins, privateWindows };
}

// Asks in a window-modal prompt; { close, dontAsk }.
function promptUser(win, title, body) {
  // This prompt matters most: it replaces any other open in the window (as Firefox's own quit warning does).
  win.gDialogBox?.replaceDialogIfOpen?.();
  let dontAsk = { value: false };
  let flags =
    Services.prompt.BUTTON_TITLE_IS_STRING * Services.prompt.BUTTON_POS_0 +
    Services.prompt.BUTTON_TITLE_CANCEL * Services.prompt.BUTTON_POS_1 +
    Services.prompt.BUTTON_POS_0_DEFAULT;
  let button = Services.prompt.confirmEx(
    win,
    title,
    body,
    flags,
    "Close Hexline",
    null,
    null,
    "Don’t ask me again",
    dontAsk
  );
  return { close: button == 0, dontAsk: button == 0 && dontAsk.value };
}

export const HexlineQuit = {
  _initialized: false,
  // How the user asked to quit (BrowserGlue._registerQuitSource: "shortcut", "menuitem", "OS"...), set just before
  // quit-application-requested is sent; null when the quit did not come from Hexline itself (Windows shutting down,
  // automation).
  _quitSource: null,
  _prompting: false,
  _approvedAt: 0,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "quit-application-requested");
    Services.obs.addObserver(this, "browser-lastwindow-close-requested");
    // Firefox notes how a quit was asked for (canQuitApplication) right before quit-application-requested; a quit
    // from Windows shutting down never goes through it.
    try {
      let glue = Cc["@mozilla.org/browser/browserglue;1"].getService(Ci.nsISupports).wrappedJSObject;
      let register = glue._registerQuitSource;
      glue._registerQuitSource = function (source) {
        HexlineQuit._quitSource = source || "unknown";
        return register.call(this, source);
      };
    } catch (e) {
      console.error("HexlineQuit: no BrowserGlue", e);
    }
  },

  /** For tests: forget a pending quit source and an earlier answer. */
  _reset() {
    this._quitSource = null;
    this._prompting = false;
    this._approvedAt = 0;
  },

  observe(subject, topic, data) {
    let source = this._quitSource;
    if (topic == "quit-application-requested") {
      this._quitSource = null;
    }
    if (!(subject instanceof Ci.nsISupportsPRBool) || subject.data) {
      return;
    }
    if (data == "restart" || data == "os-restart") {
      return;
    }
    if (topic == "quit-application-requested" && !source) {
      return;
    }
    if (!Services.prefs.getBoolPref(PREF, true) || !Services.prefs.getBoolPref("browser.warnOnQuit", true)) {
      return;
    }
    if (this._prompting) {
      // Asked to quit again while the prompt is open: the open prompt decides.
      subject.data = true;
      return;
    }
    if (Date.now() - this._approvedAt < APPROVED_FOR_MS) {
      return;
    }
    let { windows, tabs, privateWindows } = count();
    if (!windows && !privateWindows) {
      return;
    }
    let win = lazy.BrowserWindowTracker.getTopWindow({ allowFromInactiveWorkspace: true });
    if (!win) {
      return;
    }
    let restores =
      Services.prefs.getIntPref("browser.startup.page", 3) == 3 &&
      !lazy.PrivateBrowsingUtils.permanentPrivateBrowsing;
    let { title, body } = quitPromptText(windows, tabs, privateWindows, restores);
    this._prompting = true;
    let answer;
    try {
      answer = (this._prompt ?? promptUser)(win, title, body);
    } catch (e) {
      console.error("HexlineQuit: prompt failed", e);
      return;
    } finally {
      this._prompting = false;
    }
    if (!answer.close) {
      subject.data = true;
      return;
    }
    this._approvedAt = Date.now();
    if (answer.dontAsk) {
      Services.prefs.setBoolPref(PREF, false);
    }
  },

  // Tests set this to answer instead of the user: (win, title, body) => ({ close, dontAsk }).
  _prompt: null,
};
