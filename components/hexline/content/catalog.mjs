/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline's extensions catalog (Hexline Browser design canvas: "Extensions catalog page"): the first view in
// about:addons, in place of Firefox's recommendations from Mozilla's add-on site
// (patches/061-extensions-catalog.patch). A short, hand-picked list. Extensions install straight from Mozilla's
// signed downloads with the usual permission prompt; nothing else talks to Mozilla's site.

import { installAddonsFromFilePicker } from "chrome://mozapps/content/extensions/aboutaddons-utils.mjs";

const { AddonManager } = ChromeUtils.importESModule(
  "resource://gre/modules/AddonManager.sys.mjs"
);

const ICONS = "chrome://browser/content/hexline/icons/";
const FORCE_DARK_PREF = "hexline.forceDark.enabled";
const latest = slug =>
  `https://addons.mozilla.org/firefox/downloads/latest/${slug}/latest.xpi`;
const PATH = {
  hex: "M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
};

// kind: "locked" (always on), "toggle" (Force dark pages), "add" (one-click install), "own" (made by Hexline).
export const SECTIONS = [
  {
    key: "builtin",
    entries: [
      { key: "ublock", id: "uBlock0@raymondhill.net", nameL10n: "hexline-catalog-ublock-name", icon: "ublock-origin.png", tint: "rgba(255,107,107,0.14)", kind: "locked" },
      { key: "darkreader", id: "addon@darkreader.org", nameL10n: "hexline-catalog-darkreader-name", icon: "dark-reader.png", tint: "#1e1838", kind: "toggle" },
    ],
  },
  {
    key: "get",
    entries: [
      { key: "bitwarden", id: "{446900e4-71c2-419f-a6a7-df9c091e268b}", name: "Bitwarden", icon: "bitwarden.png", tint: "rgba(91,156,240,0.14)", kind: "add", url: latest("bitwarden-password-manager") },
      { key: "1password", id: "{d634138d-c276-4fc8-924b-40a0ea21d284}", name: "1Password", icon: "1password.png", tint: "#1e1e23", kind: "add", url: latest("1password-x-password-manager") },
      { key: "sponsorblock", id: "sponsorBlocker@ajay.app", name: "SponsorBlock", icon: "sponsorblock.png", tint: "rgba(242,181,70,0.14)", kind: "add", url: latest("sponsorblock") },
    ],
  },
  {
    key: "own",
    entries: [
      // Shown once it is part of the browser.
      { key: "multitool", id: "multitool@rosvold.dev", name: "Hexline MultiTool", icon: "hexline.svg", tint: "#1e1838", kind: "own" },
    ],
  },
];
export const ALL = SECTIONS.flatMap(s => s.entries);

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, ...children) {
  let node = document.createElementNS(XHTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (v == null) {
      continue;
    }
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
  node.append(...children.filter(c => c != null));
  return node;
}

function icon(d, size) {
  let svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "hexline-catalog-ic");
  let path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

// "Install from file…" at the bottom of the add-ons sidebar, as in the design.
function addInstallFromFile() {
  let sidebar = document.getElementById("sidebar");
  if (!sidebar || document.getElementById("hexline-install-file")) {
    return;
  }
  sidebar.append(
    el(
      "button",
      { id: "hexline-install-file", class: "hexline-catalog-ghost", onclick: () => installAddonsFromFilePicker() },
      icon(PATH.folder, 14),
      el("span", { l10n: { id: "hexline-catalog-from-file-button" } })
    )
  );
}
// The sidebar nav as in the design ("Extensions"): Hexline extensions, Installed and Themes with counts, then
// Shortcuts (Firefox's keyboard-shortcuts view). Plugins and the Settings / Support links are hidden in pages.css.
async function enhanceNav() {
  let box = document.querySelector("categories-box");
  if (!box) {
    return;
  }
  await customElements.whenDefined("categories-box");
  await box.updateComplete;
  let nav = box.querySelector("moz-page-nav");
  if (!nav) {
    return;
  }
  if (!document.getElementById("category-hexline-shortcuts")) {
    let shortcuts = document.createElement("moz-page-nav-button");
    shortcuts.id = "category-hexline-shortcuts";
    shortcuts.setAttribute("iconsrc", "chrome://browser/content/hexline/icons/key.svg");
    shortcuts.append(el("span", {}, "Shortcuts"));
    // Not a list view: open Firefox's shortcuts page directly.
    shortcuts.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation();
      window.loadView("addons://shortcuts/shortcuts");
    }, true);
    let theme = document.getElementById("category-theme");
    (theme ?? nav.lastElementChild).after(shortcuts);
  }
  let count = (id, n) => {
    let button = document.getElementById(id);
    if (!button) {
      return;
    }
    let span = button.querySelector(".hexline-nav-count");
    if (!span) {
      span = el("span", { class: "hexline-nav-count" });
      button.append(span);
    }
    span.textContent = String(n);
  };
  let update = async () => {
    let addons = await AddonManager.getAddonsByTypes(["extension", "theme"]);
    let visible = addons.filter(a => !a.hidden && !a.isSystem);
    count("category-discover", ALL.length);
    count("category-extension", visible.filter(a => a.type === "extension").length);
    count("category-theme", visible.filter(a => a.type === "theme").length);
  };
  update();
  AddonManager.addAddonListener({ onInstalled: update, onUninstalled: update, onEnabled: update, onDisabled: update });
}

