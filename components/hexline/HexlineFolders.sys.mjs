/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Folders: Firefox's tab groups, as Hexline shows them. Every folder sits in its own section of the tab list, under the
// pinned tabs (Essentials and a workspace's pinned rows) and above the ordinary tabs, with a hairline under the
// section. Folders show in every workspace (HexlineWorkspaces leaves their tabs alone) but stay in their own window.
// A new folder asks for its name at once (Firefox's create panel); a folder left without a name is called "Folder".
// Deleting a folder (Firefox's "Delete folder" in the folder editor or the folders list) asks first, in Hexline's
// own dialog, which says what goes with it.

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

const isGroup = el => el?.localName === "tab-group";
// A workspace's pinned row (HexlineTabList): these stay above the folders.
const isRow = el => el?.localName === "tab" && el.hasAttribute("hexline-pinned");

export const HexlineFolders = {
  onWindowReady(window) {
    if (!window.gBrowser || window.__hexlineFolders) {
      return;
    }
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
    let doc = this.document;
    let w = this.window;
    if (!this.dialog) {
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
    if (!group.isConnected) {
      return;
    }
    let tabs = group.tabs;
    let text = folderDeleteText(group.label, tabs.map(t => t.label));
    let metrics = this.gBrowser.TabMetrics?.userTriggeredContext();
    let close = () => this.dialog.hidePopup();
    let swatch = html(doc, "span", { class: "hexline-folder-swatch", "aria-hidden": "true" });
    swatch.style.background = `var(--tab-group-${group.color}, ${group.color})`;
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
    let cancel = html(doc, "button", { class: "hexline-btn", onclick: close }, text.cancelLabel);
    this.dialogBody.textContent = "";
    this.dialogBody.append(
      html(doc, "div", { class: "hexline-dialog-head" }, html(doc, "span", { class: "hexline-dialog-title", id: "hexline-folder-delete-title" }, text.title)),
      html(
        doc,
        "div",
        { id: "hexline-folder-delete-details", class: "hexline-folder-details" },
        html(doc, "div", { class: "hexline-folder-meta" }, swatch, html(doc, "span", {}, text.count)),
        html(doc, "ul", { class: "hexline-folder-tabs" }, ...items),
        text.more ? html(doc, "p", { class: "hexline-folder-more" }, text.more) : null,
        html(doc, "p", { class: "hexline-dialog-note" }, text.note)
      ),
      html(
        doc,
        "div",
        { class: "hexline-dialog-buttons stacked" },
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
        cancel
      )
    );
    let anchor = group.querySelector(".tab-group-label-container");
    if (anchor?.getBoundingClientRect().width) {
      this.dialog.openPopup(anchor, "after_start", 8, 2);
    } else {
      let r = w.document.documentElement.getBoundingClientRect();
      this.dialog.openPopupAtScreen(w.mozInnerScreenX + r.width / 2 - 160, w.mozInnerScreenY + 120, false);
    }
    this.dialog.addEventListener("popupshown", () => cancel.focus(), { once: true });
    // The folder goes away meanwhile (closed, deleted elsewhere): so does the question.
    let onRemoved = e => {
      if (e.target === group) {
        close();
      }
    };
    group.documentGlobal.addEventListener("TabGroupRemoved", onRemoved);
    this.dialog.addEventListener(
      "popuphidden",
      () => group.documentGlobal.removeEventListener("TabGroupRemoved", onRemoved),
      { once: true }
    );
  }
}
