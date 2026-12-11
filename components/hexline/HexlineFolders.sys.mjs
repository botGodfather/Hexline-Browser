/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Folders: Firefox's tab groups, as Hexline shows them. Every folder sits in its own section of the tab list, under the
// pinned tabs (Essentials and a workspace's pinned rows) and above the ordinary tabs, with a hairline under the
// section. Folders show in every workspace (HexlineWorkspaces leaves their tabs alone) but stay in their own window.
// A new folder asks for its name at once (Firefox's create panel); a folder left without a name is called "Folder".
// Deleting a folder (Firefox's "Delete folder" in the folder editor or the folders list) asks first, in Hexline's
// own dialog, which says what goes with it; so does closing a folder's last tab(s), which removes the folder.

const XHTML = "http://www.w3.org/1999/xhtml";
const DEFAULT_NAME = "Folder";
const LISTED = 5;

// The delete dialog's wording. titles: the folder's tab titles, in order.
export function folderDeleteText(name, titles) {
  let n = titles.length;
  let tabs = `${n} tab${n === 1 ? "" : "s"}`;
  let folder = (name ?? "").trim() || DEFAULT_NAME;
  return {
    title: `Delete the folder “${folder}”?`,
    count: tabs,
    list: titles.slice(0, LISTED).map(t => (t ?? "").trim() || "Untitled"),
    more: n > LISTED ? `and ${n - LISTED} more` : "",
    note: "Deleted tabs can be reopened from Recently closed tabs.",
    deleteLabel: `Delete folder and its ${tabs}`,
    keepLabel: "Keep the tabs, remove the folder",
    cancelLabel: "Cancel",
  };
}

// The question when closing tabs would empty folders. folders: [{ name, count, titles, closing }], closing being
// how many of that folder's tabs close (all of them).
export function folderCloseText(folders) {
  let tabsText = n => `${n} tab${n === 1 ? "" : "s"}`;
  let closing = folders.reduce((n, f) => n + f.closing, 0);
  let note = "Deleted tabs can be reopened from Recently closed tabs.";
  if (folders.length === 1) {
    let [f] = folders;
    let text = folderDeleteText(f.name, f.titles);
    return {
      title: text.title,
      count: tabsText(f.count),
      list: text.list,
      more: text.more,
      line: closing === 1 ? "Closing its last tab removes the folder." : `Closing these ${closing} tabs removes the folder.`,
      note,
      confirmLabel: "Close and delete the folder",
      cancelLabel: "Cancel",
    };
  }
  return {
    title: `Delete ${folders.length} folders?`,
    folders: folders.map(f => ({ name: (f.name ?? "").trim() || DEFAULT_NAME, count: tabsText(f.count) })),
    line: `Closing these ${closing} tabs removes the folders.`,
    note,
    confirmLabel: "Close and delete the folders",
    cancelLabel: "Cancel",
  };
}

// HexlinePins, only when running in the browser (this file is also loaded by plain unit tests).
function pinsMirroring() {
  try {
    return !!ChromeUtils.importESModule("resource:///modules/hexline/HexlinePins.sys.mjs").HexlinePins.isMirroring;
  } catch {
    return false;
  }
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

// Folder icons, in Hexline's stroked style (24 grid, 1.75 stroke, round ends): closed, open, and closed with a plus.
export const FOLDER_ICONS = {
  closed: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  open: "M3 17V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1M3 17l2.2-6a1.5 1.5 0 0 1 1.4-1H20a1 1 0 0 1 1 1.3l-1.8 6.2a2 2 0 0 1-1.9 1.5H5a2 2 0 0 1-2-2z",
  add: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10v6M9 13h6",
};

// A 16px folder icon (span.hexline-folder-icon). kinds: which icons it holds (the folder row has closed and open; CSS
// shows the one that fits). color: a CSS colour for it, else it takes the current colour.
export function folderIcon(document, { kinds = ["closed"], color = null } = {}) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  let span = document.createElementNS(XHTML, "span");
  span.className = "hexline-folder-icon";
  span.setAttribute("aria-hidden", "true");
  if (color) {
    span.style.color = color;
  }
  for (let kind of kinds) {
    let svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.75");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.dataset.kind = kind;
    let path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", FOLDER_ICONS[kind]);
    svg.append(path);
    span.append(svg);
  }
  return span;
}

