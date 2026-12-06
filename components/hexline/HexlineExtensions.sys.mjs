/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The extensions built into Hexline Browser (browser/components/hexline/addons):
// - uBlock Origin blocks ads: it's the Hexline MultiTool's "Ad blocker". It's always running (it can't be removed, and
//   if anything turns it off it is turned back on); the MultiTool's switch pauses and resumes it instead.
// - Dark Reader is "Force dark pages". It follows the hexline.forceDark.enabled pref (Settings > Appearance).

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const UBLOCK_ID = "uBlock0@raymondhill.net";
export const DARK_READER_ID = "addon@darkreader.org";
export const FORCE_DARK_PREF = "hexline.forceDark.enabled";

export const HexlineExtensions = {
  _started: false,

  init() {
    if (this._started) {
      return;
    }
    this._started = true;
    Services.prefs.addObserver(FORCE_DARK_PREF, () => this.syncForceDark());
    lazy.AddonManager.addAddonListener({
      onDisabled: addon => {
        if (addon.id === UBLOCK_ID) {
          this.keepAdBlockerOn();
        } else if (addon.id === DARK_READER_ID) {
          // Turned off some other way (an extension, about:config tinkering): the setting follows.
          this._setPrefQuietly(false);
        }
      },
      onEnabled: addon => {
        if (addon.id === DARK_READER_ID) {
          this._setPrefQuietly(true);
        }
      },
    });
    lazy.AddonManager.readyPromise.then(async () => {
      this.keepAdBlockerOn();
      this.unpinBuiltIns();
      this.pinMultiTool();
      try {
        await this.installDarkReader();
      } catch (e) {
        console.error("Hexline: installing the built-in Dark Reader failed", e);
      }
      this.syncForceDark();
    });
  },

  // Dark Reader ships in resource://hexline-addons/dark-reader/ and is installed as an ordinary built-in add-on
  // (like the built-in themes): it can be turned off, but not removed. Same version again is a no-op.
  async installDarkReader() {
    let base = "resource://hexline-addons/dark-reader/";
    let manifest = JSON.parse(Cu.readUTF8URI(Services.io.newURI(base + "manifest.json")));
    await lazy.AddonManager.maybeInstallBuiltinAddon(DARK_READER_ID, manifest.version, base);
  },

  _setPrefQuietly(value) {
    if (Services.prefs.getBoolPref(FORCE_DARK_PREF, true) !== value) {
      Services.prefs.setBoolPref(FORCE_DARK_PREF, value);
    }
  },

  // uBlock Origin and Dark Reader start in the extensions panel, not on the toolbar. Their buttons appear whenever
  // the extensions get going, so each is moved the first time it shows up; after that the user's choice stands.
  unpinBuiltIns() {
    const IDS = ["ublock0_raymondhill_net-browser-action", "addon_darkreader_org-browser-action"];
    const DONE_PREF = "hexline.extensions.builtInsUnpinned";
    let saved = "";
    if (Services.prefs.getPrefType(DONE_PREF) === Services.prefs.PREF_BOOL) {
      // Version 0.2.10 kept a yes/no here; a yes means both were already handled.
      saved = Services.prefs.getBoolPref(DONE_PREF) ? IDS.join(",") : "";
      Services.prefs.clearUserPref(DONE_PREF);
    } else {
      saved = Services.prefs.getStringPref(DONE_PREF, "");
    }
    let done = new Set(saved.split(",").filter(Boolean));
    let move = id => {
      if (!IDS.includes(id) || done.has(id)) {
        return;
      }
      let placement = lazy.CustomizableUI.getPlacementOfWidget(id);
      if (!placement) {
        return;
      }
      done.add(id);
      Services.prefs.setStringPref(DONE_PREF, [...done].join(","));
      if (placement.area === lazy.CustomizableUI.AREA_NAVBAR) {
        lazy.CustomizableUI.addWidgetToArea(id, lazy.CustomizableUI.AREA_ADDONS);
      }
    };
    if (IDS.every(id => done.has(id))) {
      return;
    }
    lazy.CustomizableUI.addListener({
      onWidgetAdded: id => lazy.setTimeout(() => move(id), 0),
      onWidgetAfterCreation: id => lazy.setTimeout(() => move(id), 0),
    });
    IDS.forEach(move);
  },

  // Hexline MultiTool (Clear my sins) sits on the toolbar, after the extensions button (design: the violet hexagon).
  // Once; after that the user's choice in the extensions panel stands.
  pinMultiTool() {
    const ID = "multitool_rosvold_dev-browser-action";
    const DONE_PREF = "hexline.extensions.multitoolPinned";
    if (Services.prefs.getBoolPref(DONE_PREF, false)) {
      return;
    }
    let pin = () => {
      let placement = lazy.CustomizableUI.getPlacementOfWidget(ID);
      if (!placement) {
        return false;
      }
      Services.prefs.setBoolPref(DONE_PREF, true);
      if (placement.area !== lazy.CustomizableUI.AREA_NAVBAR) {
        lazy.CustomizableUI.addWidgetToArea(ID, lazy.CustomizableUI.AREA_NAVBAR);
      }
      return true;
    };
    if (pin()) {
      return;
    }
    let listener = {
      onWidgetAdded: id => id === ID && lazy.setTimeout(() => pin() && lazy.CustomizableUI.removeListener(listener), 0),
      onWidgetAfterCreation: id => id === ID && lazy.setTimeout(() => pin() && lazy.CustomizableUI.removeListener(listener), 0),
    };
    lazy.CustomizableUI.addListener(listener);
  },

  async keepAdBlockerOn() {
    let addon = await lazy.AddonManager.getAddonByID(UBLOCK_ID);
    if (addon?.userDisabled) {
      await addon.enable();
    }
  },

  async syncForceDark() {
    let wanted = Services.prefs.getBoolPref(FORCE_DARK_PREF, true);
    let addon = await lazy.AddonManager.getAddonByID(DARK_READER_ID);
    if (!addon) {
      return;
    }
    if (wanted && addon.userDisabled) {
      await addon.enable();
    } else if (!wanted && !addon.userDisabled) {
      await addon.disable();
    }
  },
};
