/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings > General (design: Settings nav "General"): Firefox's Appearance, Downloads, Languages and Accessibility
// pages in one, so the nav has the design's eleven items without losing anything. Each module registers its own
// setting groups when imported; the General pane (preferences.js, patches/066-hexline-settings-nav.patch) lists them.

import "chrome://browser/content/preferences/config/appearance.mjs";
import "chrome://browser/content/preferences/config/downloads.mjs";
import "chrome://browser/content/preferences/config/languages.mjs";
import "chrome://browser/content/preferences/config/accessibility.mjs";
// Date and time (hexlineDateTime) and the rest of Hexline's own settings.
import "chrome://browser/content/preferences/config/hexline.mjs";
