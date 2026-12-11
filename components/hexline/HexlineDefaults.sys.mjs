/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Default prefs: Hexline's own (hexline.*) and Firefox prefs Hexline sets differently. Set on the default branch at
// start-up, before the first window. Not a prefs file: Firefox's installer only packages its own prefs files, and a
// component prefs file would be read before firefox.js and lose anyway. A value the user changed is kept.

import { NEWTAB_URL } from "resource:///modules/hexline/HexlineNewTab.sys.mjs";

export const HEXLINE_DEFAULTS = {
  // Hexline Browser feature defaults (browser/components/hexline).
  // Force dark pages: the built-in Dark Reader darkens every site. Settings > Appearance > Force dark pages.
  "hexline.forceDark.enabled": true,
  // A short Hexline sound when a tab opens and a different one when it closes. Settings > Tabs and browsing.
  "hexline.tabSounds.enabled": true,
  // Loudness of the tab sounds, 0-100.
  "hexline.tabSounds.volume": 40,

  // Hexline's new tab and home page (HexlineNewTab.sys.mjs).
  "hexline.newtab.enabled": true,
  // Name in the new tab greeting ("Good morning, <name>"); empty: no name.
  "hexline.userName": "",
  // Ctrl+1..9 switch workspaces (HexlineWorkspaces.sys.mjs); off: Firefox's jump to tab 1..9.
  "hexline.workspaces.shortcuts": true,
  // Show the Hexline workspace (last) in the workspace list; off: hidden, its tabs move to the first workspace.
  "hexline.workspaces.hexline": false,
  // Pinned tabs shared by every normal window (HexlinePins.sys.mjs), JSON [{ url, title, icon }]; empty: not seeded yet.
  "hexline.pins": "",
  // Restored pins load when clicked, not all at start-up: every window has every shared pin.
  "browser.sessionstore.restore_pinned_tabs_on_demand": true,
  // Times as 2:30 PM ("24h": 14:30); dates as 6 December ("mdy": December 6, "ymd": 2026-12-06). Settings > General.
  "hexline.timeFormat": "12h",
  "hexline.dateFormat": "dmy",
  // The web panel rail at the far left (HexlinePanels.sys.mjs).
  "hexline.webPanels.show": true,
  // Glance (HexlineGlance.sys.mjs): Shift+click on a link previews it over the window instead of a new window.
  "hexline.glance.enabled": true,
  // Ctrl+Tab opens Hexline's tab switcher (HexlineSwitcher.sys.mjs); off: Firefox's own Ctrl+Tab.
  "hexline.switcher.enabled": true,
  // Compact mode (HexlineChrome.sys.mjs): sidebar and top bar hidden, a floating address pill.
  "hexline.compact": false,
  // Width of the tab sidebar in px (HexlineChrome.sys.mjs), 200-480: drag its edge; double-click the edge for 252.
  "hexline.sidebar.width": 252,
  // "Are you sure you want to close Hexline?" before the whole browser quits (HexlineQuit.sys.mjs). Settings > General.
  "hexline.quit.confirm": true,

  // Claude AI (Settings > Claude AI; HexlineClaude.sys.mjs). Off: no Claude panel.
  "hexline.claude.enabled": true,
  // "account": the Claude panel is claude.ai with the user's plan. "api": Hexline's own chat with the user's API key,
  // which is kept in the login manager, never in prefs.
  "hexline.claude.connection": "account",
  // Set when the stored API key last answered /v1/models.
  "hexline.claude.keyWorks": false,
  // Token budgets Hexline keeps for an API key (it has no limits of its own), over 5 hours and 7 days.
  "hexline.claude.budget5h": 200000,
  "hexline.claude.budgetWeek": 2000000,
  // A notice in the Claude panel when either budget passes this percentage.
  "hexline.claude.warnAt": 80,
  // The model new chats start with, the ones in the panel's picker (JSON list; empty: Hexline's four) and model IDs
  // added by hand (JSON list).
  "hexline.claude.defaultModel": "claude-opus-5-5",
  "hexline.claude.pickerModels": "",
  "hexline.claude.customModels": "",
  "hexline.claude.showOlder": false,
  // Models for quick tasks: selected text, summarising a page, flashcards.
  "hexline.claude.model.selection": "claude-haiku-4-5",
  "hexline.claude.model.summarise": "claude-sonnet-4-6",
  "hexline.claude.model.flashcards": "claude-opus-4-8",
  // Extended thinking: "off", "auto" or "always"; the budget is for models that take a fixed one.
  "hexline.claude.thinking": "auto",
  "hexline.claude.thinkingBudget": 16000,
  "hexline.claude.showThinking": true,
  // Whether the chat may send the page you are on: "ask" (the This page chip decides), "always" or "never".
  "hexline.claude.sharePage": "ask",
  // The Ask Claude button on selected text.
  "hexline.claude.selectionButton": true,
};

