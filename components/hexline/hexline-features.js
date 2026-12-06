/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline Browser feature defaults (browser/components/hexline).

// Force dark pages: the built-in Dark Reader darkens every site. Settings > Appearance > Force dark pages.
pref("hexline.forceDark.enabled", true);
// A short Hexline sound when a tab opens and a different one when it closes. Settings > Tabs and browsing.
pref("hexline.tabSounds.enabled", true);
// Loudness of the tab sounds, 0-100.
pref("hexline.tabSounds.volume", 40);

// Hexline's new tab and home page (HexlineNewTab.sys.mjs).
pref("hexline.newtab.enabled", true);
pref("browser.startup.homepage", "chrome://browser/content/hexline/newtab.html");
// Name in the new tab greeting ("Good morning, <name>"); empty: no name.
pref("hexline.userName", "");

// Compact mode (HexlineChrome.sys.mjs): sidebar and top bar hidden, a floating address pill.
pref("hexline.compact", false);

// Vertical tabs in the sidebar, as in the Hexline design; Firefox's pinned-tabs promo (with its fox) is not shown.
pref("sidebar.verticalTabs", true);
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);
// The downloads button stays in the top bar, like the design.
pref("browser.download.autohideButton", false);

// about:addons opens on Hexline's own extensions catalog (the "discover" view), never Mozilla's add-on site.
pref("extensions.getAddons.showPane", true);
pref("extensions.ui.lastCategory", "addons://discover/");
pref("extensions.getAddons.link.url", "about:addons");
