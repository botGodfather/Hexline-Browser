/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Claude panel's own chat (design canvas: HBWindow panel=claude), shown instead of claude.ai when Settings >
// Claude AI connects with an API key: usage strip, conversation, quick prompts and the composer with the
// "This page" chip and the model picker. Answers stream in and are drawn as DOM nodes from a small Markdown subset;
// nothing the model or a page writes is ever parsed as HTML.

import {
  HexlineClaude,
  PREFS,
  formatDuration,
  formatTokens,
  shortName,
} from "resource:///modules/hexline/HexlineClaude.sys.mjs";

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

const ICONS = {
  page: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  copy: "M8 8h12v12H8zM4 16V4h12",
  flash: "M8 4h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 7v12a1 1 0 0 0 1 1h11",
  reload: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  stop: "M7 7h10v10H7z",
  chevD: "M6 9l6 6 6-6",
  check: "M5 12l5 5 9-10",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.6-1.6L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .3 2.7L6.6 8.3 4 8 3 11l2 1v1.4l-2 1 1 3 2.6-.3 1.6 1.6L8 20.3l3 1 1-2h1.4l1 2 3-1-.3-2.7 1.6-1.6 2.7.3 1-3-2-1z",
  key: "M7 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM10 12l9-9M16 6l3 3M14 8l2 2",
};

const QUICK_PROMPTS = [
  { label: "Summarise page", text: "Summarise this page in five points.", page: true, task: PREFS.taskSummarise },
  { label: "Explain simpler", text: "Explain that more simply." },
  { label: "Quiz me", text: "Quiz me on this page. Ask one question at a time and wait for my answer.", page: true },
  { label: "Translate to English", text: "Translate this page to English.", page: true },
];

function svg(document, d, size, strokeWidth = 1.75) {
  let el = document.createElementNS(SVG, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("width", size);
  el.setAttribute("height", size);
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("class", "hexline-ic");
  el.style.strokeWidth = strokeWidth;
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
    } else if (v != null) {
      el.setAttribute(k, v);
    }
  }
  el.append(...children.filter(c => c != null));
  return el;
}

// **bold**, `code` and plain text in a line, as nodes.
function inline(document, text) {
  let nodes = [];
  let re = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
  let last = 0;
  for (let m of text.matchAll(re)) {
    if (m.index > last) {
      nodes.push(document.createTextNode(text.slice(last, m.index)));
    }
    let t = m[0];
    nodes.push(
      t.startsWith("**") ? html(document, "strong", {}, t.slice(2, -2)) : html(document, "code", {}, t.slice(1, -1))
    );
    last = m.index + t.length;
  }
  if (last < text.length) {
    nodes.push(document.createTextNode(text.slice(last)));
  }
  return nodes;
}

// A small Markdown subset as DOM nodes: paragraphs, headings, numbered and bulleted lists, code blocks.
export function renderMarkdown(document, text) {
  let out = [];
  let lines = text.replace(/\r/g, "").split("\n");
  let para = [];
  let flush = () => {
    if (para.length) {
      out.push(html(document, "p", { class: "hexline-md-p" }, ...inline(document, para.join(" "))));
      para = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.startsWith("```")) {
      flush();
      let code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) {
        code.push(lines[i]);
      }
      out.push(html(document, "pre", { class: "hexline-md-pre" }, code.join("\n")));
      continue;
    }
    let m;
    if (!line.trim()) {
      flush();
    } else if ((m = line.match(/^#{1,6}\s+(.*)/))) {
      flush();
      out.push(html(document, "p", { class: "hexline-md-h" }, ...inline(document, m[1])));
    } else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)/))) {
      flush();
      out.push(
        html(
          document,
          "div",
          { class: "hexline-md-li" },
          html(document, "span", { class: "hexline-md-num" }, m[1]),
          html(document, "span", { class: "hexline-md-text" }, ...inline(document, m[2]))
        )
      );
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      flush();
      out.push(
        html(
          document,
          "div",
          { class: "hexline-md-li" },
          html(document, "span", { class: "hexline-md-num bullet" }, "•"),
          html(document, "span", { class: "hexline-md-text" }, ...inline(document, m[1]))
        )
      );
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return out;
}

