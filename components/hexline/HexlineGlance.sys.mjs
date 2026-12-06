/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Glance (Hexline Browser design canvas: "Glance: preview a link"): Shift+click on a link opens it in a large
// preview over the dimmed window, with buttons to close it, keep it as a tab, put it in split view or copy the link.
// Shift+click used to open a new window; hexline.glance.enabled = false brings that back. Esc or a click on the
// dimmed area closes the preview.

const PREF = "hexline.glance.enabled";
const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  x: "M18 6 6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  split: "M4 5h16v14H4zM12 5v14",
  link: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
};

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

function html(document, tag, attrs = {}, ...children) {
  let el = document.createElementNS(XHTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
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

export const HexlineGlance = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineGlance) {
      return;
    }
    window.__hexlineGlance = new WindowGlance(window);
  },
};

class WindowGlance {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    let original = window.openLinkIn;
    // Shift+click on a link in a page arrives here as "window" from the click handler, the only caller that marks
    // its params with textDirectiveUserActivation and an openerBrowser (context-menu "Open in New Window" doesn't).
    window.openLinkIn = (url, where, params = {}) => {
      if (
        where === "window" &&
        params?.textDirectiveUserActivation &&
        params?.openerBrowser &&
        Services.prefs.getBoolPref(PREF, true) &&
        /^https?:/i.test(url)
      ) {
        this.open(url, params);
        return null;
      }
      return original.call(window, url, where, params);
    };
    window.addEventListener("keydown", e => {
      if (e.key === "Escape" && this.url) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    }, true);
  }

  build() {
    let doc = this.document;
    this.host = html(doc, "span", { class: "hexline-glance-host" });
    this.siteIcon = svg(doc, ICONS.lock, 13);
    this.body = doc.createXULElement("vbox");
    this.body.className = "hexline-glance-body";
    let button = (label, d, onClick, extra = "") =>
      html(doc, "button", { class: `hexline-glance-action ${extra}`, "aria-label": label, title: label, onclick: onClick }, svg(doc, d, 16));
    this.root = html(
      doc,
      "div",
      { id: "hexline-glance", role: "dialog", "aria-label": "Link preview" },
      html(doc, "div", { class: "hexline-glance-scrim", onclick: () => this.close() }),
      html(
        doc,
        "div",
        { class: "hexline-glance-frame" },
        html(
          doc,
          "div",
          { class: "hexline-glance-card" },
          html(doc, "div", { class: "hexline-glance-bar" }, this.siteIcon, this.host),
          this.body
        ),
        html(
          doc,
          "div",
          { class: "hexline-glance-actions" },
          button("Close preview", ICONS.x, () => this.close(), "close"),
          button("Open in new tab", ICONS.plus, () => this.toTab(false)),
          button("Open in split view", ICONS.split, () => this.toTab(true)),
          button("Copy link", ICONS.link, () => this.copy())
        )
      )
    );
    doc.documentElement.append(this.root);
  }

  open(url, params) {
    if (!this.root) {
      this.build();
    }
    this.close();
    this.url = url;
    this.params = params;
    let uri = Services.io.newURI(url);
    this.host.textContent = uri.displayHostPort + (uri.filePath === "/" ? "" : uri.filePath);
    this.siteIcon.firstChild.setAttribute("d", uri.schemeIs("https") ? ICONS.lock : ICONS.globe);
    this.siteIcon.classList.toggle("secure", uri.schemeIs("https"));
    // Start the preview beside the sidebar (and an open web panel), like the design.
    let sidebar = this.document.getElementById("sidebar-container");
    let panel = this.document.getElementById("hexline-webpanel");
    let left = Math.max(sidebar?.getBoundingClientRect().right ?? 0, panel && !panel.hidden ? panel.getBoundingClientRect().right : 0);
    this.root.style.setProperty("--glance-left", `${Math.round(left) + 60}px`);

    let browser = this.document.createXULElement("browser");
    browser.setAttribute("maychangeremoteness", "true");
    browser.setAttribute("messagemanagergroup", "hexline-glance");
    browser.setAttribute("nodefaultsrc", "true");
    browser.setAttribute("remote", "true");
    browser.setAttribute("type", "content");
    browser.setAttribute("flex", "1");
    this.body.append(browser);
    this.browser = browser;
    browser.fixupAndLoadURIString(url, {
      triggeringPrincipal: params.triggeringPrincipal ?? Services.scriptSecurityManager.createNullPrincipal({}),
      referrerInfo: params.referrerInfo,
    });
    this.document.documentElement.setAttribute("hexline-glance", "true");
  }

  close() {
    this.browser?.remove();
    this.browser = null;
    this.url = null;
    this.document.documentElement.removeAttribute("hexline-glance");
  }

  toTab(split) {
    let { gBrowser } = this.window;
    let url = this.url;
    let params = this.params;
    this.close();
    let current = gBrowser.selectedTab;
    let tab = gBrowser.addTab(url, {
      triggeringPrincipal: params.triggeringPrincipal,
      referrerInfo: params.referrerInfo,
      relatedToCurrent: true,
    });
    if (split && !current.pinned && !current.splitview && gBrowser.addTabSplitView) {
      gBrowser.addTabSplitView([current, tab], { trigger: "hexline_glance" });
    }
    gBrowser.selectedTab = tab;
  }

  copy() {
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(this.url);
  }
}
