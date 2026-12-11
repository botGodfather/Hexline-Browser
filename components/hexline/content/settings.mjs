/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline settings: "Force dark pages" (General), workspaces, the switcher, Glance and tab sounds (Tabs and
// workspaces), Web panels, and Hexline integration.
// Imported by config/appearance.mjs and config/tabs-browsing.mjs (patches/062-hexline-settings.patch);
// the groups are listed in those panes in preferences.js.

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";
// Firefox's start-up settings (the Home page's "Open previous windows and tabs"): adds browser.startup.page, which
// Settings > General's "When Hexline starts" shares.
import "chrome://browser/content/preferences/config/home-startup.mjs";

const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SOUNDS: "resource:///modules/hexline/HexlineTabSounds.sys.mjs",
  playSound: "resource:///modules/hexline/HexlineTabSounds.sys.mjs",
});

Preferences.addAll([
  { id: "hexline.workspaces.shortcuts", type: "bool" },
  { id: "hexline.webPanels.show", type: "bool" },
  { id: "hexline.switcher.enabled", type: "bool" },
  { id: "hexline.timeFormat", type: "string" },
  { id: "hexline.dateFormat", type: "string" },
  { id: "hexline.glance.enabled", type: "bool" },
  { id: "hexline.forceDark.enabled", type: "bool" },
  { id: "hexline.tabSounds.enabled", type: "bool" },
  { id: "hexline.tabSounds.volume", type: "int" },
  { id: "hexline.quit.confirm", type: "bool" },
]);

// Settings > General > Starting and closing: browser.startup.page 3 opens the windows and tabs from last time
// (Hexline's default), 1 the home page, which is Hexline's new tab page. Off while every window is private, as
// Firefox's own checkbox is. And the "Are you sure you want to close Hexline?" question (HexlineQuit.sys.mjs).
Preferences.addSetting({
  id: "hexlineStartupPage",
  pref: "browser.startup.page",
  deps: ["privateBrowsingAutoStart"],
  get: val => (val === 3 ? "3" : "1"),
  set: val => parseInt(val, 10),
  disabled: ({ privateBrowsingAutoStart }) => !!privateBrowsingAutoStart?.value,
});
Preferences.addSetting({ id: "hexlineQuitConfirm", pref: "hexline.quit.confirm" });

Preferences.addSetting({
  id: "hexlineForceDark",
  pref: "hexline.forceDark.enabled",
});

Preferences.addSetting({
  id: "hexlineWorkspaceShortcuts",
  pref: "hexline.workspaces.shortcuts",
});

Preferences.addSetting({
  id: "hexlineWebPanels",
  pref: "hexline.webPanels.show",
});

Preferences.addSetting({
  id: "hexlineSwitcher",
  pref: "hexline.switcher.enabled",
});

Preferences.addSetting({
  id: "hexlineGlance",
  pref: "hexline.glance.enabled",
});

Preferences.addSetting({ id: "hexlineStudyLink" });

// Settings > General > Date and time (HexlineFormat.sys.mjs).
Preferences.addSetting({ id: "hexlineTimeFormat", pref: "hexline.timeFormat" });
Preferences.addSetting({ id: "hexlineDateFormat", pref: "hexline.dateFormat" });

// Settings > Privacy and security, first section (design): tracking protection, HTTPS-only, Safe Browsing, telemetry,
// clearing data on close. The controls reuse Firefox's own settings from privacy.mjs.
Preferences.addSetting({ id: "hexlineTrackingRow" });
Preferences.addSetting({
  id: "hexlineTelemetryRow",
  // Reporting is only built into Mozilla's official builds; say "Always off" only when that is really so.
  visible: () => !AppConstants.MOZ_TELEMETRY_REPORTING,
});
Preferences.addSetting({ id: "hexlineTelemetryBadge" });

Preferences.addSetting({
  id: "hexlineTabSounds",
  pref: "hexline.tabSounds.enabled",
});

let previewContext = null;
Preferences.addSetting({
  id: "hexlineTabSoundsVolume",
  pref: "hexline.tabSounds.volume",
  deps: ["hexlineTabSounds"],
  disabled: ({ hexlineTabSounds }) => !hexlineTabSounds.value,
  get: val => String(val),
  set: val => {
    let volume = parseInt(val, 10);
    // Let the user hear the new loudness right away.
    try {
      previewContext ??= new AudioContext();
      lazy.playSound(previewContext, lazy.SOUNDS.open, volume / 100);
    } catch (e) {}
    return volume;
  },
});

