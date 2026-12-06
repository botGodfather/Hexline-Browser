/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Site information (Hexline Browser design canvas: "Site info, trackers and permissions"), opened from the site
// button at the start of the address field instead of Firefox's panel: the connection, trackers blocked with the
// protection switch, this site's permissions (each one changeable), cookies and Clear site data.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ContentBlockingAllowList: "resource://gre/modules/ContentBlockingAllowList.sys.mjs",
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
});

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
  unlock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 7.5-2",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
  chevR: "M9 6l6 6-6 6",
  chevD: "M6 9l6 6 6-6",
  cam: "M15 10l5-3v10l-5-3zM3 6h12v12H3z",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3",
  loc: "M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  vol: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7",
  cookie: "M21 12a9 9 0 1 1-9-9 4 4 0 0 0 4 4 4 4 0 0 0 5 5zM8.5 9.5h.01M12 15h.01M16 14h.01M8 14h.01",
  hex: "M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z",
};

const PERMISSIONS = [
  { id: "camera", label: "Camera", icon: ICONS.cam },
  { id: "microphone", label: "Microphone", icon: ICONS.mic },
  { id: "geo", label: "Location", icon: ICONS.loc },
  { id: "desktop-notification", label: "Notifications", icon: ICONS.bell },
  { id: "autoplay-media", label: "Autoplay sound", icon: ICONS.vol },
];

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

export const HexlineSiteInfo = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineSiteInfo) {
      return;
    }
    window.__hexlineSiteInfo = new WindowSiteInfo(window);
  },
};

class WindowSiteInfo {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    let doc = this.document;
    this.panel = doc.createXULElement("panel");
    this.panel.id = "hexline-site-panel";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-label", "Site information");
    this.body = html(doc, "div", { class: "hexline-site" });
    this.panel.append(this.body);
    this.menu = doc.createXULElement("menupopup");
    this.menu.id = "hexline-site-permission-menu";
    doc.getElementById("mainPopupSet").append(this.panel, this.menu);

    // The site button(s) at the start of the address field open this panel instead of Firefox's.
    let container = window.gURLBar?.querySelector?.(".urlbar-input-container") ?? doc.getElementById("urlbar");
    let isSiteButton = t => t?.closest?.("#trust-icon-container, #identity-box, #identity-icon-box, #tracking-protection-icon-container");
    let handler = e => {
      if (!isSiteButton(e.target)) {
        return;
      }
      if (e.type === "keypress" && e.key !== "Enter" && e.key !== " ") {
        return;
      }
      if (e.type === "mousedown" || (e.type === "click" && e.button !== 0)) {
        e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      this.toggle(isSiteButton(e.target));
    };
    for (let type of ["mousedown", "click", "keypress"]) {
      container?.addEventListener(type, handler, true);
    }
  }

  toggle(anchor) {
    if (this.panel.state === "open" || this.panel.state === "showing") {
      this.panel.hidePopup();
      return;
    }
    // Design: 9px in from the address field's left edge, 8px under it (the panel's own margin is -4px).
    let field = this.document.querySelector("#urlbar .urlbar-background");
    this.render().then(() =>
      field?.getBoundingClientRect().width
        ? this.panel.openPopup(field, "bottomleft topleft", 13, 12)
        : this.panel.openPopup(anchor, "bottomleft topleft", -6, 8)
    );
  }

  get browser() {
    return this.window.gBrowser.selectedBrowser;
  }

  async trackerCount() {
    try {
      let log = JSON.parse(await this.browser.getContentBlockingLog());
      let count = 0;
      for (let entries of Object.values(log)) {
        for (let [, blocked, n] of entries) {
          if (blocked) {
            count += n || 1;
          }
        }
      }
      return count;
    } catch {
      return 0;
    }
  }

  stateLabel(perm, state) {
    let SP = lazy.SitePermissions;
    if (perm.id === "autoplay-media") {
      if (state === SP.ALLOW) {
        return ["Allowed", "ok"];
      }
      if (state === SP.BLOCK || state === SP.AUTOPLAY_BLOCKED_ALL) {
        return ["Blocked", "bad"];
      }
      // Not set for this site: Firefox's default (block audible autoplay unless the pref says otherwise).
      return Services.prefs.getIntPref("media.autoplay.default", 1) === 0 ? ["Allowed", "ok"] : ["Blocked", "bad"];
    }
    if (state === SP.ALLOW) {
      return ["Allowed", "ok"];
    }
    if (state === SP.BLOCK) {
      return ["Blocked", "bad"];
    }
    return ["Ask", ""];
  }

  openPermissionMenu(perm, anchor) {
    let SP = lazy.SitePermissions;
    let doc = this.document;
    let principal = this.browser.contentPrincipal;
    let options =
      perm.id === "autoplay-media"
        ? [
            ["Allow audio and video", SP.ALLOW],
            ["Block audio", SP.BLOCK],
            ["Block audio and video", SP.AUTOPLAY_BLOCKED_ALL],
          ]
        : [
            ["Ask", SP.UNKNOWN],
            ["Allow", SP.ALLOW],
            ["Block", SP.BLOCK],
          ];
    this.menu.textContent = "";
    for (let [label, state] of options) {
      let item = doc.createXULElement("menuitem");
      item.setAttribute("label", label);
      item.addEventListener("command", () => {
        if (state === SP.UNKNOWN) {
          SP.removeFromPrincipal(principal, perm.id, this.browser);
        } else {
          SP.setForPrincipal(principal, perm.id, state, SP.SCOPE_PERSISTENT, this.browser);
        }
        this.render();
      });
      this.menu.append(item);
    }
    this.menu.openPopup(anchor, "after_end", 0, 2);
  }

