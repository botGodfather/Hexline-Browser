/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global ExtensionAPI, ChromeUtils, Services, Ci, IOUtils */

// Clear my sins' privileged helper (an experiment API, available only to the built-in Hexline MultiTool).
// Each call takes plain hostnames and does nothing for an empty list.

"use strict";

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

function validHosts(list) {
  if (!Array.isArray(list)) throw new Error("Expected a list of hostnames.");
  return [...new Set(list.map(h => String(h).toLowerCase()).filter(h => HOST.test(h)))];
}

// Experiment scripts run in a sandbox without the URL global, so hosts come from the IO service.
function hostOf(url) {
  try { return Services.io.newURI(url).host.toLowerCase(); } catch { return null; }
}

const sessionStore = () => ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs").SessionStore;

// Every page address in a piece of session data (tab entries, their frames, closed tabs and groups). A tab that was
// still loading when the browser closed has no entry for its page yet, only the address it was going to
// (userTypedValue).
const URL_KEYS = new Set(["url", "originalURI", "userTypedValue"]);
function urlsIn(data, out = []) {
  if (Array.isArray(data)) { for (const d of data) urlsIn(d, out); }
  else if (data && typeof data === "object") {
    for (const [k, v] of Object.entries(data)) {
      if (URL_KEYS.has(k) && typeof v === "string") out.push(v);
      else if (v && typeof v === "object") urlsIn(v, out);
    }
  }
  return out;
}

// Whether session data holds a page on one of the given hosts (exact hostnames, as the caller flagged them).
const holdsHost = (data, set) => urlsIn(data).some(u => set.has(hostOf(u)));

