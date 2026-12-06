/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's own new tab and home page (content/newtab.html) instead of Firefox's. hexline.newtab.enabled = false
// goes back to Firefox's page.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AboutNewTab: "resource:///modules/AboutNewTab.sys.mjs",
});

export const NEWTAB_URL = "chrome://browser/content/hexline/newtab.html";
const ENABLED_PREF = "hexline.newtab.enabled";

export const HexlineNewTab = {
  init() {
    this.apply();
    Services.prefs.addObserver(ENABLED_PREF, () => this.apply());
  },

  apply() {
    if (Services.prefs.getBoolPref(ENABLED_PREF, true)) {
      lazy.AboutNewTab.newTabURL = NEWTAB_URL;
    } else if (lazy.AboutNewTab.newTabURL === NEWTAB_URL) {
      lazy.AboutNewTab.resetNewTabURL();
    }
  },
};
