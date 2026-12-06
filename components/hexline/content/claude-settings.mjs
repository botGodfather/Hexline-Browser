/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Settings > Claude AI and its Models sub-page (design canvas: HBWindow view=settings, section=ai / aimodels).
// The panes "claude" and "claudeModels" are listed in preferences.js (patches/062-hexline-settings.patch) with this
// file as their module. The parts Firefox has no control for (the connection switch, the key field, the usage cards
// and the model list) are small custom elements below, placed in moz-box-item rows like Firefox's own settings.

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";

const { HexlineFormat } = ChromeUtils.importESModule("resource:///modules/hexline/HexlineFormat.sys.mjs");
const { HexlineClaude, PREFS, formatTokens, formatDuration, maskKey } = ChromeUtils.importESModule(
  "resource:///modules/hexline/HexlineClaude.sys.mjs"
);

const SVG_NS = "http://www.w3.org/2000/svg";
const CHECK = "M5 12l5 5 9-10";
const KEY = "M7 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM10 12l9-9M16 6l3 3M14 8l2 2";

function el(tag, attrs = {}, ...children) {
  let node = document.createElement(tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (k === "class") {
      node.className = v;
    } else if (k.startsWith("on")) {
      node.addEventListener(k.slice(2), v);
    } else if (v != null) {
      node.setAttribute(k, v);
    }
  }
  node.append(...children.filter(c => c != null));
  return node;
}

function icon(d, size, strokeWidth = 1.75) {
  let svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "hexline-ic");
  svg.style.strokeWidth = strokeWidth;
  let path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function toggleSwitch(checked, label, onToggle) {
  let button = el(
    "button",
    { class: "hexline-sw", role: "switch", "aria-checked": String(checked), "aria-label": label, type: "button" },
    el("span")
  );
  button.addEventListener("click", e => {
    // Clicks inside a setting row must not reach the row's own click handling.
    e.stopPropagation();
    onToggle(button.getAttribute("aria-checked") !== "true");
  });
  return button;
}

// Redraws an element while it is in the page whenever Claude's data or one of the given prefs changes.
function watch(element, prefs, redraw) {
  let onChange = () => redraw();
  element._hexlineConnect = () => {
    HexlineClaude.addListener(onChange);
    for (let p of prefs) {
      Services.prefs.addObserver(p, onChange);
    }
  };
  element._hexlineDisconnect = () => {
    HexlineClaude.removeListener(onChange);
    for (let p of prefs) {
      Services.prefs.removeObserver(p, onChange);
    }
  };
}

class HexlineElement extends HTMLElement {
  connectedCallback() {
    this._hexlineConnect?.();
    this.render();
  }
  disconnectedCallback() {
    this._hexlineDisconnect?.();
  }
  render() {}
}

// Two to three segments, one chosen (Connect with, Extended thinking). Options: "value:Label|value:Label".
class HexlineSegmented extends HexlineElement {
  get value() {
    return this._value;
  }
  set value(v) {
    this._value = v;
    this.render();
  }
  render() {
    if (!this.isConnected) {
      return;
    }
    let options = (this.getAttribute("options") ?? "").split("|").map(o => o.split(":"));
    this.setAttribute("role", "radiogroup");
    this.replaceChildren(
      ...options.map(([value, label]) =>
        el(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": String(value === this._value),
            onclick: e => {
              e.stopPropagation();
              if (value !== this._value) {
                this._value = value;
                this.render();
                this.dispatchEvent(new Event("change", { bubbles: true }));
              }
            },
          },
          label
        )
      )
    );
  }
}

