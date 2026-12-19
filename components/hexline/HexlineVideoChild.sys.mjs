/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A video page (a link straight to a video file) that hasn't started after a moment shows how much of the file has
// loaded, under the spinner. A server that can't send parts of a file (no "Accept-Ranges: bytes") makes the browser
// download the whole video before it can play one whose index is at the end; the page says so, so a long wait
// doesn't look broken. Gone once the video can play, or fails.

const SHOW_AFTER_MS = 1500;
const XHTML = "http://www.w3.org/1999/xhtml";

function megabytes(bytes) {
  let mb = bytes / 1e6;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export class HexlineVideoChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type !== "DOMDocElementInserted" || this.listener) {
      return;
    }
    let document = this.document;
    if (this.browsingContext.parent || !document?.contentType.startsWith("video/")) {
      return;
    }
    // The page's <video> is added just after its root element, so it's looked up when the bar is due.
    this.loaded = 0;
    this.total = -1;
    this.listener = {
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
      onProgressChange: (webProgress, request, curSelf, maxSelf) => {
        this.loaded = curSelf;
        this.total = maxSelf;
        this.update();
      },
    };
    this.webProgress = this.docShell.QueryInterface(Ci.nsIWebProgress);
    this.webProgress.addProgressListener(this.listener, Ci.nsIWebProgress.NOTIFY_PROGRESS);
    // Media events don't bubble, so they're caught on the way down.
    let done = () => this.stop();
    document.addEventListener("loadedmetadata", done, { capture: true, once: true });
    document.addEventListener("error", done, { capture: true, once: true });
    this.contentWindow.addEventListener("pagehide", done, { once: true });
    this.timer = this.contentWindow.setTimeout(() => this.show(), SHOW_AFTER_MS);
  }

  show() {
    this.timer = null;
    let video = this.document?.querySelector("video");
    if (!this.listener || !video || video.readyState > 0 || video.error) {
      this.stop();
      return;
    }
    let document = this.document;
    let el = (tag, style) => {
      let e = document.createElementNS(XHTML, tag);
      e.style.cssText = style;
      return e;
    };
    let box = el(
      "div",
      "position:fixed;left:50%;top:calc(50% + 95px);transform:translateX(-50%);width:300px;" +
        "font:13px/1.4 system-ui,sans-serif;color:#d6d6dc;text-align:center;"
    );
    this.text = el("div", "");
    let track = el("div", "height:4px;margin-top:8px;border-radius:2px;background:rgba(255,255,255,.15);overflow:hidden;");
    this.bar = el("div", "height:100%;width:0;background:#6d4aff;transition:width .3s;");
    track.append(this.bar);
    box.append(this.text, track);
    if (!this.acceptsRanges()) {
      let note = el("div", "margin-top:8px;color:#9a9aa6;font-size:12px;");
      note.textContent = "This server sends the whole file before it can play.";
      box.append(note);
    }
    box.id = "hexline-video-loading";
    box.setAttribute("role", "status");
    document.body.append(box);
    this.box = box;
    this.update();
  }

  acceptsRanges() {
    try {
      let channel = this.docShell.currentDocumentChannel.QueryInterface(Ci.nsIHttpChannel);
      return /\bbytes\b/i.test(channel.getResponseHeader("Accept-Ranges"));
    } catch (e) {
      return false;
    }
  }

  update() {
    if (!this.box) {
      return;
    }
    let known = this.total > 0;
    this.text.textContent = known
      ? `Loading video… ${megabytes(this.loaded)} of ${megabytes(this.total)}`
      : `Loading video… ${megabytes(this.loaded)}`;
    this.bar.style.width = known ? `${Math.min(100, (this.loaded / this.total) * 100)}%` : "0";
  }

  stop() {
    if (this.timer) {
      this.contentWindow?.clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.listener) {
      try {
        this.webProgress.removeProgressListener(this.listener);
      } catch (e) {
        // The page is already gone.
      }
      this.listener = null;
    }
    this.box?.remove();
    this.box = null;
  }

  didDestroy() {
    this.stop();
  }
}
