/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline settings: "Force dark pages" (Appearance) and "Tab sounds" (Tabs and browsing).
// Imported by config/appearance.mjs and config/tabs-browsing.mjs (patches/062-hexline-settings.patch);
// the groups are listed in those panes in preferences.js.

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SOUNDS: "resource:///modules/hexline/HexlineTabSounds.sys.mjs",
  playSound: "resource:///modules/hexline/HexlineTabSounds.sys.mjs",
});

Preferences.addAll([
  { id: "hexline.workspaces.shortcuts", type: "bool" },
  { id: "hexline.webPanels.show", type: "bool" },
  { id: "hexline.forceDark.enabled", type: "bool" },
  { id: "hexline.tabSounds.enabled", type: "bool" },
  { id: "hexline.tabSounds.volume", type: "int" },
]);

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
        id: "hexlineWebPanels",
        l10nId: "hexline-web-panels-toggle",
        control: "moz-toggle",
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
