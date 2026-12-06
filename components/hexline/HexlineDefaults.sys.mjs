/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Firefox prefs with Hexline defaults. Set on the default branch at start-up, before the first window: a prefs file
// in the component would be read before Firefox's firefox.js and lose. A value the user changed is kept.

import { NEWTAB_URL } from "resource:///modules/hexline/HexlineNewTab.sys.mjs";

export const DEFAULTS = {
  // Vertical tabs in the sidebar, as in the Hexline design; no pinned-tabs promo (it had a fox).
  "sidebar.verticalTabs": true,
  "sidebar.verticalTabs.dragToPinPromo.dismissed": true,
  // Hexline's new tab page is also the home page.
  "browser.startup.homepage": NEWTAB_URL,
  // The downloads button stays in the top bar, like the design.
  "browser.download.autohideButton": false,
  // about:addons opens on Hexline's own extensions catalog (the "discover" view), never Mozilla's add-on site.
  "extensions.getAddons.showPane": true,
  "extensions.ui.lastCategory": "addons://discover/",
  "extensions.getAddons.link.url": "about:addons",
  // Ctrl+Tab goes through tabs in last-used order with previews (the design's tab switcher).
  "browser.ctrlTab.sortByRecentlyUsed": true,
  // Find in page highlights every match (the find bar has no Highlight All box in the design).
  "findbar.highlightAll": true,
  // Reader view in the design's dark colours.
  "reader.color_scheme": "dark",
  // Firefox's AI chatbot features (selection shortcut, "Ask an AI chatbot") use Claude, like the Claude panel.
  "browser.ml.chat.provider": "https://claude.ai/new",
};

export const HexlineDefaults = {
  init() {
    let branch = Services.prefs.getDefaultBranch("");
    for (let [name, value] of Object.entries(DEFAULTS)) {
      switch (typeof value) {
        case "boolean":
          branch.setBoolPref(name, value);
          break;
        case "number":
          branch.setIntPref(name, value);
          break;
        default:
          branch.setStringPref(name, value);
      }
    }
  },
};