// The Library's History page asks for a run through these topics (its "Clear my sins" button); the add-on answers
// on the result topic. The add-on also keeps a short status (which categories are on) in a pref for that page.
const REQUEST_TOPIC = "hexline-clear-my-sins:request";
const RESULT_TOPIC = "hexline-clear-my-sins:result";
const STATUS_PREF = "hexline.clearMySins.status";
const LIBRARY_URL = "chrome://browser/content/hexline/library.html";
const { EventManager } = (globalThis.ExtensionCommon ?? ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs").ExtensionCommon);

this.clearMySins = class extends ExtensionAPI {
  getAPI(context) {
    return {
      clearMySins: {
        onRunRequested: new EventManager({
          context,
          name: "clearMySins.onRunRequested",
          register: fire => {
            const observer = (subject, topic, data) => fire.async(String(data ?? ""));
            Services.obs.addObserver(observer, REQUEST_TOPIC);
            return () => Services.obs.removeObserver(observer, REQUEST_TOPIC);
          },
        }).api(),

        async reportResult(id, result) {
          Services.obs.notifyObservers(null, RESULT_TOPIC, JSON.stringify({ id: String(id), result: String(result) }));
        },

        async setStatus(status) {
          Services.prefs.setStringPref(STATUS_PREF, String(status));
        },

        async openHistory() {
          const win = Services.wm.getMostRecentWindow("navigator:browser");
          if (!win) return;
          const url = `${LIBRARY_URL}?kind=history`;
          const tab = win.gBrowser.tabs.find(t => t.linkedBrowser.currentURI?.spec.startsWith(LIBRARY_URL));
          if (tab) {
            win.gBrowser.selectedTab = tab;
            tab.linkedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
          } else {
            win.openTrustedLinkIn(url, "tab");
          }
          win.focus();
        },

        async baseDomains(hosts) {
          // The registrable domain (eTLD+1) of each host, in order; the host itself when it has none (e.g. an IP).
          if (!Array.isArray(hosts)) throw new Error("Expected a list of hostnames.");
          return hosts.map(raw => {
            const h = String(raw).toLowerCase();
            if (!HOST.test(h)) return "";
            try { return Services.eTLD.getBaseDomainFromHost(h); } catch { return h; }
          });
        },

        async loginsUnlocked() {
          // False while a primary password is set and not yet entered: reading logins would ask for it.
          return Services.logins.isLoggedIn;
        },

        async sessionRestored() {
          await sessionStore().promiseAllWindowsRestored;
        },

        async sessionUrls() {
          // Addresses in recently closed tabs and windows, closed and saved tab groups, and the previous session.
          const ss = sessionStore();
          const data = [ss.getClosedWindowData(), ss.getSavedTabGroups(), ss.getCurrentState().lastSessionState ?? null];
          for (const isPrivate of [false, true]) {
            for (const win of ss.getWindows({ private: isPrivate })) data.push(ss.getClosedTabDataForWindow(win));
          }
          return [...new Set(urlsIn(data))];
        },

        async forgetClosedHosts(hosts) {
          // Forgets every recently closed tab, closed window, closed or saved tab group that holds a page on these hosts.
          const set = new Set(validHosts(hosts));
          if (!set.size) return 0;
          const ss = sessionStore();
          let forgotten = 0;
          const forget = fn => { try { fn(); forgotten++; } catch (e) { console.error(e); } };
          for (const isPrivate of [false, true]) {
            for (const win of ss.getWindows({ private: isPrivate })) {
              const flagged = ss.getClosedTabDataForWindow(win).filter(t => holdsHost(t, set));
              const groups = new Set(flagged.map(t => t.closedInTabGroupId).filter(Boolean));
              for (const id of groups) forget(() => ss.forgetClosedTabGroup(win, id));
              for (const t of flagged) if (!t.closedInTabGroupId) forget(() => ss.forgetClosedTabById(t.closedId, win));
            }
          }
          for (const w of ss.getClosedWindowData()) {
            const source = { sourceClosedId: w.closedId };
            if (holdsHost(w.tabs ?? [], set)) { forget(() => ss.forgetClosedWindowById(w.closedId)); continue; }
            for (const g of w.closedGroups ?? []) if (holdsHost(g, set)) forget(() => ss.forgetClosedTabGroup(source, g.id));
            for (const t of w._closedTabs ?? []) if (holdsHost(t, set)) forget(() => ss.forgetClosedTabById(t.closedId, source));
          }
          for (const g of ss.getSavedTabGroups()) if (holdsHost(g, set)) forget(() => ss.forgetSavedTabGroup(g.id, "user-deleted"));
          return forgotten;
        },

        async loginHosts() {
          const logins = await Services.logins.getAllLogins();
          return [...new Set(logins.map(l => hostOf(l.origin)).filter(Boolean))];
        },

        async removeLogins(hosts) {
          const set = new Set(validHosts(hosts));
          if (!set.size) return 0;
          let removed = 0;
          for (const login of await Services.logins.getAllLogins()) {
            if (set.has(hostOf(login.origin)) || set.has(hostOf(login.formActionOrigin))) {
              await Services.logins.removeLoginAsync(login);
              removed++;
            }
          }
          return removed;
        },

        async deleteSiteData(baseDomains) {
          const flags = Ci.nsIClearDataService.CLEAR_COOKIES_AND_SITE_DATA | Ci.nsIClearDataService.CLEAR_ALL_CACHES;
          let cleared = 0;
          for (const site of validHosts(baseDomains)) {
            // Only registrable domains: never a public suffix such as co.uk or github.io.
            let base;
            try { base = Services.eTLD.getBaseDomainFromHost(site); } catch { continue; }
            if (base !== site) continue;
            // Covers partitioned data too: everything stored under or for this site, in every partition. Not a "user
            // request": with one, Firefox also logs out of every site and drops every connection (auth caches have no
            // per-site clearing).
            await new Promise(resolve => Services.clearData.deleteDataFromSite(site, {}, false, flags, resolve));
            cleared++;
          }
          return cleared;
        },

        async forgetPreviousSession(hosts) {
          // Forgets "Restore Previous Session" only when the previous session holds a page on one of these hosts.
          const set = new Set(validHosts(hosts));
          const ss = sessionStore();
          if (!set.size || !ss.canRestoreLastSession) return false;
          if (!holdsHost(ss.getCurrentState().lastSessionState ?? null, set)) return false;
          ss.canRestoreLastSession = false;
          return true;
        },

        async refreshBookmarkBackups() {
          const { PlacesBackups } = ChromeUtils.importESModule("resource://gre/modules/PlacesBackups.sys.mjs");
          await PlacesBackups.create(undefined, true);
          const files = await PlacesBackups.getBackupFiles();
          const newest = await PlacesBackups.getMostRecentBackup();
          for (const file of files) {
            if (file !== newest) await IOUtils.remove(file, { ignoreAbsent: true });
          }
          // PlacesBackups caches its file list; drop it so Library › Restore lists only the new backup.
          PlacesBackups._backupFiles = null;
        },
      },
    };
  }
};
