/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global ExtensionAPI, Services, WebExtensionPolicy */

// The MultiTool's ad blocker, main-process half: whether blocking is on (the hexline.adblock.enabled pref; the pausing
// itself is done in adblock-child.js) and opening uBlock's own dashboard for advanced settings.

"use strict";

const UBLOCK_ID = "uBlock0@raymondhill.net";
const ENABLED_PREF = "hexline.adblock.enabled";

this.adBlocker = class extends ExtensionAPI {
  getAPI() {
    return {
      adBlocker: {
        async isEnabled() {
          return Services.prefs.getBoolPref(ENABLED_PREF, true);
        },

        async setEnabled(enabled) {
          Services.prefs.setBoolPref(ENABLED_PREF, !!enabled);
        },

        async openDashboard() {
          const policy = WebExtensionPolicy.getByID(UBLOCK_ID);
          const win = Services.wm.getMostRecentWindow("navigator:browser");
          if (!policy || !win) return;
          win.openTrustedLinkIn(policy.getURL("dashboard.html"), "tab");
        },
      },
    };
  }
};