function newChat() {
  return { id: `chat-${Date.now().toString(36)}`, created: Date.now(), updated: Date.now(), model: HexlineClaude.defaultModel, messages: [] };
}

export class ClaudeChat {
  constructor(window, container) {
    this.window = window;
    this.document = window.document;
    this.private = window.document.documentElement.getAttribute("privatebrowsingmode") === "temporary";
    this.chat = newChat();
    this.pageOn = Services.prefs.getStringPref(PREFS.sharePage, "ask") !== "never";
    this.abort = null;
    this.models = [];
    this.build(container);
    this.onChange = what => {
      if (what === "usage" || what === "key") {
        this.renderUsage();
      }
      if (what === "history" && !this.abort) {
        this.startNew();
      }
      if (what === "models" || what === "key") {
        this.loadModels();
      }
    };
    HexlineClaude.addListener(this.onChange);
    this.prefObserver = () => {
      this.loadModels();
      this.renderUsage();
    };
    for (let p of [PREFS.pickerModels, PREFS.defaultModel, PREFS.thinking, PREFS.budget5h, PREFS.budgetWeek, PREFS.customModels]) {
      Services.prefs.addObserver(p, this.prefObserver);
    }
    window.addEventListener("unload", () => this.destroy(), { once: true });
    this.restore();
    this.loadModels();
    this.renderUsage();
  }

  destroy() {
    HexlineClaude.removeListener(this.onChange);
    for (let p of [PREFS.pickerModels, PREFS.defaultModel, PREFS.thinking, PREFS.budget5h, PREFS.budgetWeek, PREFS.customModels]) {
      Services.prefs.removeObserver(p, this.prefObserver);
    }
    this.abort?.abort();
  }

  // The last chat from the past 30 days comes back when the window opens.
  async restore() {
    if (this.private) {
      return;
    }
    let latest = await HexlineClaude.latestChat();
    if (latest && !this.chat.messages.length) {
      this.chat = JSON.parse(JSON.stringify(latest));
      this.renderConversation();
      this.renderModelButton();
    }
  }

