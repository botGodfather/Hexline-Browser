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
// Name in the new tab greeting ("Good morning, <name>"); empty: no name.
pref("hexline.userName", "");
// Ctrl+1..9 switch workspaces (HexlineWorkspaces.sys.mjs); off: Firefox's jump to tab 1..9.
pref("hexline.workspaces.shortcuts", true);
// The web panel rail at the far left (HexlinePanels.sys.mjs).
pref("hexline.webPanels.show", true);
// Glance (HexlineGlance.sys.mjs): Shift+click on a link previews it over the window instead of a new window.
pref("hexline.glance.enabled", true);
// Compact mode (HexlineChrome.sys.mjs): sidebar and top bar hidden, a floating address pill.
pref("hexline.compact", false);

// Firefox's own prefs that Hexline sets differently are in HexlineDefaults.sys.mjs: this file is read before
// Firefox's firefox.js, so values for Firefox's prefs here would be overwritten.