// The API key: a field to paste it in, or the stored key masked with a "Works" badge once /v1/models answers.
class HexlineClaudeKey extends HexlineElement {
  constructor() {
    super();
    this.state = { key: null, checking: false, error: null };
    watch(this, [PREFS.keyWorks], () => this.load());
  }
  connectedCallback() {
    super.connectedCallback();
    this.load();
  }
  async load() {
    this.state.key = await HexlineClaude.getKey();
    this.render();
  }
  async save(value) {
    if (!value.trim()) {
      return;
    }
    this.state.checking = true;
    this.state.error = null;
    this.render();
    await HexlineClaude.setKey(value);
    let result = await HexlineClaude.checkKey();
    this.state = { key: await HexlineClaude.getKey(), checking: false, error: result.ok ? null : result.error };
    this.render();
  }
  render() {
    if (!this.isConnected) {
      return;
    }
    let { key, checking, error } = this.state;
    let works = Services.prefs.getBoolPref(PREFS.keyWorks, false);
    let parts = [];
    if (!key) {
      let input = el("input", {
        class: "hexline-key-input",
        type: "password",
        placeholder: "sk-ant-…",
        "aria-label": "Anthropic API key",
        autocomplete: "off",
        spellcheck: "false",
        onkeydown: e => {
          if (e.key === "Enter") {
            e.preventDefault();
            this.save(input.value);
          }
        },
        onclick: e => e.stopPropagation(),
      });
      parts.push(
        el("span", { class: "hexline-key-field" }, icon(KEY, 13), input),
        el("button", { class: "hexline-gb", type: "button", onclick: e => (e.stopPropagation(), this.save(input.value)) }, checking ? "Checking…" : "Save")
      );
    } else {
      parts.push(el("span", { class: "hexline-key-field", "data-key": "masked" }, icon(KEY, 13), el("span", {}, maskKey(key))));
      if (checking) {
        parts.push(el("span", { class: "hexline-badge" }, "Checking…"));
      } else if (works) {
        parts.push(el("span", { class: "hexline-badge ok" }, icon(CHECK, 11, 3), "Works"));
      } else {
        parts.push(
          el("button", { class: "hexline-gb", type: "button", onclick: e => (e.stopPropagation(), this.check()) }, "Check")
        );
      }
    }
    let row = el("span", { class: "hexline-key-row" }, ...parts);
    // Changing the key is removing it and pasting the new one.
    let remove = key
      ? el("button", { class: "hexline-key-remove", type: "button", onclick: e => (e.stopPropagation(), HexlineClaude.removeKey()) }, "Remove key")
      : null;
    this.replaceChildren(...[row, remove, error ? el("span", { class: "hexline-key-error", role: "alert" }, error) : null].filter(Boolean));
  }
  async check() {
    this.state.checking = true;
    this.render();
    let result = await HexlineClaude.checkKey();
    this.state.checking = false;
    this.state.error = result.ok ? null : result.error;
    this.render();
  }
}

// Usage cards: 5-hour and weekly budgets, counted on this PC from the API's token counts.
class HexlineClaudeUsage extends HexlineElement {
  constructor() {
    super();
    watch(this, [PREFS.budget5h, PREFS.budgetWeek, PREFS.connection], () => this.render());
  }
  async render() {
    if (!this.isConnected) {
      return;
    }
    if (HexlineClaude.connection !== "api") {
      this.replaceChildren(
        el(
          "p",
          { class: "hexline-usage-note" },
          "Your plan's limits are on claude.ai, in Settings > Usage. They apply there, in the Claude panel and in Claude's other apps."
        )
      );
      return;
    }
    let usage = await HexlineClaude.usage();
    let card = (title, u, span) => {
      let resets = u.resetsAt
        ? `Frees up ${span > 1 ? HexlineFormat.dayAndTime(new Date(u.resetsAt)) : HexlineFormat.time(new Date(u.resetsAt))}, in ${formatDuration(u.resetsIn)}`
        : "Nothing used yet";
      let fill = el("span", { class: "hexline-usage-fill" });
      fill.style.width = `${u.pct}%`;
      fill.style.background = u.colour;
      let value = el("span", { class: "hexline-usage-value" }, `${u.pct}%`);
      value.style.color = u.colour;
      return el(
        "div",
        { class: "hexline-usage-card" },
        el("div", { class: "hexline-usage-head" }, el("span", {}, title), value),
        el("div", { class: "hexline-usage-bar" }, fill),
        el("span", { class: "hexline-usage-foot" }, `${formatTokens(u.used)} of ${formatTokens(u.budget)} · ${resets}`)
      );
    };
    this.replaceChildren(card("5-hour limit · your budget", usage.fiveHour, 0), card("Weekly limit · your budget", usage.week, 7));
  }
}

