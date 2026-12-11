/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline workspaces (Hexline Browser design canvas: sidebar workspace header, the workspace switcher, the bottom
// bar). Each window shows one workspace at a time: its tabs are shown, every other workspace's tabs are hidden.
// Pinned tabs (the essentials grid) and folders (tab groups, HexlineFolders) belong to every workspace; a tab taken out
// of a folder joins the current one. A tab's workspace is kept in session store, so it survives restarts. Ctrl+1..9 switch workspaces, as in the design.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

const PREF = "hexline.workspaces";
const HIDDEN_PREF = "hexline.workspaces.hexline";
const TAB_KEY = "hexlineWorkspace";
const WINDOW_KEY = "hexlineWorkspace";
const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

export const DEFAULT_WORKSPACES = [
  { id: "personal", name: "Personal", icon: "●", color: "#4fd18b" },
  { id: "study", name: "Study", icon: "✎", color: "#a994ff" },
  { id: "hexline", name: "Hexline", icon: "⬢", color: "#f2b546" },
];
// The workspace dialog's choices (design canvas: "New workspace dialog").
export const WORKSPACE_ICONS = ["✎", "⬢", "●", "◆", "▲", "■", "★", "♪"];
export const WORKSPACE_COLOURS = [
  ["Violet", "#a994ff"],
  ["Amber", "#f2b546"],
  ["Green", "#4fd18b"],
  ["Blue", "#5b9cf0"],
  ["Coral", "#ff7a5c"],
  ["Pink", "#d58cf0"],
];

const ICONS = {
  chevD: "M6 9l6 6 6-6",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  plus: "M12 5v14M5 12h14",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.6-1.6L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .3 2.7L6.6 8.3 4 8 3 11l2 1v1.4l-2 1 1 3 2.6-.3 1.6 1.6L8 20.3l3 1 1-2h1.4l1 2 3-1-.3-2.7 1.6-1.6 2.7.3 1-3-2-1z",
  trash: "M5 7h14M10 11v6M14 11v6M7 7l1 12h8l1-12M9.5 7V4.5h5V7",
  x: "M18 6 6 18M6 6l12 12",
};

function soft(color) {
  let n = parseInt(color.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.14)`;
}

function icon(document, d, size = 15, strokeWidth = 1.75) {
  let svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("class", "hexline-ic");
  svg.style.strokeWidth = strokeWidth;
  let path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function html(document, tag, attrs = {}, ...children) {
  let el = document.createElementNS(XHTML, tag);
  for (let [k, v] of Object.entries(attrs)) {
    if (k === "class") {
      el.className = v;
    } else if (k === "style") {
      Object.assign(el.style, v);
    } else if (k.startsWith("on")) {
      el.addEventListener(k.slice(2), v);
    } else {
      el.setAttribute(k, v);
    }
  }
  el.append(...children.filter(c => c != null));
  return el;
}

export const HexlineWorkspaces = {
  // The saved list, whole: includes the Hexline workspace even while its switch is off, so saves keep its slot.
  allSaved() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(PREF, ""));
      if (Array.isArray(list) && list.length) {
        return list;
      }
    } catch {}
    return DEFAULT_WORKSPACES;
  },

  // The workspaces to show: the Hexline workspace only while hexline.workspaces.hexline is on.
  list() {
    let all = this.allSaved();
    if (Services.prefs.getBoolPref(HIDDEN_PREF, false)) {
      return all;
    }
    let visible = all.filter(w => w.id !== "hexline");
    return visible.length ? visible : DEFAULT_WORKSPACES.filter(w => w.id !== "hexline");
  },

  save(list) {
    Services.prefs.setStringPref(PREF, JSON.stringify(list));
  },

  // Moves a workspace to toIndex within the visible order. Hidden entries (Hexline while its switch is off)
  // keep their slot in the saved list: the visible entries are re-dealt into the slots the visible ones held.
  move(id, toIndex) {
    let all = this.allSaved();
    let shown = this.list();
    let from = shown.findIndex(w => w.id === id);
    if (from < 0) {
      return;
    }
    let to = Math.max(0, Math.min(shown.length - 1, toIndex));
    if (to === from) {
      return;
    }
    let order = shown.slice();
    order.splice(to, 0, order.splice(from, 1)[0]);
    let visibleIds = new Set(shown.map(w => w.id));
    let next = 0;
    this.save(all.map(w => (visibleIds.has(w.id) ? order[next++] : w)));
  },

  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineWorkspaces) {
      return;
    }
    window.__hexlineWorkspaces = new WindowWorkspaces(window);
  },
};

class WindowWorkspaces {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    this.gBrowser = window.gBrowser;
    this.lastSelected = new Map();
    let isPrivate = window.document.documentElement.getAttribute("privatebrowsingmode") === "temporary";
    this.isPrivate = isPrivate;
    this.current = this.storedWindowWorkspace() ?? HexlineWorkspaces.list()[0].id;

    this.buildHeader();
    this.buildBottomButtons();
    this.buildPanel();

    // Tabs restored or opened before this ran: tabs without a workspace join the current one.
    for (let tab of this.gBrowser.tabs) {
      if (!tab.pinned && !this.tabWorkspace(tab)) {
        this.setTabWorkspace(tab, this.current);
      }
    }
    this.onTabOpen = e => {
      let tab = e.target;
      if (!tab.pinned && !this.tabWorkspace(tab)) {
        this.setTabWorkspace(tab, this.current);
      }
    };
    this.onTabSelect = () => {
      let tab = this.gBrowser.selectedTab;
      let ws = this.tabWorkspace(tab);
      if (!tab.pinned && !tab.group && ws && ws !== this.current) {
        // A tab from another workspace was selected (from the tab list, a link, session restore): go there.
        this.switchTo(ws, { keepSelection: true });
      }
      this.lastSelected.set(this.current, tab);
    };
    this.onSSTabRestoring = () => this.apply();
    // Into a folder: shown everywhere. Out of one: it belongs to the workspace you are in.
    this.onGrouped = () => this.apply();
    // TabUngrouped is fired at the folder (which may already be gone from the tab list) with the tab as its detail.
    this.onUngrouped = e => {
      let tab = e.detail;
      if (tab?.localName === "tab" && !tab.pinned && !tab.closing) {
        this.setTabWorkspace(tab, this.current);
        this.apply();
      }
    };
    let tc = this.gBrowser.tabContainer;
    tc.addEventListener("TabGrouped", this.onGrouped);
    window.addEventListener("TabUngrouped", this.onUngrouped);
    tc.addEventListener("TabOpen", this.onTabOpen);
    tc.addEventListener("TabSelect", this.onTabSelect);
    tc.addEventListener("SSTabRestoring", this.onSSTabRestoring);
    this.onKey = e => this.handleKey(e);
    window.addEventListener("keydown", this.onKey, true);
    this.prefObserver = () => {
      if (!HexlineWorkspaces.list().some(w => w.id === this.current)) {
        this.current = HexlineWorkspaces.list()[0].id;
      }
      this.render();
      this.apply();
    };
    Services.prefs.addObserver(PREF, this.prefObserver);
    Services.prefs.addObserver(HIDDEN_PREF, this.prefObserver);
    window.addEventListener(
      "unload",
      () => {
        tc.removeEventListener("TabGrouped", this.onGrouped);
        window.removeEventListener("TabUngrouped", this.onUngrouped);
        tc.removeEventListener("TabOpen", this.onTabOpen);
        tc.removeEventListener("TabSelect", this.onTabSelect);
        tc.removeEventListener("SSTabRestoring", this.onSSTabRestoring);
        window.removeEventListener("keydown", this.onKey, true);
        Services.prefs.removeObserver(PREF, this.prefObserver);
        Services.prefs.removeObserver(HIDDEN_PREF, this.prefObserver);
      },
      { once: true }
    );
    this.render();
    this.apply();
  }

  storedWindowWorkspace() {
    try {
      let id = lazy.SessionStore.getCustomWindowValue(this.window, WINDOW_KEY);
      return HexlineWorkspaces.list().some(w => w.id === id) ? id : null;
    } catch {
      return null;
    }
  }

  tabWorkspace(tab) {
    try {
      return lazy.SessionStore.getCustomTabValue(tab, TAB_KEY) || tab.getAttribute("hexline-workspace") || "";
    } catch {
      return tab.getAttribute("hexline-workspace") || "";
    }
  }

  setTabWorkspace(tab, id) {
    tab.setAttribute("hexline-workspace", id);
    try {
      lazy.SessionStore.setCustomTabValue(tab, TAB_KEY, id);
    } catch {}
  }

  workspace(id = this.current) {
    let list = HexlineWorkspaces.list();
    return list.find(w => w.id === id) ?? list[0];
  }

  tabsIn(id) {
    return this.gBrowser.tabs.filter(t => !t.pinned && !t.group && !t.closing && this.tabWorkspace(t) === id);
  }

  // Show the current workspace's tabs, hide the rest.
  apply() {
    let known = new Set(HexlineWorkspaces.list().map(w => w.id));
    for (let tab of this.gBrowser.tabs) {
      if (tab.pinned) {
        continue;
      }
      if (tab.group) {
        if (tab.hidden) {
          this.gBrowser.showTab(tab);
        }
        continue;
      }
      let ws = this.tabWorkspace(tab);
      if (!known.has(ws)) {
        // Its workspace was deleted or hidden: it moves to the first one.
        ws = HexlineWorkspaces.list()[0].id;
        this.setTabWorkspace(tab, ws);
      }
      if (ws === this.current) {
        if (tab.hidden) {
          this.gBrowser.showTab(tab);
        }
      } else if (!tab.hidden && !tab.selected) {
        // The selected tab is never hidden; switchTo moves the selection first.
        this.gBrowser.hideTab(tab);
      }
    }
  }

  switchTo(id, { keepSelection = false } = {}) {
    if (!HexlineWorkspaces.list().some(w => w.id === id)) {
      return;
    }
    this.current = id;
    try {
      lazy.SessionStore.setCustomWindowValue(this.window, WINDOW_KEY, id);
    } catch {}
    // Show the new workspace's tabs first, so the selection can move before the old tabs are hidden.
    for (let tab of this.tabsIn(id)) {
      this.gBrowser.showTab(tab);
    }
    if (!keepSelection) {
      let target = this.lastSelected.get(id);
      if (!target || target.closing || !target.isConnected || this.tabWorkspace(target) !== id) {
        target = this.tabsIn(id).at(-1);
      }
      if (target) {
        this.gBrowser.selectedTab = target;
      } else {
        this.gBrowser.selectedTab = this.gBrowser.addTrustedTab(this.window.BROWSER_NEW_TAB_URL);
      }
    }
    this.apply();
    this.render();
  }

  handleKey(e) {
    if (!Services.prefs.getBoolPref("hexline.workspaces.shortcuts", true)) {
      return;
    }
    // Ctrl+Shift+1…9 (Ctrl+1…9 go to tabs, as in Opera). By key position: Shift changes the character.
    if (!e.ctrlKey || e.altKey || !e.shiftKey || e.metaKey || !/^Digit[1-9]$/.test(e.code)) {
      return;
    }
    let n = parseInt(e.code.slice(5), 10);
    let list = HexlineWorkspaces.list();
    if (!(n >= 1 && n <= 9) || n > list.length || list.length < 2) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.switchTo(list[n - 1].id);
  }

  // ---------- UI ----------

  buildHeader() {
    let doc = this.document;
    let tabs = doc.getElementById("tabbrowser-tabs");
    let scrollbox = doc.getElementById("tabbrowser-arrowscrollbox");
    if (!tabs || !scrollbox) {
      return;
    }
    this.chip = html(doc, "span", { class: "hexline-ws-chip" });
    this.nameLabel = html(doc, "span", { class: "hexline-ws-name-text" });
    this.nameButton = html(
      doc,
      "button",
      { class: "hexline-ws-name", "aria-haspopup": "true", onclick: () => this.openPanel(this.header) },
      this.nameLabel,
      icon(doc, ICONS.chevD, 12)
    );
    this.optionsButton = html(
      doc,
      "button",
      {
        class: "hexline-ib hexline-ws-options",
        "aria-label": "Workspace options",
        title: "Workspace options",
        onclick: () => this.openPanel(this.header),
      },
      icon(doc, ICONS.dots, 15, 2.5)
    );
    this.header = html(doc, "div", { id: "hexline-ws-header", role: "group", "aria-label": "Workspace" }, this.chip, this.nameButton, this.optionsButton);
    tabs.insertBefore(this.header, scrollbox);
  }

  buildBottomButtons() {
    let doc = this.document;
    let bar = doc.getElementById("hexline-sidebar-bottom");
    if (!bar) {
      return;
    }
    this.bottomGroup = html(doc, "span", { id: "hexline-ws-buttons" });
    bar.prepend(this.bottomGroup);
  }

  buildPanel() {
    let doc = this.document;
    let panel = doc.createXULElement("panel");
    panel.id = "hexline-ws-panel";
    panel.setAttribute("type", "arrow");
    panel.setAttribute("position", "bottomleft topleft");
    panel.setAttribute("role", "menu");
    this.panelBody = html(doc, "div", { class: "hexline-ws-panel-body" });
    panel.append(this.panelBody);
    doc.getElementById("mainPopupSet").append(panel);
    this.panel = panel;

    let editor = doc.createXULElement("panel");
    editor.id = "hexline-ws-editor";
    editor.setAttribute("type", "arrow");
    editor.setAttribute("role", "dialog");
    editor.setAttribute("aria-label", "Workspace");
    this.editorBody = html(doc, "div", { class: "hexline-dialog" });
    editor.append(this.editorBody);
    doc.getElementById("mainPopupSet").append(editor);
    this.editor = editor;
  }

  openPanel(anchor) {
    this.renderPanel();
    this.panel.openPopup(anchor, "after_start", 28, 4);
  }

  render() {
    let ws = this.workspace();
    if (this.header) {
      this.chip.textContent = this.isPrivate ? "◐" : ws.icon;
      this.chip.style.color = this.isPrivate ? "#a994ff" : ws.color;
      this.chip.style.background = this.isPrivate ? "#1e1838" : soft(ws.color);
      this.nameLabel.textContent = this.isPrivate ? "Private window" : ws.name;
    }
    if (this.bottomGroup) {
      let doc = this.document;
      this.bottomGroup.textContent = "";
      if (this.isPrivate) {
        return;
      }
      for (let w of HexlineWorkspaces.list()) {
        let b = html(doc, "button", {
          class: "hexline-ib hexline-ws-dot",
          title: w.name,
          "aria-label": `Workspace ${w.name}`,
          "aria-pressed": String(w.id === this.current),
          style: { color: w.color },
          onclick: () => this.switchTo(w.id),
        });
        b.textContent = w.icon;
        this.bottomGroup.append(b);
      }
      this.bottomGroup.append(
        html(
          doc,
          "button",
          { class: "hexline-ib", title: "New workspace", "aria-label": "New workspace", onclick: () => this.create() },
          icon(doc, ICONS.plus, 14)
        )
      );
    }
  }

  renderPanel() {
    let doc = this.document;
    let body = this.panelBody;
    body.textContent = "";
    body.append(html(doc, "span", { class: "hexline-eyebrow" }, "WORKSPACES"));
    HexlineWorkspaces.list().forEach((w, i) => {
      let count = this.tabsIn(w.id).length;
      let row = html(
        doc,
        "button",
        {
          class: "hexline-mi hexline-ws-row",
          role: "menuitemradio",
          "aria-checked": String(w.id === this.current),
          draggable: "true",
          onclick: () => {
            this.panel.hidePopup();
            this.switchTo(w.id);
          },
        },
        html(doc, "span", { class: "hexline-ws-chip big", style: { color: w.color, background: soft(w.color) } }, w.icon),
        html(
          doc,
          "span",
          { class: "hexline-ws-text" },
          html(doc, "span", { class: "hexline-ws-row-name" }, w.name),
          html(doc, "span", { class: "hexline-ws-row-sub" }, `${count} ${count === 1 ? "tab" : "tabs"}`)
        ),
        i < 9 ? html(doc, "span", { class: "hexline-kbd-text" }, `CTRL SHIFT ${i + 1}`) : null
      );
      this.makeRowDraggable(row, w.id, i);
      body.append(row);
    });
    body.append(html(doc, "div", { class: "hexline-sep" }));
    body.append(
      html(
        doc,
        "button",
        { class: "hexline-mi", role: "menuitem", onclick: () => (this.panel.hidePopup(), this.create()) },
        icon(doc, ICONS.plus, 15),
        html(doc, "span", { class: "hexline-mi-label" }, "New workspace")
      ),
      html(
        doc,
        "button",
        { class: "hexline-mi", role: "menuitem", onclick: () => (this.panel.hidePopup(), this.rename()) },
        icon(doc, ICONS.gear, 15),
        html(doc, "span", { class: "hexline-mi-label" }, `Edit ${this.workspace().name} workspace`)
      )
    );
  }

  // Drag a row to reorder: a 2px accent line shows where it will land; a click without a drag still switches.
  makeRowDraggable(row, id, index) {
    let clear = () => {
      for (let r of this.panelBody.querySelectorAll(".hexline-ws-row")) {
        r.classList.remove("hexline-drop-before", "hexline-drop-after", "hexline-dragging");
      }
    };
    let after = e => {
      let rect = row.getBoundingClientRect();
      return e.clientY > rect.top + rect.height / 2;
    };
    row.addEventListener("dragstart", e => {
      e.dataTransfer.setData("text/x-hexline-workspace", id);
      e.dataTransfer.effectAllowed = "move";
      row.classList.add("hexline-dragging");
    });
    row.addEventListener("dragover", e => {
      if (!e.dataTransfer.types.includes("text/x-hexline-workspace")) {
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      let below = after(e);
      row.classList.toggle("hexline-drop-before", !below);
      row.classList.toggle("hexline-drop-after", below);
    });
    row.addEventListener("dragleave", () => row.classList.remove("hexline-drop-before", "hexline-drop-after"));
    row.addEventListener("drop", e => {
      let dragged = e.dataTransfer.getData("text/x-hexline-workspace");
      if (!dragged) {
        return;
      }
      e.preventDefault();
      let list = HexlineWorkspaces.list();
      let from = list.findIndex(w => w.id === dragged);
      let slot = index + (after(e) ? 1 : 0);
      clear();
      if (from >= 0) {
        HexlineWorkspaces.move(dragged, from < slot ? slot - 1 : slot);
      }
    });
    row.addEventListener("dragend", clear);
  }

  // The workspace dialog: name, icon, colour and a preview, anchored under the workspace header.
  openEditor(mode) {
    let doc = this.document;
    let list = HexlineWorkspaces.list();
    let current = this.workspace();
    let editing = mode === "rename";
    let state = editing
      ? { name: current.name, icon: current.icon, color: current.color }
      : {
          name: "",
          icon: WORKSPACE_ICONS.find(i => !list.some(w => w.icon === i)) ?? "◆",
          color: (WORKSPACE_COLOURS.find(([, c]) => !list.some(w => w.color === c)) ?? WORKSPACE_COLOURS[3])[1],
        };
    let body = this.editorBody;
    body.textContent = "";
    let previewChip = html(doc, "span", { class: "hexline-ws-chip big" });
    let previewName = html(doc, "span", { class: "hexline-ws-row-name" });
    let render = () => {
      previewChip.textContent = state.icon;
      previewChip.style.color = state.color;
      previewChip.style.background = soft(state.color);
      previewName.textContent = state.name || (editing ? current.name : "New workspace");
      for (let b of iconButtons) {
        let on = b.dataset.icon === state.icon;
        b.setAttribute("aria-checked", String(on));
        b.style.color = on ? state.color : "";
        b.style.background = on ? soft(state.color) : "";
        b.style.boxShadow = on ? `inset 0 0 0 1px ${state.color}` : "";
      }
      for (let b of colourButtons) {
        let on = b.dataset.color === state.color;
        b.setAttribute("aria-checked", String(on));
        b.style.boxShadow = `0 0 0 2px var(--hx-pop), 0 0 0 ${on ? 4 : 0}px ${b.dataset.color}`;
      }
      submit.disabled = !state.name.trim();
    };
    let input = html(doc, "input", {
      class: "hexline-field-input",
      type: "text",
      maxlength: "40",
      placeholder: "Exams, Work, Home…",
      oninput: () => {
        state.name = input.value;
        render();
      },
      onkeydown: e => {
        if (e.key === "Enter" && state.name.trim()) {
          e.preventDefault();
          save();
        }
      },
    });
    input.value = state.name;
    let iconButtons = WORKSPACE_ICONS.map(g => {
      let b = html(doc, "button", { class: "hexline-icon-choice", role: "radio", "aria-label": g, onclick: () => ((state.icon = g), render()) });
      b.dataset.icon = g;
      b.textContent = g;
      return b;
    });
    let colourButtons = WORKSPACE_COLOURS.map(([name, c]) => {
      let b = html(doc, "button", { class: "hexline-colour-choice", role: "radio", "aria-label": name, onclick: () => ((state.color = c), render()) });
      b.dataset.color = c;
      b.style.background = c;
      return b;
    });
    let n = editing ? list.findIndex(w => w.id === current.id) + 1 : list.length + 1;
    let close = () => this.editor.hidePopup();
    let save = () => {
      let name = state.name.trim();
      if (!name) {
        return;
      }
      close();
      if (editing) {
        HexlineWorkspaces.save(HexlineWorkspaces.allSaved().map(w => (w.id === current.id ? { ...w, name, icon: state.icon, color: state.color } : w)));
        return;
      }
      let ws = { id: `ws-${Date.now().toString(36)}`, name, icon: state.icon, color: state.color };
      HexlineWorkspaces.save([...HexlineWorkspaces.allSaved(), ws]);
      this.switchTo(ws.id);
    };
    let submit = html(doc, "button", { class: "hexline-btn primary", onclick: save }, editing ? "Save" : "Create workspace");
    body.append(
      html(
        doc,
        "div",
        { class: "hexline-dialog-head" },
        html(doc, "span", { class: "hexline-dialog-title" }, editing ? "Edit workspace" : "New workspace"),
        html(doc, "button", { class: "hexline-ib", "aria-label": "Close", title: "Close", onclick: close }, icon(doc, ICONS.x, 13))
      ),
      html(doc, "label", { class: "hexline-field" }, html(doc, "span", { class: "hexline-field-label" }, "NAME"), input),
      html(
        doc,
        "div",
        { class: "hexline-field" },
        html(doc, "span", { class: "hexline-field-label" }, "ICON"),
        html(doc, "div", { class: "hexline-icon-grid", role: "radiogroup", "aria-label": "Icon" }, ...iconButtons)
      ),
      html(
        doc,
        "div",
        { class: "hexline-field" },
        html(doc, "span", { class: "hexline-field-label" }, "COLOUR"),
        html(doc, "div", { class: "hexline-colour-row", role: "radiogroup", "aria-label": "Colour" }, ...colourButtons)
      ),
      html(
        doc,
        "div",
        { class: "hexline-ws-preview" },
        previewChip,
        html(
          doc,
          "span",
          { class: "hexline-ws-text" },
          previewName,
          html(doc, "span", { class: "hexline-ws-row-sub" }, editing ? `${this.tabsIn(current.id).length} tabs` : "Starts with one new tab")
        ),
        n <= 9 ? html(doc, "span", { class: "hexline-kbd-text" }, `CTRL SHIFT ${n}`) : null
      ),
      html(
        doc,
        "div",
        { class: "hexline-dialog-buttons" },
        // Deleting lives here, in the edit dialog, not in the switcher (design: the switcher has New and Edit only).
        editing && HexlineWorkspaces.list().length > 1
          ? html(doc, "button", { class: "hexline-btn danger", onclick: () => (close(), this.remove()) }, "Delete")
          : null,
        editing && HexlineWorkspaces.list().length > 1 ? html(doc, "span", { class: "hexline-spacer" }) : null,
        html(doc, "button", { class: "hexline-btn", onclick: close }, "Cancel"),
        submit
      )
    );
    render();
    this.editor.openPopup(this.header ?? this.document.getElementById("hexline-sidebar-bottom"), "after_start", 22, 4);
    this.editor.addEventListener("popupshown", () => input.focus(), { once: true });
  }

  create() {
    this.openEditor("new");
  }

  rename() {
    this.openEditor("rename");
  }

  remove() {
    let list = HexlineWorkspaces.list();
    let current = this.workspace();
    if (list.length < 2) {
      return;
    }
    let count = this.tabsIn(current.id).length;
    let ok = Services.prompt.confirm(
      this.window,
      "Delete workspace",
      `Delete the ${current.name} workspace? Its ${count} ${count === 1 ? "tab moves" : "tabs move"} to ${list.find(w => w.id !== current.id).name}.`
    );
    if (!ok) {
      return;
    }
    let next = list.find(w => w.id !== current.id);
    for (let tab of this.tabsIn(current.id)) {
      this.setTabWorkspace(tab, next.id);
    }
    this.current = next.id;
    HexlineWorkspaces.save(HexlineWorkspaces.allSaved().filter(w => w.id !== current.id));
    this.switchTo(next.id);
  }
}