  async render() {
    let doc = this.document;
    let w = this.window;
    let uri = this.browser.currentURI;
    let web = uri && (uri.schemeIs("https") || uri.schemeIs("http"));
    let secure = !!(this.browser.securityUI?.state & Ci.nsIWebProgressListener.STATE_IS_SECURE);
    let host = web ? uri.displayHost : "Hexline Browser page";
    this.body.textContent = "";

    let header = html(
      doc,
      "button",
      {
        class: "hexline-site-row head",
        onclick: () => {
          this.panel.hidePopup();
          w.BrowserCommands?.pageInfo?.(null, "securityTab");
        },
      },
      html(doc, "span", { class: `hexline-site-tile big ${web && !secure ? "bad" : "ok"}` }, svg(doc, web ? (secure ? ICONS.lock : ICONS.unlock) : ICONS.hex, 17)),
      html(
        doc,
        "span",
        { class: "hexline-site-text" },
        html(doc, "span", { class: "hexline-site-title" }, host),
        html(
          doc,
          "span",
          { class: `hexline-site-sub ${web && !secure ? "bad" : "ok"}` },
          !web ? "Part of Hexline Browser" : secure ? "Connection is secure" : "Connection is not secure"
        )
      ),
      web ? svg(doc, ICONS.chevR, 14) : null
    );
    this.body.append(header);
    if (!web) {
      return;
    }

    let allowListed = lazy.ContentBlockingAllowList.includes(this.browser);
    let count = await this.trackerCount();
    let category = Services.prefs.getStringPref("browser.contentblocking.category", "standard");
    let level = { strict: "Strict", standard: "Standard", custom: "Custom" }[category] ?? "Standard";
    let toggle = html(
      doc,
      "button",
      {
        class: "hexline-switch",
        role: "switch",
        "aria-checked": String(!allowListed),
        "aria-label": "Tracking protection",
        onclick: () => {
          if (allowListed) {
            lazy.ContentBlockingAllowList.remove(this.browser);
          } else {
            lazy.ContentBlockingAllowList.add(this.browser);
          }
          this.panel.hidePopup();
          w.BrowserCommands.reload();
        },
      },
      html(doc, "span")
    );
    this.body.append(
      html(
        doc,
        "div",
        { class: "hexline-site-row" },
        html(doc, "span", { class: "hexline-site-tile big violet" }, svg(doc, ICONS.shield, 17)),
        html(
          doc,
          "span",
          { class: "hexline-site-text" },
          html(doc, "span", { class: "hexline-site-title" }, allowListed ? "Protection is off" : `${count} ${count === 1 ? "tracker" : "trackers"} blocked`),
          html(doc, "span", { class: "hexline-site-sub" }, allowListed ? "Trackers can follow you on this site" : `${level} protection on this site`)
        ),
        toggle
      )
    );

    let principal = this.browser.contentPrincipal;
    let perms = html(doc, "div", { class: "hexline-site-perms" }, html(doc, "span", { class: "hexline-eyebrow" }, "PERMISSIONS"));
    for (let perm of PERMISSIONS) {
      let { state } = lazy.SitePermissions.getForPrincipal(principal, perm.id, this.browser);
      let [label, tone] = this.stateLabel(perm, state);
      perms.append(
        html(
          doc,
          "div",
          { class: "hexline-site-perm" },
          html(doc, "span", { class: "hexline-site-tile" }, svg(doc, perm.icon, 14)),
          html(doc, "span", { class: "hexline-mi-label" }, perm.label),
          html(
            doc,
            "button",
            {
              class: `hexline-site-value ${tone}`,
              "aria-haspopup": "menu",
              "aria-label": `${perm.label}: ${label}`,
              onclick: e => this.openPermissionMenu(perm, e.currentTarget),
            },
            label,
            svg(doc, ICONS.chevD, 11)
          )
        )
      );
    }
    this.body.append(perms);

    let cookies = 0;
    try {
      cookies = Services.cookies.getCookiesFromHost(uri.host, principal.originAttributes).length;
    } catch {}
    this.body.append(
      html(
        doc,
        "div",
        { class: "hexline-site-foot" },
        html(
          doc,
          "button",
          { class: "hexline-btn", onclick: () => (this.panel.hidePopup(), w.openPreferences("privacy-sitedata")) },
          svg(doc, ICONS.cookie, 13),
          `Cookies · ${cookies}`
        ),
        html(
          doc,
          "button",
          {
            class: "hexline-btn danger",
            onclick: e => {
              this.panel.hidePopup();
              w.gIdentityHandler?.clearSiteData?.(e);
            },
          },
          "Clear site data"
        )
      )
    );
  }
}