// One line of mono text: the setting's value (This month's tokens, the Alt+C shortcut).
class HexlineText extends HexlineElement {
  get value() {
    return this._value;
  }
  set value(v) {
    this._value = v;
    this.render();
  }
  render() {
    if (this.isConnected) {
      this.textContent = this._value ?? this.getAttribute("text") ?? "";
    }
  }
}

// Settings > Claude AI > Models: every model the key can use, with Default and In picker.
class HexlineClaudeModels extends HexlineElement {
  constructor() {
    super();
    watch(this, [PREFS.defaultModel, PREFS.pickerModels, PREFS.customModels, PREFS.showOlder, PREFS.connection], () => this.render());
  }
  async render() {
    if (!this.isConnected) {
      return;
    }
    let models = await HexlineClaude.models();
    this.replaceChildren(
      ...models.map(m =>
        el(
          "div",
          { class: "hexline-model-row", "data-model": m.id },
          el(
            "div",
            { class: "hexline-model-text" },
            el(
              "span",
              { class: "hexline-model-name" },
              m.name,
              m.tag ? el("span", { class: `hexline-model-tag ${m.tag === "NEWEST" ? "new" : ""}` }, m.tag) : null
            ),
            m.desc ? el("span", { class: "hexline-model-desc" }, m.desc) : null,
            el("span", { class: "hexline-model-id" }, m.id)
          ),
          m.isDefault
            ? el("span", { class: "hexline-model-default" }, icon(CHECK, 11, 2.5), "Default")
            : el(
                "button",
                {
                  class: "hexline-gb small",
                  type: "button",
                  onclick: e => (e.stopPropagation(), Services.prefs.setStringPref(PREFS.defaultModel, m.id)),
                },
                "Make default"
              ),
          el(
            "label",
            { class: "hexline-model-picker" },
            "In picker",
            toggleSwitch(m.inPicker, `${m.short} in picker`, on => HexlineClaude.setInPicker(m.id, on))
          )
        )
      )
    );
  }
}

// A model ID that is not in the list yet, or a pinned version.
class HexlineClaudeCustomModel extends HexlineElement {
  render() {
    if (!this.isConnected || this.firstChild) {
      return;
    }
    let input = el("input", {
      class: "hexline-key-input mono",
      placeholder: "claude-opus-4-8-…",
      "aria-label": "Model ID",
      spellcheck: "false",
      onclick: e => e.stopPropagation(),
      onkeydown: e => e.key === "Enter" && add(),
    });
    let note = el("span", { class: "hexline-key-error", role: "status" });
    let add = () => {
      if (HexlineClaude.addCustomModel(input.value)) {
        input.value = "";
        note.textContent = "";
      } else {
        note.textContent = "That does not look like a model ID.";
      }
    };
    this.append(
      el(
        "span",
        { class: "hexline-key-row wide" },
        el("span", { class: "hexline-key-field grow" }, input),
        el("button", { class: "hexline-gb", type: "button", onclick: e => (e.stopPropagation(), add()) }, "Add")
      ),
      note
    );
  }
}

customElements.define("hexline-segmented", HexlineSegmented);
customElements.define("hexline-claude-key", HexlineClaudeKey);
customElements.define("hexline-claude-usage", HexlineClaudeUsage);
customElements.define("hexline-text", HexlineText);
customElements.define("hexline-claude-models", HexlineClaudeModels);
customElements.define("hexline-claude-custom-model", HexlineClaudeCustomModel);

