/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Content side of the Ask Claude selection toolbar (HexlineSelection.sys.mjs): reports a finished text selection
// in a page (its text and where it is) and when it goes away. Only top-level http(s) pages.

const MAX_TEXT = 5000;

export class HexlineSelectionChild extends JSWindowActorChild {
  handleEvent(event) {
    switch (event.type) {
      case "mouseup":
      case "keyup":
        // The selection is final by the time the button or key comes up (double and triple clicks select on
        // the press).
        this.report();
        break;
      case "pagehide":
        this.sendAsyncMessage("Hide");
        break;
    }
  }

  report() {
    let win = this.contentWindow;
    let selection = win?.getSelection();
    let text = selection?.toString().trim() ?? "";
    if (!text || text.length > MAX_TEXT || !selection.rangeCount) {
      this.sendAsyncMessage("Hide");
      return;
    }
    // No toolbar while typing in a field.
    let active = win.document.activeElement;
    if (active && (active.isContentEditable || /^(input|textarea)$/i.test(active.localName))) {
      this.sendAsyncMessage("Hide");
      return;
    }
    let r = selection.getRangeAt(0).getBoundingClientRect();
    this.sendAsyncMessage("Show", { text, rect: { x: r.x, y: r.y, width: r.width, height: r.height } });
  }
}