export const DEFAULTS = {
  // Vertical tabs in the sidebar, as in the Hexline design; no pinned-tabs promo (it had a fox).
  "sidebar.verticalTabs": true,
  "sidebar.verticalTabs.dragToPinPromo.dismissed": true,
  // Hexline's new tab page is also the home page.
  "browser.startup.homepage": NEWTAB_URL,
  // Hexline opens the windows and tabs from last time (with their workspaces and pins). Settings > General.
  "browser.startup.page": 3,
  // Quitting asks Hexline's own question (HexlineQuit.sys.mjs), never Firefox's close-tabs or Ctrl+Shift+Q warnings
  // as well.
  "browser.tabs.warnOnClose": false,
  "browser.warnOnQuitShortcut": false,
  // Sync never brings Firefox's close-tabs warning back from another Firefox (the Ctrl+Shift+Q one isn't synced).
  "services.sync.prefs.sync.browser.tabs.warnOnClose": false,
  // The downloads button stays in the top bar, like the design.
  "browser.download.autohideButton": false,
  // about:addons opens on Hexline's own extensions catalog (the "discover" view), never Mozilla's add-on site.
  "extensions.getAddons.showPane": true,
  "extensions.ui.lastCategory": "addons://discover/",
  "extensions.getAddons.link.url": "about:addons",
  // Ctrl+Tab is Hexline's own switcher (HexlineSwitcher.sys.mjs); Firefox's preview panel stays off.
  "browser.ctrlTab.sortByRecentlyUsed": false,
  // Find in page highlights every match (the find bar has no Highlight All box in the design).
  "findbar.highlightAll": true,
  // Settings > Privacy and security, as the design has them: on by default.
  "dom.security.https_only_mode": true,
  "browser.contentblocking.category": "strict",
  // Picture-in-Picture: the small icon button on videos (styled in patches/068-pip-toggle.patch), never the wide
  // "Pop out this video" label.
  "media.videocontrols.picture-in-picture.video-toggle.has-used": true,
  // No bookmarks toolbar, not even on new tab pages (the design has none).
  "browser.toolbars.bookmarks.visibility": "never",
  // No messages pushed from Mozilla's servers (promotions, "recommended features", experiments): their art is the
  // Firefox fox and they advertise Firefox products. Hexline's own built-in notices (local) still show.
  "browser.newtabpage.activity-stream.asrouter.providers.cfr": '{"id":"cfr","enabled":false,"type":"remote-settings","collection":"cfr","updateCycleInMs":3600000}',
  "browser.newtabpage.activity-stream.asrouter.providers.message-groups": '{"id":"message-groups","enabled":false,"type":"remote-settings","collection":"message-groups","updateCycleInMs":3600000}',
  "browser.newtabpage.activity-stream.asrouter.providers.messaging-experiments": '{"id":"messaging-experiments","enabled":false,"type":"remote-experiments","updateCycleInMs":3600000}',
  "messaging-system.rsexperimentloader.enabled": false,
  "app.shield.optoutstudies.enabled": false,
  "app.normandy.enabled": false,
  // Reader view in the design's dark colours.
  "reader.color_scheme": "dark",
  // Reader view reads in a serif face, as in the design.
  "reader.font_type": "serif",
  // Firefox's AI chatbot features (selection shortcut, "Ask an AI chatbot") use Claude, like the Claude panel.
  "browser.ml.chat.provider": "https://claude.ai/new",
};

export const HexlineDefaults = {
  init() {
    let branch = Services.prefs.getDefaultBranch("");
    for (let [name, value] of Object.entries({ ...HEXLINE_DEFAULTS, ...DEFAULTS })) {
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
