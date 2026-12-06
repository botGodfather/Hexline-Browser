/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Ask Claude on selected text (Hexline Browser design canvas: "Ask Claude about selected text"): a small toolbar
// above selected text in a page, with Ask Claude, Explain, Flashcard, Copy and Search Google. With an API key,
// Explain and Flashcard answer in a card under the toolbar; with a Claude account they open claude.ai in the
// Claude panel with the question filled in. Settings > Claude AI > "Ask Claude on selected text" turns it off.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DEFAULT_MODEL: "resource:///modules/hexline/HexlineClaude.sys.mjs",
  HexlineClaude: "resource:///modules/hexline/HexlineClaude.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
});

const SELECTION_PREF = "hexline.claude.selectionButton";
const ENABLED_PREF = "hexline.claude.enabled";
const TASK_MODEL_PREF = "hexline.claude.model.selection";
const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  spark: "M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  flash: "M8 4h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 7v12a1 1 0 0 0 1 1h11",
  copy: "M8 8h12v12H8zM4 16V4h12",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
};
const PROMPTS = {
  explain: text =>
    `Explain this briefly and simply (two to four sentences), in the language it is written in. Text:\n\n${text}`,
  flashcard: text =>
    `Make one study flashcard from this text, in its language. Answer in exactly two lines:\nFront: <question>\nBack: <answer>\n\nText:\n\n${text}`,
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

export const HexlineSelection = {
  init() {
    try {
      ChromeUtils.registerWindowActor("HexlineSelection", {
        parent: { esModuleURI: "resource:///modules/hexline/HexlineSelectionParent.sys.mjs" },
        child: {
          esModuleURI: "resource:///modules/hexline/HexlineSelectionChild.sys.mjs",
          events: { mouseup: {}, keyup: {}, pagehide: {} },
        },
        matches: ["http://*/*", "https://*/*"],
        messageManagerGroups: ["browsers"],
        // Web pages' processes may run it: the child only reports selected text and where it is, and the parent
        // checks both before using them.
        safeForUntrustedWebProcess: true,
      });
    } catch (e) {
      // Already registered (a second call): fine.
    }
  },

  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineSelection) {
      return;
    }
    window.__hexlineSelection = new WindowSelection(window);
  },
};

