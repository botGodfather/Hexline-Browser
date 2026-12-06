/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Parent side of the Ask Claude selection toolbar: hands the child's reports to the window's toolbar.

export class HexlineSelectionParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    let browser = this.browsingContext.top.embedderElement;
    let window = browser?.documentGlobal;
    let toolbar = window?.__hexlineSelection;
    if (!toolbar || browser !== window.gBrowser?.selectedBrowser) {
      return;
    }
    if (name === "Show") {
      // From a web page's process: take only a string of sane length and four finite numbers.
      let rect = data?.rect;
      let ok =
        typeof data?.text === "string" &&
        data.text.length > 0 &&
        data.text.length <= 5000 &&
        rect &&
        ["x", "y", "width", "height"].every(k => Number.isFinite(rect[k]));
      if (!ok) {
        return;
      }
      toolbar.show(browser, { text: data.text, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } });
    } else {
      toolbar.hide();
    }
  }
}