Preferences.addAll([
  { id: PREFS.enabled, type: "bool" },
  { id: PREFS.connection, type: "string" },
  { id: PREFS.budget5h, type: "int" },
  { id: PREFS.budgetWeek, type: "int" },
  { id: PREFS.warnAt, type: "int" },
  { id: PREFS.defaultModel, type: "string" },
  { id: PREFS.pickerModels, type: "string" },
  { id: PREFS.showOlder, type: "bool" },
  { id: PREFS.thinking, type: "string" },
  { id: PREFS.thinkingBudget, type: "int" },
  { id: PREFS.showThinking, type: "bool" },
  { id: PREFS.sharePage, type: "string" },
  { id: PREFS.selection, type: "bool" },
  { id: PREFS.taskSelection, type: "string" },
  { id: PREFS.taskSummarise, type: "string" },
  { id: PREFS.taskFlashcards, type: "string" },
]);

const intSetting = (id, pref, extra = {}) =>
  Preferences.addSetting({ id, pref, get: v => String(v), set: v => parseInt(v, 10), ...extra });
const isApi = deps => deps.hexlineClaudeConnection.value === "api";

Preferences.addSetting({ id: "hexlineClaudeEnabled", pref: PREFS.enabled });
Preferences.addSetting({ id: "hexlineClaudeConnection", pref: PREFS.connection });
Preferences.addSetting({ id: "hexlineClaudeConnectionRow" });
Preferences.addSetting({
  id: "hexlineClaudeAccountRow",
  deps: ["hexlineClaudeConnection"],
  visible: deps => !isApi(deps),
});
Preferences.addSetting({
  id: "hexlineClaudeSignOut",
  onUserClick: async () => {
    let { SiteDataManager } = ChromeUtils.importESModule("resource:///modules/SiteDataManager.sys.mjs");
    await SiteDataManager.remove(["claude.ai", "anthropic.com"]);
  },
});
Preferences.addSetting({
  id: "hexlineClaudeKeyRow",
  deps: ["hexlineClaudeConnection"],
  visible: isApi,
});
Preferences.addSetting({ id: "hexlineClaudeKey" });
intSetting("hexlineClaudeBudget5h", PREFS.budget5h, { deps: ["hexlineClaudeConnection"], visible: isApi });
intSetting("hexlineClaudeBudgetWeek", PREFS.budgetWeek, { deps: ["hexlineClaudeConnection"], visible: isApi });

// "Opus 5.5 by default · 4 in the picker"
let modelSummary = { name: "Opus 5.5", count: 4 };
Preferences.addSetting({
  id: "hexlineClaudeModelsLink",
  setup(emitChange) {
    let update = async () => {
      let models = await HexlineClaude.models();
      let def = models.find(m => m.isDefault);
      modelSummary = { name: def?.short ?? HexlineClaude.defaultModel, count: models.filter(m => m.inPicker).length };
      emitChange();
    };
    update();
    let prefs = [PREFS.defaultModel, PREFS.pickerModels, PREFS.customModels];
    for (let p of prefs) {
      Services.prefs.addObserver(p, update);
    }
    return () => prefs.forEach(p => Services.prefs.removeObserver(p, update));
  },
  getControlConfig: config => ({ ...config, l10nArgs: modelSummary }),
});
Preferences.addSetting({ id: "hexlineClaudeSharePage", pref: PREFS.sharePage });
Preferences.addSetting({ id: "hexlineClaudeSelection", pref: PREFS.selection });
Preferences.addSetting({ id: "hexlineClaudeShortcutRow" });
Preferences.addSetting({ id: "hexlineClaudeShortcut", get: () => "ALT C" });

Preferences.addSetting({ id: "hexlineClaudeUsageCards" });
let month = { questions: 0, pages: 0, tokens: 0 };
Preferences.addSetting({
  id: "hexlineClaudeMonthRow",
  deps: ["hexlineClaudeConnection"],
  visible: isApi,
  setup(emitChange) {
    let update = async () => {
      month = (await HexlineClaude.usage()).month;
      emitChange();
    };
    update();
    HexlineClaude.addListener(update);
    return () => HexlineClaude.removeListener(update);
  },
  getControlConfig: config => ({ ...config, l10nArgs: { questions: month.questions, pages: month.pages } }),
});
Preferences.addSetting({
  id: "hexlineClaudeMonth",
  deps: ["hexlineClaudeMonthRow"],
  get: () => formatTokens(month.tokens),
});
intSetting("hexlineClaudeWarnAt", PREFS.warnAt, { deps: ["hexlineClaudeConnection"], visible: isApi });
Preferences.addSetting({ id: "hexlineClaudeHistoryRow" });
Preferences.addSetting({
  id: "hexlineClaudeClearHistory",
  onUserClick: () => HexlineClaude.clearHistory(),
});

