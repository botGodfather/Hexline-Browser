/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Links straight to a video file that file mirrors serve badly:
// - A server that labels an .mp4/.m4v/.webm file as a generic file (application/octet-stream and the like) made the
//   link download instead of play. Such a link now opens in the video player. A server that says it's an attachment
//   (Content-Disposition: attachment) still gets a download, and "Save Link As…" still saves.
// - A video page that can't start yet shows how much has loaded (HexlineVideoChild.sys.mjs).

// Generic types a server sends when it doesn't know (or say) what the file is.
const GENERIC_TYPES = new Set([
  "",
  "application/octet-stream",
  "binary/octet-stream",
  "application/x-octet-stream",
  "application/unknown",
  "application/x-unknown-content-type",
]);
const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm" };

export const HexlineVideo = {
  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "http-on-examine-response");
    Services.obs.addObserver(this, "http-on-examine-cached-response");
    Services.obs.addObserver(this, "http-on-examine-merged-response");
    try {
      ChromeUtils.registerWindowActor("HexlineVideo", {
        child: {
          esModuleURI: "resource:///modules/hexline/HexlineVideoChild.sys.mjs",
          events: { DOMDocElementInserted: {} },
        },
        matches: ["http://*/*", "https://*/*"],
        messageManagerGroups: ["browsers"],
        // Web pages' processes may run it: the child only reads its own page's download progress and draws in it.
        safeForUntrustedWebProcess: true,
      });
    } catch (e) {
      // Already registered (a second call): fine.
    }
  },

  observe(subject) {
    try {
      let channel = subject.QueryInterface(Ci.nsIHttpChannel);
      let type = this.videoTypeFor(channel);
      if (type) {
        channel.contentType = type;
      }
    } catch (e) {
      console.error("Hexline video link", e);
    }
  },

  // The video type a generic-typed top-level load should be shown as, or "" to leave it alone.
  videoTypeFor(channel) {
    if (channel.loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT) {
      return "";
    }
    let type = "";
    try {
      type = channel.getResponseHeader("Content-Type").split(";")[0].trim().toLowerCase();
    } catch (e) {
      // No Content-Type header.
    }
    if (!GENERIC_TYPES.has(type)) {
      return "";
    }
    try {
      if (channel.contentDisposition === Ci.nsIChannel.DISPOSITION_ATTACHMENT) {
        return "";
      }
    } catch (e) {
      // No Content-Disposition header.
    }
    let url = channel.URI;
    if (!(url instanceof Ci.nsIURL)) {
      return "";
    }
    return VIDEO_TYPES[url.fileExtension.toLowerCase()] ?? "";
  },
};