function onReady() {
  addInstallFromFile();
  enhanceNav().catch(e => console.error("Hexline add-ons nav", e));
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", onReady, { once: true });
} else {
  onReady();
}

class HexlineCatalog extends HTMLElement {
  connectedCallback() {
    if (this.childElementCount) {
      return;
    }
    this.cards = new Map();
    this.sections = new Map();
    let search = el("input", {
      type: "search",
      class: "hexline-catalog-search-input",
      l10n: { id: "hexline-catalog-search" },
      oninput: e => this.filter(e.target.value),
    });
    this.append(
      el(
        "header",
        { class: "hexline-catalog-header" },
        el("span", { class: "hexline-catalog-logo" }, icon(PATH.hex, 19)),
        el(
          "div",
          { class: "hexline-catalog-title" },
          el("h1", { l10n: { id: "hexline-catalog-heading" } }),
          el("p", { l10n: { id: "hexline-catalog-intro" } })
        ),
        el("label", { class: "hexline-catalog-search" }, icon(PATH.search, 14), search)
      ),
      ...SECTIONS.map(s => this.section(s)),
      el("p", { class: "hexline-catalog-empty", hidden: "true", l10n: { id: "hexline-catalog-no-match" } })
    );
    this.listener = {
      onInstalled: addon => this.refresh(addon.id),
      onUninstalled: addon => this.refresh(addon.id),
      onEnabled: addon => this.refresh(addon.id),
      onDisabled: addon => this.refresh(addon.id),
    };
    AddonManager.addAddonListener(this.listener);
    this.prefObserver = () => this.refresh("addon@darkreader.org");
    Services.prefs.addObserver(FORCE_DARK_PREF, this.prefObserver);
    for (let id of this.cards.keys()) {
      this.refresh(id);
    }
  }

  disconnectedCallback() {
    if (this.listener) {
      AddonManager.removeAddonListener(this.listener);
      Services.prefs.removeObserver(FORCE_DARK_PREF, this.prefObserver);
      this.listener = null;
    }
  }

  section(s) {
    let grid = el("div", { class: "hexline-catalog-grid" }, ...s.entries.map(e => this.card(e)));
    let node = el(
      "section",
      { class: "hexline-catalog-section", "data-section": s.key },
      el(
        "div",
        { class: "hexline-catalog-section-head" },
        el("h2", { l10n: { id: `hexline-catalog-${s.key}-heading` } }),
        el("span", { l10n: { id: `hexline-catalog-${s.key}-note` } })
      ),
      grid
    );
    this.sections.set(s.key, node);
    return node;
  }