class WindowSelection {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    let hide = () => this.hide();
    window.gBrowser.tabContainer.addEventListener("TabSelect", hide);
    window.addEventListener("resize", hide);
    window.addEventListener("keydown", e => e.key === "Escape" && this.root && this.hide(), true);
    window.gBrowser.addProgressListener({
      onLocationChange: hide,
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    });
  }

  get enabled() {
    return Services.prefs.getBoolPref(SELECTION_PREF, true) && Services.prefs.getBoolPref(ENABLED_PREF, true);
  }

  show(browser, { text, rect }) {
    if (!this.enabled) {
      return;
    }
    this.hide();
    this.text = text;
    let doc = this.document;
    let chip = (label, d, onClick, primary = false) =>
      html(doc, "button", { class: `hexline-sel-btn${primary ? " primary" : ""}`, onclick: onClick }, d ? svg(doc, d, primary ? 13 : 12) : null, label);
    let iconButton = (label, d, onClick) =>
      html(doc, "button", { class: "hexline-sel-btn icon", "aria-label": label, title: label, onclick: onClick }, svg(doc, d, 13));
    this.card = html(doc, "div", { class: "hexline-sel-card", hidden: "true", role: "status", "aria-live": "polite" });
    this.root = html(
      doc,
      "div",
      { id: "hexline-selection" },
      html(
        doc,
        "div",
        { class: "hexline-sel-bar", role: "toolbar", "aria-label": "Selected text" },
        chip("Ask Claude", ICONS.spark, () => this.ask(), true),
        chip("Explain", null, () => this.task("explain")),
        chip("Flashcard", ICONS.flash, () => this.task("flashcard")),
        html(doc, "span", { class: "hexline-sel-divider" }),
        iconButton("Copy", ICONS.copy, () => {
          Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(this.text);
          this.hide();
        }),
        iconButton("Search Google", ICONS.search, () => this.search())
      ),
      this.card
    );
    doc.documentElement.append(this.root);

    // Above the selection, centred on it; below when there isn't room above.
    let box = browser.getBoundingClientRect();
    let zoom = browser.fullZoom || 1;
    let barRect = this.root.getBoundingClientRect();
    let left = box.x + (rect.x + rect.width / 2) * zoom - barRect.width / 2;
    left = Math.min(Math.max(box.x + 8, left), box.right - barRect.width - 8);
    let top = box.y + rect.y * zoom - 46;
    this.below = top < box.y + 8;
    if (this.below) {
      top = box.y + (rect.y + rect.height) * zoom + 8;
    }
    this.root.style.left = `${Math.round(left)}px`;
    this.root.style.top = `${Math.round(top)}px`;
  }

  hide() {
    this.abort?.abort();
    this.abort = null;
    this.root?.remove();
    this.root = null;
  }

  // Claude account: claude.ai in the Claude panel, with the question already in its box.
  openClaudeAi(prompt) {
    let panels = this.window.__hexlinePanels;
    if (!panels) {
      return;
    }
    panels.open("claude");
    let browser = panels.browsers.get("claude");
    browser?.fixupAndLoadURIString(`https://claude.ai/new?q=${encodeURIComponent(prompt)}`, {
      triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
    });
  }

  quote(text) {
    return text
      .split("\n")
      .map(l => `> ${l}`)
      .join("\n");
  }

  ask() {
    let text = this.text;
    this.hide();
    let panels = this.window.__hexlinePanels;
    if (lazy.HexlineClaude.connection !== "api") {
      this.openClaudeAi(`${this.quote(text)}\n\n`);
      return;
    }
    panels?.open("claude");
    let chat = panels?.claudeChat;
    if (chat?.input) {
      chat.input.value = `${this.quote(text)}\n\n`;
      chat.autosize?.();
      chat.input.focus();
      chat.input.setSelectionRange(chat.input.value.length, chat.input.value.length);
    }
  }

  async task(kind) {
    let text = this.text;
    let prompt = PROMPTS[kind](text);
    if (lazy.HexlineClaude.connection !== "api") {
      this.hide();
      this.openClaudeAi(prompt);
      return;
    }
    let doc = this.document;
    let body = html(doc, "p", { class: "hexline-sel-text" }, "…");
    let links = html(doc, "div", { class: "hexline-sel-links" });
    this.card.textContent = "";
    this.card.append(
      html(doc, "span", { class: "hexline-sel-eyebrow" }, svg(doc, ICONS.spark, 11), kind === "explain" ? "CLAUDE · EXPLAIN" : "CLAUDE · FLASHCARD"),
      body,
      links
    );
    this.card.hidden = false;
    if (this.below === false) {
      // The card goes under the toolbar; keep the whole thing above the selection.
      this.root.style.top = `${Math.max(8, parseFloat(this.root.style.top) - 150)}px`;
    }
    this.abort?.abort();
    let abort = (this.abort = new this.window.AbortController());
    let model = Services.prefs.getStringPref(TASK_MODEL_PREF, "") || lazy.DEFAULT_MODEL;
    try {
      let result = await lazy.HexlineClaude.stream({
        model,
        history: [{ role: "user", text: prompt }],
        signal: abort.signal,
        onEvent: e => {
          if (e.type === "text") {
            body.textContent = e.text;
          }
        },
      });
      body.textContent = result.text || "(No answer.)";
    } catch (e) {
      if (abort.signal.aborted) {
        return;
      }
      body.textContent = e.message || String(e);
      body.classList.add("error");
    }
    let link = (label, onClick, accent) =>
      html(doc, "button", { class: `hexline-sel-link${accent ? " accent" : ""}`, onclick: onClick }, label);
    links.append(
      link("Continue in panel", () => {
        let answer = body.textContent;
        this.hide();
        let panels = this.window.__hexlinePanels;
        panels?.open("claude");
        let chat = panels?.claudeChat;
        if (chat) {
          chat.input.value = `${this.quote(text)}\n\n${kind === "explain" ? "You explained: " : "Flashcard: "}${answer}\n\n`;
          chat.autosize?.();
          chat.input.focus();
        }
      }, true),
      kind === "explain"
        ? link("Add as flashcard", () => this.task("flashcard"))
        : link("Copy", () => Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(body.textContent))
    );
  }

  async search() {
    let text = this.text;
    this.hide();
    try {
      await lazy.SearchService.init();
      let engine = await lazy.SearchService.getDefault();
      let url = engine.getSubmission(text).uri.spec;
      this.window.openLinkIn(url, "tab", {
        relatedToCurrent: true,
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    } catch (e) {
      console.error("Hexline selection search", e);
    }
  }
}