  build(container) {
    let doc = this.document;
    let cell = label => {
      let value = html(doc, "span", { class: "hexline-claude-usage-value" });
      let fill = html(doc, "span", { class: "hexline-claude-meter-fill" });
      let reset = html(doc, "span", { class: "hexline-claude-usage-reset" });
      let el = html(
        doc,
        "div",
        { class: "hexline-claude-usage-cell" },
        html(doc, "div", { class: "hexline-claude-usage-row" }, html(doc, "span", { class: "hexline-claude-usage-label" }, label), value),
        html(doc, "div", { class: "hexline-claude-meter" }, fill),
        reset
      );
      return { el, value, fill, reset };
    };
    this.usage5 = cell("5-HOUR");
    this.usageWeek = cell("WEEKLY");
    this.usageStrip = html(doc, "div", { class: "hexline-claude-usage", "aria-label": "Claude usage", role: "group" }, this.usage5.el, this.usageWeek.el);
    this.notice = html(doc, "div", { class: "hexline-claude-notice", hidden: "true", role: "status" });
    this.convo = html(doc, "div", { class: "hexline-claude-convo", role: "log", "aria-live": "polite" });
    this.chips = html(
      doc,
      "div",
      { class: "hexline-claude-chips" },
      ...QUICK_PROMPTS.map(p => html(doc, "button", { class: "hexline-claude-chip", onclick: () => this.send(p.text, p) }, p.label))
    );

    this.input = html(doc, "textarea", {
      class: "hexline-claude-input",
      rows: "1",
      placeholder: "Ask about this page, or anything…",
      "aria-label": "Message Claude",
      oninput: () => this.autosize(),
      onkeydown: e => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          this.send(this.input.value);
        }
      },
    });
    this.ctxChip = html(doc, "button", { class: "hexline-claude-ctx", "aria-pressed": "true", onclick: () => this.togglePage() }, svg(doc, ICONS.page, 11), html(doc, "span"));
    this.modelLabel = html(doc, "span");
    this.modelButton = html(
      doc,
      "button",
      { class: "hexline-claude-model", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-label": "Model", onclick: e => this.togglePicker(undefined, e.detail === 0) },
      this.modelLabel,
      svg(doc, ICONS.chevD, 11)
    );
    this.sendButton = html(doc, "button", { class: "hexline-claude-send", "aria-label": "Send", title: "Send", onclick: () => (this.abort ? this.stop() : this.send(this.input.value)) }, svg(doc, ICONS.send, 13));
    this.picker = html(doc, "div", { class: "hexline-claude-picker", role: "listbox", "aria-label": "Model", hidden: "true" });
    let composer = html(
      doc,
      "div",
      { class: "hexline-claude-composer" },
      html(
        doc,
        "div",
        { class: "hexline-claude-box", onclick: e => e.target === e.currentTarget && this.input.focus() },
        this.input,
        html(doc, "div", { class: "hexline-claude-box-row" }, this.ctxChip, html(doc, "span", { class: "hexline-spacer" }), this.modelButton, this.sendButton)
      ),
      html(doc, "div", { class: "hexline-claude-disclaimer" }, "Uses your own Anthropic API key. Pages are only sent when “This page” is on."),
      this.picker
    );
    this.root = html(doc, "div", { class: "hexline-claude", hidden: "true" }, this.usageStrip, this.notice, this.convo, this.chips, composer);
    container.append(this.root);
    // Clicks outside the picker close it.
    this.root.addEventListener("mousedown", e => {
      if (!this.picker.hidden && !this.picker.contains(e.target) && !this.modelButton.contains(e.target)) {
        this.togglePicker(false);
      }
    });
    this.root.addEventListener("keydown", e => {
      if (e.key === "Escape" && !this.picker.hidden) {
        e.preventDefault();
        this.togglePicker(false);
        this.modelButton.focus();
      }
    });
    this.renderPageChip();
    this.renderConversation();
  }

  show(shown) {
    this.root.hidden = !shown;
    if (shown) {
      this.renderUsage();
      this.window.setTimeout(() => this.input.focus(), 0);
    }
  }

  autosize() {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(160, this.input.scrollHeight)}px`;
  }

  togglePage() {
    if (Services.prefs.getStringPref(PREFS.sharePage, "ask") === "never") {
      this.pageOn = false;
    } else {
      this.pageOn = !this.pageOn;
    }
    this.renderPageChip();
  }

  renderPageChip() {
    this.ctxChip.setAttribute("aria-pressed", String(this.pageOn));
    this.ctxChip.lastChild.textContent = this.pageOn ? "This page" : "No page";
    this.ctxChip.title = this.pageOn ? "The page you are on is sent with your question" : "Only your question is sent";
  }

  async renderUsage() {
    let usage = await HexlineClaude.usage();
    for (let [c, u, title] of [
      [this.usage5, usage.fiveHour, "5-hour limit · your budget"],
      [this.usageWeek, usage.week, "Weekly limit · your budget"],
    ]) {
      c.el.title = `${title} (${formatTokens(u.used)} of ${formatTokens(u.budget)})`;
      c.value.textContent = `${u.pct}%`;
      c.value.style.color = u.colour;
      c.fill.style.width = `${u.pct}%`;
      c.fill.style.background = u.colour;
      c.reset.textContent = u.resetsIn != null ? `Resets in ${formatDuration(u.resetsIn)}` : "Nothing used yet";
    }
    let key = await HexlineClaude.getKey();
    let worst = Math.max(usage.fiveHour.pct, usage.week.pct);
    if (!key) {
      this.setNotice("Add your Anthropic API key in Settings > Claude AI to start.", "settings");
    } else if (worst >= 100) {
      this.setNotice("A budget is used up. Claude waits until it frees up, or raise it in Settings.", "settings");
    } else if (worst >= usage.warnAt) {
      this.setNotice(`You have used ${worst}% of a budget.`, null);
    } else {
      this.setNotice(null);
    }
  }

  setNotice(text, action) {
    this.notice.hidden = !text;
    this.notice.textContent = text ?? "";
    if (text && action === "settings") {
      this.notice.append(
        " ",
        html(this.document, "button", { class: "hexline-claude-link", onclick: () => this.window.openPreferences("claude") }, "Open Settings")
      );
    }
  }

  async loadModels() {
    this.models = await HexlineClaude.models();
    // A fresh chat follows the default model until one is picked for it.
    if (!this.chat.messages.length && !this.chat.picked) {
      this.chat.model = HexlineClaude.defaultModel;
    }
    this.renderModelButton();
    if (!this.picker.hidden) {
      this.renderPicker();
    }
  }

  modelInfo(id) {
    return this.models.find(m => m.id === id) ?? { id, short: shortName({ id }) };
  }

  renderModelButton() {
    this.modelLabel.textContent = this.modelInfo(this.chat.model).short;
  }

  // fromKeyboard: focus moves into the list, as it does for a listbox opened with the keyboard.
  togglePicker(open = this.picker.hidden, fromKeyboard = false) {
    this.picker.hidden = !open;
    this.modelButton.setAttribute("aria-expanded", String(open));
    this.modelButton.classList.toggle("open", open);
    if (open) {
      this.renderPicker();
      if (fromKeyboard) {
        this.picker.querySelector("[aria-selected=true]")?.focus();
      }
    }
  }

  renderPicker() {
    let doc = this.document;
    let thinking = Services.prefs.getStringPref(PREFS.thinking, "auto");
    let budget = Services.prefs.getIntPref(PREFS.thinkingBudget, 16000);
    let options = this.models.filter(m => m.inPicker || m.id === this.chat.model);
    let toggle = html(
      doc,
      "button",
      {
        class: "hexline-switch",
        role: "switch",
        "aria-checked": String(thinking !== "off"),
        "aria-label": "Extended thinking",
        onclick: () => Services.prefs.setStringPref(PREFS.thinking, thinking === "off" ? "auto" : "off"),
      },
      html(doc, "span")
    );
    this.picker.textContent = "";
    this.picker.append(
      html(doc, "div", { class: "hexline-claude-picker-eyebrow" }, "MODEL FOR THIS CHAT"),
      ...options.map(m =>
        html(
          doc,
          "button",
          {
            class: "hexline-claude-option",
            role: "option",
            "aria-selected": String(m.id === this.chat.model),
            onclick: () => {
              this.chat.model = m.id;
              this.chat.picked = true;
              this.renderModelButton();
              this.togglePicker(false);
              this.input.focus();
            },
          },
          html(
            doc,
            "span",
            { class: "hexline-claude-option-text" },
            html(doc, "span", { class: "hexline-claude-option-name" }, m.short),
            m.desc ? html(doc, "span", { class: "hexline-claude-option-desc" }, m.desc) : null
          ),
          svg(doc, ICONS.check, 14, 2.5)
        )
      ),
      html(doc, "div", { class: "hexline-claude-picker-sep" }),
      html(
        doc,
        "div",
        { class: "hexline-claude-picker-row" },
        html(
          doc,
          "span",
          { class: "hexline-claude-option-text" },
          html(doc, "span", {}, "Extended thinking"),
          html(
            doc,
            "span",
            { class: "hexline-claude-option-desc" },
            thinking === "off" ? "Off · quick answers" : `${thinking === "always" ? "Always" : "Auto"} · up to ${Math.round(budget / 1000)} K tokens`
          )
        ),
        toggle
      ),
      html(
        doc,
        "button",
        {
          class: "hexline-claude-manage",
          onclick: () => {
            this.togglePicker(false);
            this.window.openPreferences("claudeModels");
          },
        },
        svg(doc, ICONS.gear, 13),
        "Manage models…"
      )
    );
  }

  startNew() {
    this.stop();
    this.chat = newChat();
    this.pageOn = Services.prefs.getStringPref(PREFS.sharePage, "ask") !== "never";
    this.renderPageChip();
    this.renderConversation();
    this.renderModelButton();
    this.input.value = "";
    this.autosize();
    this.input.focus();
  }

  stop() {
    this.abort?.abort();
  }

  renderConversation() {
    let doc = this.document;
    this.convo.textContent = "";
    if (!this.chat.messages.length) {
      this.convo.append(
        html(
          doc,
          "div",
          { class: "hexline-claude-empty" },
          html(doc, "span", { class: "hexline-claude-empty-title" }, "Ask Claude"),
          html(doc, "span", {}, "About the page you are on, or anything else.")
        )
      );
      return;
    }
    for (let [i, m] of this.chat.messages.entries()) {
      this.convo.append(...this.messageNodes(m, i));
    }
    this.scrollDown();
  }

  messageNodes(m, index) {
    let doc = this.document;
    if (m.role === "user") {
      let nodes = [html(doc, "div", { class: "hexline-claude-user" }, m.text)];
      if (m.page) {
        let where = m.page.url.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "");
        nodes.push(html(doc, "div", { class: "hexline-claude-tool" }, svg(doc, ICONS.page, 12), html(doc, "span", {}, `Read ${where} · 1 page`)));
      }
      return nodes;
    }
    let answer = html(doc, "div", { class: "hexline-claude-answer" });
    this.fillAnswer(answer, m);
    let nodes = [answer];
    if (!m.streaming && !m.error) {
      nodes.push(this.actionRow(m, index));
    }
    return nodes;
  }

  fillAnswer(el, m) {
    let doc = this.document;
    el.textContent = "";
    if (m.thinking && Services.prefs.getBoolPref(PREFS.showThinking, true)) {
      el.append(
        html(doc, "details", { class: "hexline-claude-thinking" }, html(doc, "summary", {}, m.streaming && !m.text ? "Thinking…" : "Thinking"), html(doc, "div", {}, m.thinking))
      );
    }
    if (m.text) {
      el.append(...renderMarkdown(doc, m.text));
    } else if (m.streaming && !m.thinking) {
      el.append(html(doc, "span", { class: "hexline-claude-dots", "aria-label": "Claude is writing" }, "•••"));
    }
    if (m.error) {
      el.append(html(doc, "p", { class: "hexline-claude-error" }, m.error));
    } else if (m.stopReason === "refusal") {
      el.append(html(doc, "p", { class: "hexline-claude-error" }, "Claude declined to answer this."));
    } else if (m.stopReason === "max_tokens") {
      el.append(html(doc, "p", { class: "hexline-claude-error" }, "The answer was cut off at its length limit."));
    }
  }

  actionRow(m, index) {
    let doc = this.document;
    let button = (icon, label, fn) => html(doc, "button", { class: "hexline-claude-action", onclick: fn }, svg(doc, icon, 11), label);
    return html(
      doc,
      "div",
      { class: "hexline-claude-actions" },
      button(ICONS.copy, "Copy", () => {
        Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(m.text);
      }),
      button(ICONS.flash, "Make flashcards", () =>
        this.send("Make flashcards from your last answer: one question and answer per line, as “Q: … — A: …”.", { task: PREFS.taskFlashcards })
      ),
      button(ICONS.reload, "Retry", () => this.retry(index))
    );
  }

  scrollDown() {
    this.convo.scrollTop = this.convo.scrollHeight;
  }

  // Runs the last question again, from the answer at index.
  retry(index) {
    if (this.abort) {
      return;
    }
    let question = this.chat.messages[index - 1];
    if (!question || question.role !== "user") {
      return;
    }
    this.chat.messages = this.chat.messages.slice(0, index);
    this.renderConversation();
    this.answer();
  }

  async send(text, { page, task } = {}) {
    text = (text ?? "").trim();
    if (!text || this.abort) {
      return;
    }
    if (page && !this.pageOn && Services.prefs.getStringPref(PREFS.sharePage, "ask") !== "never") {
      this.pageOn = true;
      this.renderPageChip();
    }
    let message = { role: "user", text };
    if (this.pageOn) {
      let shared = await HexlineClaude.pageText(this.window.gBrowser.selectedBrowser);
      if (shared) {
        message.page = shared;
      }
    }
    if (task && !this.chat.messages.length && !this.chat.picked) {
      // A quick task on a fresh chat uses the model set for it in Settings > Claude AI > Models.
      let model = Services.prefs.getStringPref(task, "");
      if (model) {
        this.chat.model = model;
        this.renderModelButton();
      }
    }
    this.input.value = "";
    this.autosize();
    if (!this.chat.messages.length) {
      this.convo.textContent = "";
    }
    this.chat.messages.push(message);
    this.convo.append(...this.messageNodes(message, this.chat.messages.length - 1));
    await this.answer();
  }

  async answer() {
    let reply = { role: "assistant", text: "", thinking: "", streaming: true };
    // The API wants alternating turns: earlier failed answers are left out.
    let history = this.chat.messages.filter(m => !m.error && (m.role === "user" || m.text));
    let sentPage = !!history.at(-1)?.page;
    this.chat.messages.push(reply);
    let el = html(this.document, "div", { class: "hexline-claude-answer" });
    this.convo.append(el);
    this.fillAnswer(el, reply);
    this.scrollDown();
    this.abort = new this.window.AbortController();
    this.sendButton.classList.add("stop");
    this.sendButton.setAttribute("aria-label", "Stop");
    this.sendButton.title = "Stop";
    this.sendButton.replaceChildren(svg(this.document, ICONS.stop, 13));
    let frame = 0;
    let draw = () => {
      frame = 0;
      let atBottom = this.convo.scrollHeight - this.convo.scrollTop - this.convo.clientHeight < 40;
      this.fillAnswer(el, reply);
      if (atBottom) {
        this.scrollDown();
      }
    };
    try {
      let result = await HexlineClaude.stream({
        model: this.chat.model,
        history,
        page: sentPage,
        signal: this.abort.signal,
        onEvent: e => {
          reply[e.type === "thinking" ? "thinking" : "text"] = e.text;
          frame ||= this.window.requestAnimationFrame(draw);
        },
      });
      reply.text = result.text;
      reply.thinking = result.thinking;
      reply.stopReason = result.stopReason;
    } catch (e) {
      if (e.name === "AbortError") {
        reply.stopReason = "stopped";
      } else {
        reply.error = e.message;
      }
    }
    if (frame) {
      this.window.cancelAnimationFrame(frame);
    }
    delete reply.streaming;
    this.abort = null;
    this.sendButton.classList.remove("stop");
    this.sendButton.setAttribute("aria-label", "Send");
    this.sendButton.title = "Send";
    this.sendButton.replaceChildren(svg(this.document, ICONS.send, 13));
    let index = this.chat.messages.indexOf(reply);
    el.replaceWith(...this.messageNodes(reply, index));
    this.scrollDown();
    if (!this.private) {
      HexlineClaude.saveChat(this.chat);
    }
  }
}
