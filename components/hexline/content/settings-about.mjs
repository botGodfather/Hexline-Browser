/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings > Updates and about, as in the design: one row with the Hexline version, "Based on Firefox x · checked
// <when> · <status>" and a "Check now" button (Restart to update / Download when there is one). It is Firefox's own
// update state (updateState in about-firefox.mjs, which drives the real updater) shown in the design's row. Under it
// the installation choices and support links stay. Listed in preferences.js (patches/066-hexline-settings-nav.patch).

import "chrome://browser/content/preferences/config/about-firefox.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";

const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");

const LAST_CHECK_PREF = "hexline.update.lastCheck";
const XHTML = "http://www.w3.org/1999/xhtml";

// What each updater panel (aboutDialog-appUpdater.js) means in the row: status text and the button, if any.
const PANELS = {
  checkForUpdates: { status: null, button: "Check now", action: "check" },
  checkingForUpdates: { status: "checking…", button: "Check now", disabled: true },
  noUpdatesFound: { status: "up to date", button: "Check now", action: "check", checked: true },
  checkingFailed: { status: "could not check", button: "Try again", action: "check" },
  downloadAndInstall: { status: "an update is ready to download", button: "Download", action: "download", checked: true },
  downloading: { status: "downloading the update…", button: "Check now", disabled: true },
  applying: { status: "installing the update…", button: "Check now", disabled: true },
  apply: { status: "the update is ready", button: "Restart to update", action: "restart", primary: true, checked: true },
  downloadFailed: { status: "the download failed", button: "Try again", action: "check" },
  manualUpdate: { status: "an update is available on the website", button: "Check now", action: "check" },
  unsupportedSystem: { status: "this system is no longer supported", button: null },
  otherInstanceHandlingUpdates: { status: "another copy is updating", button: null },
  policyDisabled: { status: "updates are turned off", button: null },
  noUpdater: { status: "updates are handled elsewhere", button: null },
  internalError: { status: "updates are not working right now", button: "Try again", action: "check" },
  restarting: { status: "restarting…", button: null },
};

function when(ms) {
  if (!ms) {
    return null;
  }
  let date = new Date(ms);
  let now = new Date();
  let time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  if (date.toDateString() === now.toDateString()) {
    return `checked today ${time}`;
  }
  let yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `checked yesterday ${time}`;
  }
  return `checked ${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

function lastCheck() {
  let ours = Number(Services.prefs.getStringPref(LAST_CHECK_PREF, "0"));
  let background = Services.prefs.getIntPref("app.update.lastUpdateTime.background-update-timer", 0) * 1000;
  return Math.max(ours, background);
}

class HexlineUpdateRow extends HTMLElement {
  #value = "";

  get value() {
    return this.#value;
  }

  set value(panel) {
    this.#value = panel ?? "";
    if (PANELS[this.#value]?.checked) {
      Services.prefs.setStringPref(LAST_CHECK_PREF, String(Date.now()));
    }
    this.render();
  }

  connectedCallback() {
    if (!this.titleEl) {
      this.titleEl = document.createElementNS(XHTML, "span");
      this.titleEl.className = "hexline-update-title";
      this.descEl = document.createElementNS(XHTML, "span");
      this.descEl.className = "hexline-update-desc";
      let text = document.createElementNS(XHTML, "span");
      text.className = "hexline-update-text";
      text.append(this.titleEl, this.descEl);
      this.button = document.createElementNS(XHTML, "button");
      this.button.className = "hexline-update-button";
      this.button.addEventListener("click", () => this.act());
      this.append(text, this.button);
    }
    this.render();
  }

  act() {
    let updater = window.gAppUpdater;
    let action = PANELS[this.#value]?.action ?? "check";
    if (!updater) {
      return;
    }
    if (action === "download") {
      updater.startDownload();
    } else if (action === "restart") {
      updater.buttonRestartAfterDownload();
    } else {
      updater.checkForUpdates();
    }
  }

  render() {
    if (!this.titleEl) {
      return;
    }
    let display = AppConstants.MOZ_APP_VERSION_DISPLAY;
    let brand = "Hexline Browser";
    this.titleEl.textContent = `${brand} ${display}`;
    let panel = PANELS[this.#value] ?? PANELS.checkForUpdates;
    let parts = [`Based on Firefox ${Services.appinfo.platformVersion}`];
    let checked = when(lastCheck());
    if (checked) {
      parts.push(checked);
    }
    if (panel.status) {
      parts.push(panel.status);
    }
    this.descEl.textContent = parts.join(" · ");
    this.button.hidden = !panel.button;
    this.button.textContent = panel.button ?? "";
    this.button.disabled = !!panel.disabled;
    this.button.classList.toggle("primary", !!panel.primary);
  }
}
customElements.define("hexline-update-row", HexlineUpdateRow);

SettingGroupManager.registerGroups({
  hexlineUpdates: {
    l10nId: "hexline-updates-group",
    headingLevel: 2,
    items: [
      {
        id: "updatesManagedByOS",
        l10nId: "update-application-updates-managed-by-os",
        control: "moz-message-bar",
        controlAttrs: { role: "status" },
      },
      {
        id: "updateState",
        control: "hexline-update-row",
      },
      {
        id: "showUpdateHistory",
        l10nId: "update-history-2",
        control: "moz-box-button",
      },
    ],
  },
  hexlineUpdateInstall: {
    l10nId: "update-application-installation",
    headingLevel: 2,
    items: [
      {
        id: "updateSettingCrossUserWarning",
        control: "moz-message-bar",
        l10nId: "update-application-warning-cross-user-setting-2",
        controlAttrs: { role: "status" },
      },
      {
        id: "updateRadioGroup",
        control: "moz-radio-group",
        l10nId: "update-application-radio-group",
        options: [
          {
            id: "autoDesktop",
            value: true,
            l10nId: "update-application-auto-2",
            items: [{ id: "backgroundUpdate", l10nId: "update-application-background-enabled" }],
          },
          { id: "manualDesktop", value: false, l10nId: "update-application-check-choose-2" },
        ],
      },
      {
        id: "showUpdatePrompts",
        l10nId: "update-application-suppress-prompts-2",
      },
    ],
  },
});