  card(entry) {
    let action = el("div", { class: "hexline-catalog-action" });
    let meta = el("span", { class: "hexline-catalog-meta" });
    let card = el(
      "article",
      { class: `hexline-catalog-card ${entry.kind}`, "data-key": entry.key },
      el("span", { class: "hexline-catalog-icon", style: `background: ${entry.tint}` }, el("img", { src: ICONS + entry.icon, alt: "" })),
      el(
        "div",
        { class: "hexline-catalog-text" },
        el(
          "div",
          { class: "hexline-catalog-name" },
          entry.nameL10n ? el("h3", { l10n: { id: entry.nameL10n } }) : el("h3", {}, entry.name),
          meta
        ),
        el("p", { l10n: { id: `hexline-catalog-${entry.key}-desc` } })
      ),
      action
    );
    this.cards.set(entry.id, { entry, card, action, meta });
    return card;
  }

  filter(text) {
    let q = text.trim().toLowerCase();
    let shown = 0;
    for (let { card } of this.cards.values()) {
      let match = !q || card.textContent.toLowerCase().includes(q);
      card.hidden = !match || card.dataset.unavailable === "true";
      shown += card.hidden ? 0 : 1;
    }
    for (let [key, section] of this.sections) {
      section.hidden = ![...section.querySelectorAll(".hexline-catalog-card")].some(c => !c.hidden);
      if (key === "own" && !q && section.hidden) {
        section.hidden = true;
      }
    }
    this.querySelector(".hexline-catalog-empty").hidden = shown > 0;
  }

  async refresh(id) {
    let info = this.cards.get(id);
    if (!info) {
      return;
    }
    let { entry, action, meta, card } = info;
    let addon = await AddonManager.getAddonByID(id);
    action.textContent = "";
    let setMeta = l10nId => document.l10n.setAttributes(meta, l10nId);

    switch (entry.kind) {
      case "locked":
        setMeta("hexline-catalog-meta-always-on");
        action.append(el("span", { class: "hexline-catalog-badge ok", l10n: { id: "hexline-catalog-badge-builtin" } }));
        break;
      case "toggle": {
        setMeta("hexline-catalog-meta-darkreader");
        let on = Services.prefs.getBoolPref(FORCE_DARK_PREF, true);
        action.append(
          el(
            "button",
            {
              class: "hexline-catalog-switch",
              role: "switch",
              "aria-checked": String(on),
              l10n: { id: "hexline-catalog-darkreader-switch" },
              onclick: () => Services.prefs.setBoolPref(FORCE_DARK_PREF, !on),
            },
            el("span")
          )
        );
        break;
      }
      case "own":
        card.dataset.unavailable = String(!addon);
        card.hidden = !addon;
        this.filter(this.querySelector(".hexline-catalog-search-input")?.value ?? "");
        setMeta("hexline-catalog-meta-own");
        if (addon) {
          action.append(el("span", { class: "hexline-catalog-badge violet", l10n: { id: "hexline-catalog-installed" } }));
        }
        break;
      default:
        if (addon) {
          setMeta("hexline-catalog-meta-added");
          action.append(
            el("button", {
              class: "hexline-catalog-ghost hexline-catalog-manage",
              l10n: { id: "hexline-catalog-manage" },
              onclick: () => window.loadView(`addons://detail/${encodeURIComponent(id)}`),
            })
          );
        } else {
          setMeta(`hexline-catalog-${entry.key}-meta`);
          action.append(
            el(
              "button",
              { class: "primary hexline-catalog-add", onclick: e => this.install(info, e.currentTarget) },
              icon(PATH.plus, 12),
              el("span", { l10n: { id: info.failed ? "hexline-catalog-retry" : "hexline-catalog-add" } })
            )
          );
        }
    }
  }

  async install(info, button) {
    let { entry } = info;
    button.disabled = true;
    document.l10n.setAttributes(button.lastChild, "hexline-catalog-adding");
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
      // The usual install flow: the permission prompt, then the "added" notice.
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
