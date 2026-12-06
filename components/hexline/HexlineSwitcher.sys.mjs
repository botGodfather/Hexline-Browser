/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Ctrl+Tab tab switcher (Hexline Browser design canvas: "Ctrl+Tab tab switcher"): the current workspace's tabs in
// last-used order as cards with thumbnails. Hold Ctrl; Tab moves on, Shift+Tab back; letting go of Ctrl switches;
// Esc cancels. Thumbnails are taken while a tab is on screen, since background tabs aren't drawn.

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const ENABLED_PREF = "hexline.switcher.enabled";
const VOL = "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7";
const CARD_W = 196;
const THUMB_H = 112;
const MONO_COLOURS = ["#6d4aff", "#1f6feb", "#2a9468", "#e66000", "#c2410c", "#0b5394", "#6557d2", "#24292f"];

function html(document, tag, attrs = {}, ...children) {
  let el = document.createElementNS(XHTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (v == null) {
      continue;
    }
    if (k === "class") {
      el.className = v;
    } else if (k.startsWith("on")) {
      el.addEventListener(k.slice(2), v);
    } else {
      el.setAttribute(k, v);
    }
  }
  el.append(...children.filter(c => c != null));
  return el;
}

function svg(document, d, size) {
  let el = document.createElementNS(SVG, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("width", size);
  el.setAttribute("height", size);
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("class", "hexline-ic");
  el.style.strokeWidth = 1.75;
  let path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  el.append(path);
  return el;
}

export const HexlineSwitcher = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineSwitcher) {
      return;
    }
    window.__hexlineSwitcher = new WindowSwitcher(window);
  },
};

