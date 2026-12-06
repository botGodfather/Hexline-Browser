/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings > Privacy and security, with Firefox's Passwords and autofill and Permissions pages folded in (the design's
// nav has no separate items for them). See patches/066-hexline-settings-nav.patch.

import "chrome://browser/content/preferences/config/privacy.mjs";
import "chrome://browser/content/preferences/config/passwords-autofill.mjs";
import "chrome://browser/content/preferences/config/permissions-data.mjs";
// The design's first section (hexlinePrivacyBasics), built on the settings above.
import "chrome://browser/content/preferences/config/hexline.mjs";