const isGroup = el => el?.localName === "tab-group";
// A workspace's pinned row (HexlineTabList): these stay above the folders.
const isRow = el => el?.localName === "tab" && el.hasAttribute("hexline-pinned");

// Reopen closed tab (Ctrl+Shift+T) closes the blank tab it replaces; that is no close to ask about.
let undoingClose = 0;
let undoWrapped = false;
function wrapUndoCloseTab() {
  if (undoWrapped) {
    return;
  }
  undoWrapped = true;
  try {
    let { SessionWindowUI } = ChromeUtils.importESModule(
      "moz-src:///browser/components/sessionstore/SessionWindowUI.sys.mjs"
    );
    let undoCloseTab = SessionWindowUI.undoCloseTab;
    SessionWindowUI.undoCloseTab = function (...args) {
      undoingClose++;
      try {
        return undoCloseTab.apply(this, args);
      } finally {
        undoingClose--;
      }
    };
  } catch (e) {
    console.error("Hexline folders: Reopen closed tab not wrapped", e);
  }
}

export const HexlineFolders = {
  folderIcon,

  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineFolders) {
      return;
    }
    wrapUndoCloseTab();
    window.__hexlineFolders = new WindowFolders(window);
  },
};

class WindowFolders {
  constructor(window) {
    this.window = window;
    this.document = window.document;
    this.gBrowser = window.gBrowser;
    let tc = this.gBrowser.tabContainer;
    let schedule = () => this.schedule();
    let types = [
      "TabOpen", "TabClose", "TabMove", "TabShow", "TabHide", "TabPinned", "TabUnpinned", "TabGrouped", "TabUngrouped",
      "TabGroupCreate", "TabGroupRemoved", "TabGroupCollapse", "TabGroupExpand", "SSTabRestored", "SplitViewCreated",
      "SplitViewRemoved",
    ];
    for (let type of types) {
      tc.addEventListener(type, schedule);
    }
    // The create panel closed (Enter, Done or a click elsewhere): a folder still without a name gets one.
    this.onCreateDone = () => {
      let group = this.gBrowser.tabGroupMenu?.activeGroup;
      if (group && !group.label.trim()) {
        group.label = DEFAULT_NAME;
      }
    };
    window.addEventListener("TabGroupCreateDone", this.onCreateDone);
    window.addEventListener("TabUngrouped", schedule);
    // Firefox's delete buttons ask Hexline first.
    this.onCommand = e => this.interceptDelete(e);
    window.addEventListener("command", this.onCommand, true);
    this.guardClosing();
    window.addEventListener(
      "unload",
      () => {
        for (let type of types) {
          tc.removeEventListener(type, schedule);
        }
        window.removeEventListener("TabGroupCreateDone", this.onCreateDone);
        window.removeEventListener("TabUngrouped", schedule);
        window.removeEventListener("command", this.onCommand, true);
      },
      { once: true }
    );
    this.schedule();
  }

  // The tab list's top-level items after the Essentials: tabs, folders and split views, in order.
  topLevel() {
    let out = [];
    for (let tab of this.gBrowser.tabs) {
      if (tab.pinned || tab.closing) {
        continue;
      }
      let el = tab.group ?? tab.splitview ?? tab;
      if (out.at(-1) !== el && !out.includes(el)) {
        out.push(el);
      }
    }
    return out;
  }

  schedule() {
    if (this.pending) {
      return;
    }
    this.pending = true;
    this.window.setTimeout(() => {
      this.pending = false;
      if (!this.window.closed) {
        this.arrange();
        this.markEnd();
        this.addIcons();
      }
    }, 0);
  }

  // Folders, in their order, straight after the pinned rows. A tab dropped or opened among them ends up after them.
  arrange() {
    let g = this.gBrowser;
    // Mid-drag the tabs move around; the drop's TabMove comes back here.
    if (this.arranging || g.tabContainer.hasAttribute("movingtab")) {
      return;
    }
    this.arranging = true;
    try {
      let groups = this.topLevel().filter(isGroup);
      groups.forEach((group, i) => {
        let items = this.topLevel();
        let lead = 0;
        while (lead < items.length && isRow(items[lead])) {
          lead++;
        }
        let target = items[lead + i];
        if (target && target !== group) {
          g.moveTabBefore(group, target);
        }
      });
    } catch (e) {
      console.error("Hexline folders: arranging failed", e);
    } finally {
      this.arranging = false;
    }
  }