class WindowSwitcher {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    this.thumbs = new WeakMap();
    this.tabs = null;
    let { gBrowser } = window;
    window.addEventListener("keydown", e => this.onKeyDown(e), true);
    window.addEventListener("keyup", e => this.onKeyUp(e), true);
    window.addEventListener("blur", () => this.close(false));
    // Keep a fresh picture of each tab while it is on screen.
    let snap = () => window.setTimeout(() => this.capture(gBrowser.selectedTab), 700);
    gBrowser.tabContainer.addEventListener("TabSelect", snap);
    gBrowser.addProgressListener({
      onStateChange: (webProgress, request, flags) => {
        if (webProgress.isTopLevel && flags & Ci.nsIWebProgressListener.STATE_STOP) {
          snap();
        }
      },
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    });
  }

  async capture(tab) {
    let browser = tab?.linkedBrowser;
    if (!browser || !tab.selected || browser.isRemoteBrowser === undefined) {
      return;
    }
    try {
      let rect = browser.getBoundingClientRect();
      let scale = (CARD_W * 2) / Math.max(1, rect.width);
      let bitmap = await browser.drawSnapshot(0, 0, rect.width, rect.width * (THUMB_H / CARD_W), scale, "white");
      this.thumbs.set(tab, bitmap);
    } catch {}
  }

  onKeyDown(e) {
    if (e.key === "Escape" && this.tabs) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close(false);
      return;
    }
    if (e.key !== "Tab" || !e.ctrlKey || e.altKey || e.metaKey || !Services.prefs.getBoolPref(ENABLED_PREF, true)) {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!this.tabs) {
      this.open(e.shiftKey);
    } else {
      this.move(e.shiftKey ? -1 : 1);
    }
  }

  onKeyUp(e) {
    if (this.tabs && e.key === "Control") {
      this.close(true);
    }
  }

  async open(backwards) {
    let { gBrowser } = this.window;
    let tabs = gBrowser.visibleTabs.filter(t => !t.closing);
    if (tabs.length < 2) {
      return;
    }
    tabs.sort((a, b) => (b.selected ? 1 : 0) - (a.selected ? 1 : 0) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    this.tabs = tabs;
    this.index = backwards ? tabs.length - 1 : 1;
    await this.capture(gBrowser.selectedTab);
    if (!this.tabs) {
      return;
    }
    this.build();
    this.render();
  }

  move(delta) {
    this.index = (this.index + delta + this.tabs.length) % this.tabs.length;
    this.render();
  }

  close(commit) {
    if (!this.tabs) {
      return;
    }
    let tab = this.tabs[this.index];
    this.tabs = null;
    this.root?.remove();
    this.root = null;
    if (commit && tab && !tab.closing) {
      this.window.gBrowser.selectedTab = tab;
    }
  }

  build() {
    let doc = this.document;
    this.cards = html(doc, "div", { class: "hexline-switch-cards" });
    this.position = html(doc, "span", { class: "hexline-switch-pos" });
    let ws = this.window.__hexlineWorkspaces;
    let pill = null;
    if (ws && !ws.isPrivate) {
      let w = ws.workspace();
      pill = html(doc, "span", { class: "hexline-switch-pill" }, `${w.icon} ${w.name}`);
      pill.style.color = w.color;
      let n = parseInt(w.color.slice(1), 16);
      pill.style.background = `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.14)`;
    }
    let kbd = (keys, label) =>
      html(doc, "span", { class: "hexline-switch-hint" }, ...keys.split(" + ").map(k => html(doc, "kbd", {}, k)), label);
    let change = html(
      doc,
      "button",
      {
        class: "hexline-switch-link",
        onclick: () => {
          this.close(false);
          this.window.openPreferences("paneTabsBrowsing");
        },
      },
      "change in Settings"
    );
    this.root = html(
      doc,
      "div",
      { id: "hexline-switcher", onmousedown: e => e.target === this.root && this.close(false) },
      html(
        doc,
        "div",
        { class: "hexline-switch-panel", role: "listbox", "aria-label": "Recent tabs" },
        html(doc, "div", { class: "hexline-switch-head" }, html(doc, "span", { class: "hexline-switch-title" }, "Recent tabs"), pill, this.position),
        this.cards,
        html(
          doc,
          "div",
          { class: "hexline-switch-foot" },
          kbd("CTRL", "hold"),
          kbd("TAB", "next"),
          kbd("SHIFT TAB", "back"),
          html(doc, "span", {}, "release Ctrl to switch"),
          html(doc, "span", { class: "hexline-spacer" }),
          html(doc, "span", {}, "Order: last used · ", change)
        )
      )
    );
    doc.documentElement.append(this.root);
  }

  thumb(tab) {
    let doc = this.document;
    let box = html(doc, "div", { class: "hexline-switch-thumb" });
    let bitmap = this.thumbs.get(tab);
    if (bitmap) {
      let canvas = html(doc, "canvas", { width: bitmap.width, height: bitmap.height });
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      box.append(canvas);
    } else {
      // Not on screen since it was loaded: the design's page sketch instead of a picture.
      box.classList.add("sketch");
      box.append(html(doc, "span", { class: "l1" }), html(doc, "span", { class: "l2" }), html(doc, "span", { class: "l3" }), html(doc, "span", { class: "block" }));
    }
    if (tab.soundPlaying) {
      box.append(html(doc, "span", { class: "hexline-switch-audio" }, svg(doc, VOL, 12)));
    }
    return box;
  }

  get icons() {
    return ChromeUtils.importESModule("resource:///modules/hexline/HexlineIcons.sys.mjs").HexlineIcons;
  }

  favicon(tab) {
    let doc = this.document;
    let mono = () => {
      let letter = (tab.label || "?").trim().charAt(0).toUpperCase();
      let span = html(doc, "span", { class: "hexline-switch-favicon mono" }, letter);
      span.style.background = MONO_COLOURS[letter.charCodeAt(0) % MONO_COLOURS.length];
      return span;
    };
    let src = tab.getAttribute("image");
    if (src) {
      let img = html(doc, "img", { class: "hexline-switch-favicon", src, alt: "" });
      img.addEventListener("load", () => this.icons.fixContrast(img), { once: true });
      return img;
    }
    // Not loaded yet (a restored tab): the site's icon all the same.
    return this.icons.img(doc, tab.linkedBrowser.currentURI?.spec ?? "", { className: "hexline-switch-favicon", fallback: mono });
  }

  render() {
    let doc = this.document;
    let max = Math.max(2, Math.floor((this.window.innerWidth - 120) / (CARD_W + 12)));
    let count = Math.min(max, this.tabs.length);
    // Keep the selected card in view when there are more tabs than room.
    let start = Math.min(Math.max(0, this.index - Math.floor(count / 2)), this.tabs.length - count);
    this.cards.textContent = "";
    for (let i = start; i < start + count; i++) {
      let tab = this.tabs[i];
      let selected = i === this.index;
      this.cards.append(
        html(
          doc,
          "div",
          {
            class: `hexline-switch-card${selected ? " selected" : ""}`,
            role: "option",
            "aria-selected": String(selected),
            onclick: () => {
              this.index = i;
              this.close(true);
            },
          },
          this.thumb(tab),
          html(doc, "div", { class: "hexline-switch-caption" }, this.favicon(tab), html(doc, "span", { class: "hexline-switch-label" }, tab.label))
        )
      );
    }
    this.position.textContent = `${this.index + 1} OF ${this.tabs.length}`;
  }
}