// Models sub-page.
Preferences.addSetting({ id: "hexlineClaudeModelList" });
Preferences.addSetting({ id: "hexlineClaudeShowOlder", pref: PREFS.showOlder });

// The per-task selects list the models from the list above.
let modelOptions = [];
let taskSetting = (id, pref) =>
  Preferences.addSetting({
    id,
    pref,
    setup(emitChange) {
      let update = async () => {
        modelOptions = (await HexlineClaude.models()).map(m => ({ value: m.id, label: m.short }));
        emitChange();
      };
      update();
      let prefs = [PREFS.customModels, PREFS.showOlder];
      for (let p of prefs) {
        Services.prefs.addObserver(p, update);
      }
      return () => prefs.forEach(p => Services.prefs.removeObserver(p, update));
    },
    getControlConfig(config, deps, setting) {
      let options = [...modelOptions];
      if (setting.value && !options.some(o => o.value === setting.value)) {
        options.push({ value: setting.value, label: setting.value });
      }
      return {
        ...config,
        options: options.map(o => ({ value: o.value, controlAttrs: { label: o.label } })),
      };
    },
  });
taskSetting("hexlineClaudeTaskChat", PREFS.defaultModel);
taskSetting("hexlineClaudeTaskSelection", PREFS.taskSelection);
taskSetting("hexlineClaudeTaskSummarise", PREFS.taskSummarise);
taskSetting("hexlineClaudeTaskFlashcards", PREFS.taskFlashcards);

Preferences.addSetting({ id: "hexlineClaudeThinkingRow" });
Preferences.addSetting({ id: "hexlineClaudeThinking", pref: PREFS.thinking });
intSetting("hexlineClaudeThinkingBudget", PREFS.thinkingBudget);
Preferences.addSetting({ id: "hexlineClaudeShowThinking", pref: PREFS.showThinking });
Preferences.addSetting({ id: "hexlineClaudeCustomModel" });

const row = (id, l10nId, control, extra = {}) => ({
  id: `${id}Row`,
  l10nId,
  control: "moz-box-item",
  items: [{ id, control, slot: "actions", ...extra }],
});

