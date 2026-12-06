/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global ExtensionAPI, ChromeUtils, Cu */

// The MultiTool's ad blocker, extension-process half. The blocking itself is done by the uBlock Origin that ships
// inside Hexline; this reaches its background page (same process) and uses uBlock's own functions for the sites where
// ads are allowed, the filter lists, the per-page counts and the element picker. Made for the uBlock version Hexline
// ships (1.77): anything missing gives a clear error rather than a wrong result.
// uBlock is a system add-on and can't be turned off, so "off" pauses it: one trusted-site rule that matches every web
// page (PAUSE), kept out of the list of sites the user allowed. The on/off pref and opening uBlock's dashboard are in
// the main process (adblock-parent.js).

"use strict";

const UBLOCK_ID = "uBlock0@raymondhill.net";
const { ExtensionPageChild } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPageChild.sys.mjs");
const { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");

// uBlock's background page window and its µBlock object, once it's ready.
async function ublock() {
  for (const c of ExtensionPageChild.extensionContexts.values()) {
    if (c.extension?.id === UBLOCK_ID && c.viewType === "background" && c.contentWindow) {
      const w = c.contentWindow.wrappedJSObject;
      const µb = w.µBlock;
      if (µb) {
        await µb.isReadyPromise;
        return { w, µb };
      }
    }
  }
  throw new ExtensionUtils.ExtensionError("The ad blocker isn't running.");
}

const PAUSE = "/^https?:/";
const isWebPage = url => /^https?:\/\//.test(String(url));

this.adBlocker = class extends ExtensionAPI {
  getAPI() {
    return {
      adBlocker: {
        // Sites where ads are allowed (uBlock's trusted sites, without its built-in ones) and the selected lists.
        async state() {
          const { µb } = await ublock();
          const builtIn = new Set([...Array.from(µb.defaultTrustedSiteDirectives), PAUSE]);
          return {
            allowed: Array.from(µb.trustedSites.toLines()).filter(l => !builtIn.has(l)),
            lists: Array.from(µb.selectedFilterLists),
          };
        },

        async setAllowed(lines) {
          const { w, µb } = await ublock();
          const paused = Array.from(µb.trustedSites.toLines()).includes(PAUSE);
          const all = [...Array.from(µb.defaultTrustedSiteDirectives), ...(paused ? [PAUSE] : []), ...lines.map(String).filter(l => l !== PAUSE)];
          µb.trustedSites.fromText(all.join("\n"));
          µb.saveWhitelist();
          w.vAPI.net.handlerBehaviorChanged();
        },

        // Off: nothing is blocked anywhere (the PAUSE rule); on: back to normal, the allowed sites untouched.
        async setPaused(paused) {
          const { w, µb } = await ublock();
          const lines = Array.from(µb.trustedSites.toLines()).filter(l => l !== PAUSE);
          if (paused) lines.push(PAUSE);
          µb.trustedSites.fromText(lines.join("\n"));
          µb.saveWhitelist();
          w.vAPI.net.handlerBehaviorChanged();
        },

        // Turns on exactly `keys` among the lists the MultiTool shows (`managed`); other lists stay as they are.
        async setLists(keys, managed) {
          const { w, µb } = await ublock();
          const shown = new Set(managed.map(String));
          const wanted = Array.from(µb.selectedFilterLists).filter(k => !shown.has(k)).concat(keys.map(String));
          µb.applyFilterListSelection(Cu.cloneInto({ toSelect: [...new Set(wanted)] }, w));
          await µb.loadFilterLists();
        },

        // The page in a tab: whether ads are allowed on its site, and how many requests were blocked on it.
        async tabState(tabId, url) {
          if (!isWebPage(url)) return { page: false, allowed: false, blocked: 0 };
          const { µb } = await ublock();
          const store = µb.pageStoreFromTabId(tabId);
          return { page: true, allowed: µb.isTrustedSite(url) === true, blocked: store?.counts?.blocked?.any ?? 0 };
        },

        async allowOnSite(tabId, url, allowed) {
          if (!isWebPage(url)) return;
          const { µb } = await ublock();
          const store = µb.pageStoreFromTabId(tabId);
          if (store) {
            store.toggleTrustedStatus(url, "site", allowed);
            µb.updateToolbarIcon(tabId, 0b111);
          } else {
            µb.toggleTrustedStatus(url, "site", allowed);
          }
        },

        // uBlock's element picker on the page: click something to hide it on that site from now on.
        async pickElement(tabId) {
          const { µb } = await ublock();
          µb.epickerArgs.mouse = false;
          await µb.elementPickerExec(tabId, 0);
        },
      },
    };
  }
};
