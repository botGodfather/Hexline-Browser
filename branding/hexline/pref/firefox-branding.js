/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// This file contains branding-specific prefs.

pref("startup.homepage_override_url", "");
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");
// The time interval between checks for a new version (in seconds)
pref("app.update.interval", 86400); // 24 hours
// Give the user x seconds to react before showing the big UI. default=24 hours
pref("app.update.promptWaitTime", 86400);
// URL user can browse to manually if for some reason all update installation
// attempts fail.
pref("app.update.url.manual", "https://hexlinebrowser.rosvold.dev/download");
// A default value for the "More information about this update" link
// supplied in the "An update is available" page of the update wizard.
pref("app.update.url.details", "https://hexlinebrowser.rosvold.dev/changelog");

// The number of days a binary is permitted to be old
// without checking for an update.  This assumes that
// app.update.checkInstallTime is true.
pref("app.update.checkInstallTime.days", 2);

// Give the user x seconds to reboot before showing a badge on the hamburger
// button. default=immediately
pref("app.update.badgeWaitTime", 0);

// Number of usages of the web console.
// If this is less than 5, then pasting code into the web console is disabled
pref("devtools.selfxss.count", 5);

// Hexline theme on new profiles (registered as built-in by patches/020-builtin-hexline-theme.patch).
pref("extensions.activeThemeID", "hexline-theme@rosvold.dev");

// ---- Hexline privacy defaults ----
// No telemetry, health reports or data submission.
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.server", "");
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
// No Mozilla studies, experiments or recommendations.
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("app.normandy.api_url", "");
pref("messaging-system.rsexperimentloader.enabled", false);
pref("browser.discovery.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
// No sponsored content or Pocket.
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);
pref("extensions.pocket.enabled", false);
// New tab default tiles come from our own list (patches/030), not from Mozilla's remote settings.
pref("browser.topsites.useRemoteSetting", false);
// No crash report submission (the crash reporter is also left out of the build).
pref("browser.crashReports.unsubmittedCheck.autoSubmit2", false);
// No network geolocation lookups (that would go to a Google location service).
pref("geo.provider.network.url", "");
// Safe Browsing stays on, with Hexline's own key (see mozconfig.template).
pref("browser.safebrowsing.malware.enabled", true);
pref("browser.safebrowsing.phishing.enabled", true);
// Own add-ons (MultiTool) install without Mozilla's signature.
pref("xpinstall.signatures.required", false);

// English by default, whatever the Windows language; Norwegian (nb-NO) is bundled and can be chosen under Settings > Language.
pref("intl.locale.requested", "en-US");

// ---- Never Mozilla's update server ----
// Browser updates come from Hexline's own feed (patches/040). System add-on updates would let Mozilla push its own
// add-ons into Hexline Browser outside Hexline's releases, so they are off.
pref("extensions.systemAddon.update.enabled", false);
pref("extensions.systemAddon.update.url", "");
// Media plugins (Widevine, OpenH264) come from the lists built into the browser instead (media.gmp-manager.
// allowLocalSources): Widevine from Google, OpenH264 from Cisco.
pref("media.gmp-manager.url", "");

// ---- No Mozilla product promotions ----
pref("browser.preferences.moreFromMozilla", false);
pref("browser.vpn_promo.enabled", false);
pref("identity.fxaccounts.toolbar.pxiToolbarEnabled", false);

// Safe Browsing's remote download check would send the address and hash of every downloaded program to Google;
// the local list check (on above) stays.
pref("browser.safebrowsing.downloads.remote.enabled", false);