SettingGroupManager.registerGroups({
  hexlineStartup: {
    l10nId: "hexline-startup-group",
    headingLevel: 2,
    items: [
      {
        id: "hexlineStartupPage",
        l10nId: "hexline-startup-page",
        control: "moz-select",
        options: [
          { value: "3", l10nId: "hexline-startup-page-restore" },
          { value: "1", l10nId: "hexline-startup-page-newtab" },
        ],
      },
      {
        id: "hexlineQuitConfirm",
        l10nId: "hexline-quit-confirm",
        control: "moz-toggle",
      },
    ],
  },
  hexlineForceDark: {
    l10nId: "hexline-force-dark-group",
    iconSrc: "chrome://global/skin/icons/eye.svg",
    headingLevel: 2,
    items: [
      {
        id: "hexlineForceDark",
        l10nId: "hexline-force-dark-toggle",
        control: "moz-toggle",
      },
    ],
  },
  hexlineWorkspaces: {
    l10nId: "hexline-workspaces-group",
    iconSrc: "chrome://browser/skin/tabs.svg",
    headingLevel: 2,
    items: [
      {
        id: "hexlineWorkspaceShortcuts",
        l10nId: "hexline-workspaces-shortcuts",
        control: "moz-toggle",
      },
      {
        id: "hexlineSwitcher",
        l10nId: "hexline-switcher-toggle",
        control: "moz-toggle",
      },
      {
        id: "hexlineGlance",
        l10nId: "hexline-glance-toggle",
        control: "moz-toggle",
      },
    ],
  },
  hexlineDateTime: {
    l10nId: "hexline-date-time-group",
    headingLevel: 2,
    items: [
      {
        id: "hexlineTimeFormat",
        l10nId: "hexline-time-format",
        control: "moz-select",
        options: [
          { value: "12h", l10nId: "hexline-time-format-12h" },
          { value: "24h", l10nId: "hexline-time-format-24h" },
        ],
      },
      {
        id: "hexlineDateFormat",
        l10nId: "hexline-date-format",
        control: "moz-select",
        options: [
          { value: "dmy", l10nId: "hexline-date-format-dmy" },
          { value: "mdy", l10nId: "hexline-date-format-mdy" },
          { value: "ymd", l10nId: "hexline-date-format-ymd" },
        ],
      },
    ],
  },
  hexlinePrivacyBasics: {
    l10nId: "hexline-privacy-basics-group",
    headingLevel: 2,
    items: [
      {
        id: "hexlineTrackingRow",
        l10nId: "hexline-privacy-tracking",
        control: "moz-box-item",
        items: [
          {
            id: "contentBlockingCategory",
            control: "moz-select",
            slot: "actions",
            options: [
              { value: "standard", l10nId: "hexline-privacy-tracking-standard" },
              { value: "strict", l10nId: "hexline-privacy-tracking-strict" },
              { value: "custom", l10nId: "hexline-privacy-tracking-custom" },
            ],
          },
        ],
      },
      {
        id: "httpsOnlyEnabled",
        l10nId: "hexline-privacy-https-only",
        control: "moz-toggle",
      },
      {
        id: "enableSafeBrowsing",
        l10nId: "hexline-privacy-safe-browsing",
        control: "moz-toggle",
      },
      {
        id: "hexlineTelemetryRow",
        l10nId: "hexline-privacy-telemetry",
        control: "moz-box-item",
        items: [
          {
            id: "hexlineTelemetryBadge",
            l10nId: "hexline-privacy-telemetry-badge",
            control: "span",
            slot: "actions",
            controlAttrs: { class: "hexline-badge-ok" },
          },
        ],
      },
      {
        id: "deleteOnClose",
        l10nId: "hexline-privacy-clear-on-close",
        control: "moz-toggle",
      },
    ],
  },
  // Settings > Web panels.
  hexlineWebPanelsGroup: {
    l10nId: "hexline-web-panels-group",
    headingLevel: 2,
    items: [
      {
        id: "hexlineWebPanels",
        l10nId: "hexline-web-panels-toggle",
        control: "moz-toggle",
      },
    ],
  },
  // Settings > Hexline integration.
  hexlineStudy: {
    l10nId: "hexline-study-group",
    headingLevel: 2,
    items: [
      {
        id: "hexlineStudyLink",
        l10nId: "hexline-study-open",
        control: "moz-box-link",
        controlAttrs: { href: "https://study.rosvold.dev/" },
      },
    ],
  },
  hexlineTabSounds: {
    l10nId: "hexline-tab-sounds-group",
    iconSrc: "chrome://global/skin/media/audio.svg",
    headingLevel: 2,
    items: [
      {
        id: "hexlineTabSounds",
        l10nId: "hexline-tab-sounds-toggle",
        control: "moz-toggle",
      },
      {
        id: "hexlineTabSoundsVolume",
        l10nId: "hexline-tab-sounds-volume",
        control: "moz-select",
        options: [
          { value: "20", l10nId: "hexline-tab-sounds-volume-quiet" },
          { value: "40", l10nId: "hexline-tab-sounds-volume-normal" },
          { value: "70", l10nId: "hexline-tab-sounds-volume-loud" },
        ],
      },
    ],
  },
});
