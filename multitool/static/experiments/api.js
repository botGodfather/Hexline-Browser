/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global ExtensionAPI, ChromeUtils, Services, Ci */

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

this.clearMySins = class extends ExtensionAPI {
  getAPI() {
    return {
      clearMySins: {
        async baseDomains(hosts) {
          // The registrable domain (eTLD+1) of each host, in order; the host itself when it has none (e.g. an IP).
          if (!Array.isArray(hosts)) throw new Error("Expected a list of hostnames.");
          return hosts.map(raw => {
            const h = String(raw).toLowerCase();
            if (!HOST.test(h)) return "";
            try { return Services.eTLD.getBaseDomainFromHost(h); } catch { return h; }
          });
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
          for (const site of validHosts(baseDomains)) {
            // Covers partitioned data too: everything stored under or for this site, in every partition.
            await new Promise(resolve => Services.clearData.deleteDataFromSite(site, {}, true, flags, resolve));
          }
        },

        async forgetPreviousSession(hosts) {
          // Firefox doesn't expose the previous session's contents, so it is forgotten whenever this run found flagged sites.
          if (!validHosts(hosts).length) return false;
          const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
          if (!SessionStore.canRestoreLastSession) return false;
          SessionStore.canRestoreLastSession = false;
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