SettingGroupManager.registerGroups({
  hexlineClaude: {
    l10nId: "hexline-claude-group",
    iconSrc: "chrome://browser/content/hexline/icons/spark.svg",
    headingLevel: 2,
    items: [
      { id: "hexlineClaudeEnabled", l10nId: "hexline-claude-enabled", control: "moz-toggle" },
      row("hexlineClaudeConnection", "hexline-claude-connection", "hexline-segmented", {
        controlAttrs: { options: "account:Claude account|api:API key", "aria-label": "Connect with" },
      }),
      {
        id: "hexlineClaudeAccountRow",
        l10nId: "hexline-claude-account",
        control: "moz-box-item",
        items: [{ id: "hexlineClaudeSignOut", l10nId: "hexline-claude-sign-out", control: "moz-button", slot: "actions" }],
      },
      {
        id: "hexlineClaudeKeyRow",
        l10nId: "hexline-claude-key",
        control: "moz-box-item",
        items: [{ id: "hexlineClaudeKey", control: "hexline-claude-key", slot: "actions" }],
      },
      {
        id: "hexlineClaudeBudget5h",
        l10nId: "hexline-claude-budget-5h",
        control: "moz-select",
        options: [100000, 200000, 500000, 1000000, 2000000].map(v => ({ value: String(v), controlAttrs: { label: formatTokens(v) } })),
      },
      {
        id: "hexlineClaudeBudgetWeek",
        l10nId: "hexline-claude-budget-week",
        control: "moz-select",
        options: [500000, 1000000, 2000000, 5000000, 10000000].map(v => ({ value: String(v), controlAttrs: { label: formatTokens(v) } })),
      },
      { id: "hexlineClaudeModelsLink", l10nId: "hexline-claude-models-link", control: "moz-box-button", loadPane: "claudeModels" },
      {
        id: "hexlineClaudeSharePage",
        l10nId: "hexline-claude-share-page",
        control: "moz-select",
        options: [
          { value: "ask", l10nId: "hexline-claude-share-ask" },
          { value: "always", l10nId: "hexline-claude-share-always" },
          { value: "never", l10nId: "hexline-claude-share-never" },
        ],
      },
      { id: "hexlineClaudeSelection", l10nId: "hexline-claude-selection", control: "moz-toggle" },
      row("hexlineClaudeShortcut", "hexline-claude-shortcut", "hexline-text", { controlAttrs: { class: "hexline-kbd" } }),
    ],
  },
  hexlineClaudeUsage: {
    l10nId: "hexline-claude-usage-group",
    headingLevel: 2,
    items: [
      { id: "hexlineClaudeUsageCards", control: "hexline-claude-usage" },
      {
        id: "hexlineClaudeMonthRow",
        l10nId: "hexline-claude-month",
        control: "moz-box-item",
        items: [{ id: "hexlineClaudeMonth", control: "hexline-text", slot: "actions", controlAttrs: { class: "hexline-mono" } }],
      },
      {
        id: "hexlineClaudeWarnAt",
        l10nId: "hexline-claude-warn-at",
        control: "moz-select",
        options: [50, 60, 70, 80, 90].map(v => ({ value: String(v), controlAttrs: { label: `${v}%` } })),
      },
      {
        id: "hexlineClaudeHistoryRow",
        l10nId: "hexline-claude-history",
        control: "moz-box-item",
        items: [
          {
            id: "hexlineClaudeClearHistory",
            l10nId: "hexline-claude-clear-history",
            control: "moz-button",
            slot: "actions",
            controlAttrs: { type: "destructive" },
          },
        ],
      },
    ],
  },
  hexlineClaudeModels: {
    l10nId: "hexline-claude-models-group",
    headingLevel: 2,
    items: [
      { id: "hexlineClaudeModelList", control: "hexline-claude-models" },
      { id: "hexlineClaudeShowOlder", l10nId: "hexline-claude-show-older", control: "moz-toggle" },
    ],
  },
  hexlineClaudeTasks: {
    l10nId: "hexline-claude-tasks-group",
    headingLevel: 2,
    items: [
      { id: "hexlineClaudeTaskChat", l10nId: "hexline-claude-task-chat", control: "moz-select" },
      { id: "hexlineClaudeTaskSelection", l10nId: "hexline-claude-task-selection", control: "moz-select" },
      { id: "hexlineClaudeTaskSummarise", l10nId: "hexline-claude-task-summarise", control: "moz-select" },
      { id: "hexlineClaudeTaskFlashcards", l10nId: "hexline-claude-task-flashcards", control: "moz-select" },
    ],
  },
  hexlineClaudeThinkingGroup: {
    l10nId: "hexline-claude-thinking-group",
    headingLevel: 2,
    items: [
      row("hexlineClaudeThinking", "hexline-claude-thinking", "hexline-segmented", {
        controlAttrs: { options: "off:Off|auto:Auto|always:Always", "aria-label": "Extended thinking" },
      }),
      {
        id: "hexlineClaudeThinkingBudget",
        l10nId: "hexline-claude-thinking-budget",
        control: "moz-select",
        options: [4000, 8000, 16000, 32000].map(v => ({ value: String(v), controlAttrs: { label: formatTokens(v) } })),
      },
      { id: "hexlineClaudeShowThinking", l10nId: "hexline-claude-show-thinking", control: "moz-toggle" },
    ],
  },
  hexlineClaudeCustom: {
    l10nId: "hexline-claude-custom-group",
    headingLevel: 2,
    items: [{ id: "hexlineClaudeCustomModel", control: "hexline-claude-custom-model" }],
  },
});