  // Each folder row gets its folder icon (open or closed, in the folder's colour; chrome.css) where tabs have theirs.
  addIcons() {
    for (let group of this.gBrowser.tabGroups) {
      let row = group.querySelector(".tab-group-label-container");
      if (row && !row.querySelector(":scope > .hexline-folder-icon")) {
        row.prepend(folderIcon(this.document, { kinds: ["closed", "open"] }));
      }
    }
  }

  // The hairline under the folder section is drawn on top of the first ordinary item shown after it (chrome.css): a
  // tab, or a whole split view.
  markEnd() {
    let items = this.topLevel();
    let last = items.findLastIndex(isGroup);
    let next = null;
    if (last >= 0) {
      for (let el of items.slice(last + 1)) {
        let tab = el.localName === "tab" ? el : el.tabs?.[0];
        if (tab && !tab.hidden && !isRow(tab)) {
          next = el;
          break;
        }
      }
    }
    for (let el of [...this.gBrowser.tabs, ...(this.gBrowser.splitViews ?? [])]) {
      el.toggleAttribute("hexline-after-folders", el === next);
    }
  }

  interceptDelete(e) {
    let id = e.target?.id;
    let group = null;
    if (id === "tabGroupEditor_deleteGroup") {
      group = this.gBrowser.tabGroupMenu?.activeGroup;
      if (group) {
        this.gBrowser.tabGroupMenu.close();
      }
    } else if (id === "open-tab-group-context-menu_delete") {
      let popup = e.target.parentElement;
      let groupId = popup?.triggerNode?.closest?.("[data-tab-group-id]")?.dataset.tabGroupId;
      group = groupId ? this.gBrowser.getTabGroupById(groupId) : null;
      if (group) {
        popup.triggerNode.closest("panel:not([keepopenongroupdelete])")?.hidePopup();
      }
    }
    if (!group) {
      return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
    (group.documentGlobal.__hexlineFolders ?? this).confirmDelete(group);
  }

  // "Delete the folder “Trip”?" with its colour, how many tabs, the first five of them, and three answers: delete it
  // with its tabs, keep the tabs (ungroup), or Cancel (focused; Esc too).
  confirmDelete(group) {
    if (!group.isConnected) {
      return;
    }
    let doc = this.document;
    let tabs = group.tabs;
    let text = folderDeleteText(group.label, tabs.map(t => t.label));
    let metrics = this.gBrowser.TabMetrics?.userTriggeredContext();
    let close = () => this.dialog.hidePopup();
    let cancel = html(doc, "button", { class: "hexline-btn", onclick: close }, text.cancelLabel);
    this.showDialog({
      groups: [group],
      icon: this.swatch(group),
      title: text.title,
      details: [...this.folderDetails(group, text), html(doc, "p", { class: "hexline-dialog-note" }, text.note)],
      buttons: [
        html(
          doc,
          "button",
          {
            class: "hexline-btn danger",
            onclick: () => {
              close();
              if (group.isConnected) {
                group.documentGlobal.gBrowser.removeTabGroup(group, { metricsContext: metrics });
              }
            },
          },
          text.deleteLabel
        ),
        html(
          doc,
          "button",
          {
            class: "hexline-btn",
            onclick: () => {
              close();
              if (group.isConnected) {
                group.ungroupTabs(metrics);
              }
            },
          },
          text.keepLabel
        ),
        cancel,
      ],
      cancel,
    });
  }

  // Closing tabs that would empty folders (their last tabs): the same question, with "Close and delete the folder"
  // or Cancel (nothing closes). close() does the close the user asked for.
  confirmClose(emptied, close) {
    let doc = this.document;
    let text = folderCloseText(
      emptied.map(({ group, closing }) => ({
        name: group.label,
        count: group.tabs.length,
        titles: group.tabs.map(t => t.label),
        closing,
      }))
    );
    let hide = () => this.dialog.hidePopup();
    let cancel = html(doc, "button", { class: "hexline-btn", onclick: hide }, text.cancelLabel);
    let details;
    if (emptied.length === 1) {
      details = this.folderDetails(emptied[0].group, text);
    } else {
      details = [
        html(
          doc,
          "ul",
          { class: "hexline-folder-tabs" },
          ...emptied.map(({ group }, i) =>
            html(
              doc,
              "li",
              {},
              this.swatch(group),
              html(doc, "span", { class: "hexline-folder-tab-title" }, text.folders[i].name),
              html(doc, "span", { class: "hexline-folder-tab-count" }, text.folders[i].count)
            )
          )
        ),
      ];
    }
    this.showDialog({
      groups: emptied.map(e => e.group),
      icon: emptied.length === 1 ? this.swatch(emptied[0].group) : null,
      title: text.title,
      details: [
        ...details,
        html(doc, "p", { class: "hexline-folder-close-line" }, text.line),
        html(doc, "p", { class: "hexline-dialog-note" }, text.note),
      ],
      buttons: [
        html(
          doc,
          "button",
          {
            class: "hexline-btn danger",
            onclick: () => {
              hide();
              this.bypass = true;
              try {
                close();
              } catch (e) {
                console.error("Hexline folders: closing failed", e);
              } finally {
                this.bypass = false;
              }
            },
          },
          text.confirmLabel
        ),
        cancel,
      ],
      cancel,
    });
  }

  // The folder's icon in its colour.
  swatch(group) {
    return folderIcon(this.document, { color: `var(--tab-group-${group.color}, ${group.color})` });
  }

  // One folder's colour and tab count, its first tabs (with their icons), and "and 2 more".
  folderDetails(group, text) {
    let doc = this.document;
    let tabs = group.tabs;
    let items = text.list.map((title, i) => {
      let image = tabs[i]?.getAttribute("image");
      return html(
        doc,
        "li",
        {},
        image
          ? html(doc, "img", { src: image, alt: "", class: "hexline-folder-tab-icon" })
          : html(doc, "span", { class: "hexline-folder-tab-icon blank", "aria-hidden": "true" }),
        html(doc, "span", { class: "hexline-folder-tab-title" }, title)
      );
    });
    return [
      html(doc, "div", { class: "hexline-folder-meta" }, html(doc, "span", {}, text.count)),
      html(doc, "ul", { class: "hexline-folder-tabs" }, ...items),
      text.more ? html(doc, "p", { class: "hexline-folder-more" }, text.more) : null,
    ].filter(Boolean);
  }

  ensureDialog() {
    let doc = this.document;
    if (this.dialog) {
      return;
    }
    this.dialog = doc.createXULElement("panel");
    this.dialog.id = "hexline-folder-delete";
    this.dialog.setAttribute("type", "arrow");
    this.dialog.setAttribute("role", "alertdialog");
    this.dialog.setAttribute("aria-labelledby", "hexline-folder-delete-title");
    this.dialog.setAttribute("aria-describedby", "hexline-folder-delete-details");
    this.dialogBody = html(doc, "div", { class: "hexline-dialog hexline-folder-dialog" });
    this.dialog.append(this.dialogBody);
    doc.getElementById("mainPopupSet").append(this.dialog);
    // Esc is Cancel; Tab and Shift+Tab stay among the buttons.
    this.dialog.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault();
        this.dialog.hidePopup();
      } else if (e.key === "Tab") {
        let buttons = [...this.dialogBody.querySelectorAll("button")];
        let i = buttons.indexOf(doc.activeElement);
        let next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : (i + 1) % buttons.length;
        buttons[next]?.focus();
        e.preventDefault();
      }
    });
  }

  // Fills and opens the folder dialog beside the (first) folder's row. It closes, as Cancel, if one of the folders
  // goes away meanwhile.
  showDialog({ groups, icon = null, title, details, buttons, cancel }) {
    let doc = this.document;
    let w = this.window;
    this.ensureDialog();
    if (this.dialog.state !== "closed") {
      this.dialog.hidePopup();
    }
    this.dialogBody.textContent = "";
    this.dialogBody.append(
      html(doc, "div", { class: "hexline-dialog-head" }, icon, html(doc, "span", { class: "hexline-dialog-title", id: "hexline-folder-delete-title" }, title)),
      html(doc, "div", { id: "hexline-folder-delete-details", class: "hexline-folder-details" }, ...details),
      html(doc, "div", { class: "hexline-dialog-buttons stacked" }, ...buttons)
    );
    let anchor = groups[0].querySelector(".tab-group-label-container");
    if (anchor?.getBoundingClientRect().width) {
      this.dialog.openPopup(anchor, "after_start", 8, 2);
    } else {
      let r = w.document.documentElement.getBoundingClientRect();
      this.dialog.openPopupAtScreen(w.mozInnerScreenX + r.width / 2 - 160, w.mozInnerScreenY + 120, false);
    }
    // Each showing has its own token: events of an earlier showing (its popuphidden can come after this one is set up)
    // leave this one alone.
    let token = (this.dialogToken = (this.dialogToken ?? 0) + 1);
    this.dialogCleanup?.();
    let onShown = () => {
      if (token === this.dialogToken) {
        cancel.focus();
      }
    };
    let onRemoved = e => {
      if (token === this.dialogToken && groups.includes(e.target)) {
        this.dialog.hidePopup();
      }
    };
    let onHidden = () => {
      if (token === this.dialogToken) {
        cleanup();
      }
    };
    let wins = [...new Set(groups.map(g => g.documentGlobal))];
    let cleanup = () => {
      for (let win of wins) {
        win.removeEventListener("TabGroupRemoved", onRemoved);
      }
      this.dialog.removeEventListener("popupshown", onShown);
      this.dialog.removeEventListener("popuphidden", onHidden);
      if (this.dialogCleanup === cleanup) {
        this.dialogCleanup = null;
      }
    };
    this.dialogCleanup = cleanup;
    for (let win of wins) {
      win.addEventListener("TabGroupRemoved", onRemoved);
    }
    this.dialog.addEventListener("popupshown", onShown);
    this.dialog.addEventListener("popuphidden", onHidden);
  }

  // ---------- Closing the last tabs of a folder ----------

  // gBrowser.removeTab and removeTabs (close button, middle click, Ctrl+W, Close tab, closing selected tabs, Close
  // tabs below) ask first when the close would empty a folder. Only closes the user makes right now (user input):
  // not window close or quit (they don't remove tabs one by one), session restore, pages closing themselves, tabs
  // moving to another window (adoption doesn't go through removeTab), or Hexline's own removals (pins). Chained with
  // HexlinePins' removeTab wrapper in either order; Firefox's beforeunload prompts come after this question.
  guardClosing() {
    let folders = this;
    let g = this.gBrowser;
    let removeTab = g.removeTab;
    g.removeTab = function (tab, options = {}) {
      let emptied = folders.asking(options, [tab]) ? folders.emptiedBy([tab]) : [];
      if (emptied.length) {
        folders.confirmClose(emptied, () => {
          if (g.tabs.includes(tab) && !tab.closing) {
            g.removeTab(tab, options);
          }
        });
        return undefined;
      }
      return removeTab.call(this, tab, options);
    };
    let removeTabs = g.removeTabs;
    g.removeTabs = function (tabs, options = {}) {
      let emptied = folders.asking(options, tabs) ? folders.emptiedBy(tabs) : [];
      if (emptied.length) {
        folders.confirmClose(emptied, () => {
          let still = tabs.filter(t => g.tabs.includes(t) && !t.closing);
          if (still.length) {
            g.removeTabs(still, options);
          }
        });
        return undefined;
      }
      return removeTabs.call(this, tabs, options);
    };
  }

  asking(options, tabs) {
    let w = this.window;
    return (
      !this.bypass &&
      !undoingClose &&
      !options?.adoptedByTab &&
      !w.closed &&
      !Services.startup.shuttingDown &&
      !!w.windowUtils?.isHandlingUserInput &&
      !pinsMirroring() &&
      !this.closesWindow(options, tabs)
    );
  }

  // Closing every tab closes the window (as Firefox does with browser.tabs.closeWindowWithLastTab): that is closing
  // a window, not deleting a folder (the folder stays in the closed window, for Reopen closed window).
  closesWindow(options, tabs) {
    let closing = new Set((tabs ?? []).filter(t => t && !t.closing));
    let open = this.gBrowser.tabs.filter(t => !t.closing);
    let all = open.length > 0 && open.every(t => closing.has(t));
    if (!all) {
      return false;
    }
    try {
      return options?.closeWindowWithLastTab ?? Services.prefs.getBoolPref("browser.tabs.closeWindowWithLastTab", true);
    } catch {
      return true;
    }
  }

  // The folders this close would leave empty, each with how many of its tabs close.
  emptiedBy(tabs) {
    let closing = new Set((tabs ?? []).filter(t => t && !t.closing));
    let out = [];
    for (let tab of closing) {
      let group = tab.group;
      if (!group || out.some(e => e.group === group)) {
        continue;
      }
      let inGroup = group.tabs.filter(t => !t.closing);
      if (inGroup.length && inGroup.every(t => closing.has(t))) {
        out.push({ group, closing: inGroup.length });
      }
    }
    return out;
  }
}
