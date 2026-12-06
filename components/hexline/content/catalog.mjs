/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's extensions catalog: the first view in about:addons, in place of Firefox's recommendations from
// Mozilla's add-on site (patches/061-extensions-catalog.patch). A short, hand-picked list. Extensions install
// straight from Mozilla's signed downloads with the usual permission prompt; nothing else talks to Mozilla's site.

const { AddonManager } = ChromeUtils.importESModule(
  "resource://gre/modules/AddonManager.sys.mjs"
);

const ICONS = "chrome://browser/content/hexline/icons/";
const latest = slug =>
  `https://addons.mozilla.org/firefox/downloads/latest/${slug}/latest.xpi`;

// Built into the browser (browser/components/hexline/addons): shown so people know they are there.
export const BUILT_IN = [
  {
    key: "ublock",
    id: "uBlock0@raymondhill.net",
    nameL10n: "hexline-catalog-ublock-name",
    icon: "ublock-origin.png",
    badge: "hexline-catalog-badge-builtin",
  },
  {
    key: "darkreader",
    id: "addon@darkreader.org",
    nameL10n: "hexline-catalog-darkreader-name",
    icon: "dark-reader.png",
    badge: "hexline-catalog-badge-setting",
    settingsPane: "paneAppearance",
  },
];

// Extensions people can add with one click.
export const CATALOG = [
  {
    key: "bitwarden",
    id: "{446900e4-71c2-419f-a6a7-df9c091e268b}",
    name: "Bitwarden",
    icon: "bitwarden.png",
    url: latest("bitwarden-password-manager"),
  },
  {
    key: "1password",
    id: "{d634138d-c276-4fc8-924b-40a0ea21d284}",
    name: "1Password",
    icon: "1password.png",
    url: latest("1password-x-password-manager"),
  },
  {
    key: "sponsorblock",
    id: "sponsorBlocker@ajay.app",
    name: "SponsorBlock",
    icon: "sponsorblock.png",
    url: latest("sponsorblock"),
  },
];

// Hexline's own extensions, as they are made.
export const HEXLINE_MADE = [];

function el(tag, attrs = {}, ...children) {
  let node = document.createElement(tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (k === "l10n") {
      document.l10n.setAttributes(node, v.id, v.args);
    } else if (k === "class") {
      node.className = v;
    } else if (k.startsWith("on")) {
      node.addEventListener(k.slice(2), v);
    } else {
      node.setAttribute(k, v);
    }
  }
  node.append(...children.filter(Boolean));
  return node;
}

class HexlineCatalog extends HTMLElement {
  connectedCallback() {
    if (this.childElementCount) {
      return;
    }
    this.cards = new Map();
    this.append(
      el(
        "header",
        { class: "hexline-catalog-header" },
        el("img", { src: `${ICONS}hexline.svg`, alt: "", class: "hexline-catalog-logo" }),
        el(
          "div",
          {},
          el("h1", { l10n: { id: "hexline-catalog-heading" } }),
          el("p", { l10n: { id: "hexline-catalog-intro" } })
        )
      ),
      this.section("hexline-catalog-builtin-heading", BUILT_IN.map(e => this.builtInCard(e))),
      this.section("hexline-catalog-get-heading", CATALOG.map(e => this.catalogCard(e))),
      this.section(
        "hexline-catalog-own-heading",
        HEXLINE_MADE.length
          ? HEXLINE_MADE.map(e => this.catalogCard(e))
          : [el("p", { class: "hexline-catalog-empty", l10n: { id: "hexline-catalog-own-empty" } })]
      ),
      el("p", { class: "hexline-catalog-footnote", l10n: { id: "hexline-catalog-from-file" } })
    );
    this.listener = {
      onInstalled: addon => this.refresh(addon.id),
      onUninstalled: addon => this.refresh(addon.id),
      onEnabled: addon => this.refresh(addon.id),
      onDisabled: addon => this.refresh(addon.id),
    };
    AddonManager.addAddonListener(this.listener);
    for (let id of this.cards.keys()) {
      this.refresh(id);
    }
  }

  disconnectedCallback() {
    if (this.listener) {
      AddonManager.removeAddonListener(this.listener);
      this.listener = null;
    }
  }

  section(headingL10n, cards) {
    return el(
      "section",
      { class: "hexline-catalog-section" },
      el("h2", { l10n: { id: headingL10n } }),
      el("div", { class: "hexline-catalog-grid" }, ...cards)
    );
  }

  cardShell(entry, nameNode) {
    let action = el("div", { class: "hexline-catalog-action" });
    let card = el(
      "article",
      { class: "hexline-catalog-card", "data-key": entry.key },
      el("img", { class: "hexline-catalog-icon", src: ICONS + entry.icon, alt: "" }),
      el(
        "div",
        { class: "hexline-catalog-text" },
        nameNode,
        el("p", { l10n: { id: `hexline-catalog-${entry.key}-desc` } })
      ),
      action
    );
    this.cards.set(entry.id, { entry, card, action });
    return card;
  }

  builtInCard(entry) {
    let card = this.cardShell(entry, el("h3", { l10n: { id: entry.nameL10n } }));
    card.classList.add("builtin");
    return card;
  }

  catalogCard(entry) {
    return this.cardShell(entry, el("h3", {}, entry.name));
  }

  async refresh(id) {
    let info = this.cards.get(id);
    if (!info) {
      return;
    }
    let { entry, action } = info;
    let addon = await AddonManager.getAddonByID(id);
    action.textContent = "";
    if (BUILT_IN.includes(entry)) {
      action.append(el("span", { class: "hexline-catalog-badge", l10n: { id: entry.badge } }));
      if (entry.settingsPane) {
        action.append(
          el("button", {
            class: "ghost-button",
            l10n: { id: "hexline-catalog-open-settings" },
            onclick: () => window.browsingContext.topChromeWindow.openPreferences(entry.settingsPane),
          })
        );
      }
      return;
    }
    if (addon) {
      action.append(
        el("span", { class: "hexline-catalog-badge installed", l10n: { id: "hexline-catalog-installed" } }),
        el("button", {
          class: "ghost-button",
          l10n: { id: "hexline-catalog-manage" },
          onclick: () => window.loadView(`addons://detail/${encodeURIComponent(id)}`),
        })
      );
      return;
    }
    action.append(
      el("button", {
        class: "primary",
        l10n: { id: info.failed ? "hexline-catalog-retry" : "hexline-catalog-add" },
        onclick: e => this.install(info, e.target),
      })
    );
  }

  async install(info, button) {
    let { entry } = info;
    button.disabled = true;
    document.l10n.setAttributes(button, "hexline-catalog-adding");
    let done = failed => {
      info.failed = failed;
      this.refresh(entry.id);
    };
    try {
      let install = await AddonManager.getInstallForURL(entry.url, {
        name: entry.name,
        icons: { 64: ICONS + entry.icon },
        telemetryInfo: { source: "about:addons", method: "hexline-catalog" },
      });
      install.addListener({
        onInstallEnded: () => done(false),
        onInstallCancelled: () => done(false),
        onInstallFailed: () => done(true),
        onDownloadFailed: () => done(true),
        onDownloadCancelled: () => done(false),
      });
      // The usual install flow: the permission prompt, then "added" notice.
      AddonManager.installAddonFromAOM(
        window.docShell.chromeEventHandler,
        document.documentURIObject,
        install
      );
    } catch (e) {
      console.error("Hexline catalog install failed", e);
      done(true);
    }
  }
}

customElements.define("hexline-catalog", HexlineCatalog);
