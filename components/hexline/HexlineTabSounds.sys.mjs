/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline tab sounds: a short rising two-note chime when a tab opens and a softer falling one when a tab closes.
// The sounds are synthesised with Web Audio in each browser window, so there are no sound files to ship.
// Settings > Tabs and browsing turns them off (hexline.tabSounds.enabled); hexline.tabSounds.volume sets loudness.

export const ENABLED_PREF = "hexline.tabSounds.enabled";
export const VOLUME_PREF = "hexline.tabSounds.volume";

// Hex Violet in sound: open climbs a fifth (E5 -> B5) with an octave sparkle, close steps down (A5 -> D5), muffled.
export const SOUNDS = {
  open: {
    notes: [
      { freq: 659.25, at: 0, length: 0.22, gain: 1 },
      { freq: 987.77, at: 0.065, length: 0.3, gain: 0.9 },
      { freq: 1975.53, at: 0.065, length: 0.18, gain: 0.18, type: "triangle" },
    ],
    filter: 6000,
  },
  close: {
    notes: [
      { freq: 880, at: 0, length: 0.16, gain: 0.85 },
      { freq: 587.33, at: 0.055, length: 0.24, gain: 0.8 },
    ],
    filter: 2200,
  },
};

// Restored tabs at start-up, "close other tabs" and the like shouldn't sound like a slot machine.
const STARTUP_QUIET_MS = 3000;
const MIN_GAP_MS = 120;

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

// Windows opened while the session is still being restored at start-up are not "new" windows.
let sessionRestored = false;
try {
  lazy.SessionStore.promiseAllWindowsRestored.then(() => (sessionRestored = true));
} catch {}

class WindowTabSounds {
  constructor(window) {
    this.window = window;
    this.readyAt = Date.now();
    this.lastPlayed = 0;
    this.context = null;
    // A fresh window (Ctrl+N, New window, New private window) sounds like a new tab. Its first tab opens before this
    // runs, and pins mirrored into it fall in the quiet period, so it gets this one chime instead.
    if (window.__hexlineFreshWindow && sessionRestored) {
      this.play("open", { force: true });
    }
    let tabContainer = window.gBrowser.tabContainer;
    this.onOpen = e => {
      // A tab dragged in from another window is not a new tab.
      if (!e.detail?.adoptedTab) {
        this.play("open");
      }
    };
    this.onClose = e => {
      if (!e.detail?.adoptedBy) {
        this.play("close");
      }
    };
    tabContainer.addEventListener("TabOpen", this.onOpen);
    tabContainer.addEventListener("TabClose", this.onClose);
    window.addEventListener(
      "unload",
      () => {
        tabContainer.removeEventListener("TabOpen", this.onOpen);
        tabContainer.removeEventListener("TabClose", this.onClose);
        this.context?.close().catch(() => {});
        this.context = null;
      },
      { once: true }
    );
  }

  play(kind, { force = false } = {}) {
    if (!Services.prefs.getBoolPref(ENABLED_PREF, true)) {
      return;
    }
    let now = Date.now();
    if (!force && (now - this.readyAt < STARTUP_QUIET_MS || now - this.lastPlayed < MIN_GAP_MS)) {
      return;
    }
    this.lastPlayed = now;
    HexlineTabSounds.played.push(kind);
    let volume = Math.min(100, Math.max(0, Services.prefs.getIntPref(VOLUME_PREF, 40))) / 100;
    if (!volume) {
      return;
    }
    try {
      this.context ??= new this.window.AudioContext({ latencyHint: "interactive" });
      playSound(this.context, SOUNDS[kind], volume);
    } catch (e) {
      console.error("Hexline tab sound failed", e);
    }
  }
}

export function playSound(context, sound, volume) {
  if (context.state === "suspended") {
    context.resume();
  }
  let start = context.currentTime + 0.01;
  let master = context.createGain();
  master.gain.value = 0.28 * volume;
  let filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = sound.filter;
  filter.connect(master);
  master.connect(context.destination);
  let end = start;
  for (let note of sound.notes) {
    let osc = context.createOscillator();
    osc.type = note.type ?? "sine";
    osc.frequency.value = note.freq;
    let env = context.createGain();
    let t = start + note.at;
    // Quick 6 ms attack, then an exponential fade: a soft bell rather than a beep.
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(note.gain, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + note.length);
    osc.connect(env);
    env.connect(filter);
    osc.start(t);
    osc.stop(t + note.length + 0.02);
    end = Math.max(end, t + note.length + 0.02);
  }
  // Disconnect the graph once the sound is over.
  let timer = context.createConstantSource();
  timer.onended = () => master.disconnect();
  timer.start(start);
  timer.stop(end + 0.05);
}

export const HexlineTabSounds = {
  // Sounds played this session, newest last (for tests; a short list of words, nothing about pages).
  played: [],

  // Called before the window's layout, while Firefox still knows whether a tab is being dragged into it (tab tear-off
  // or "Move to New Window"); it forgets that once the tab is adopted, before onWindowReady.
  beforeLayout(window) {
    let adopting = false;
    try {
      adopting = !!window.gBrowserInit?.getTabToAdopt?.();
    } catch {
      let arg = window.arguments?.[0];
      adopting = !!(arg && window.XULElement.isInstance(arg));
    }
    window.__hexlineFreshWindow = !adopting;
  },

  onWindowReady(window) {
    if (window.gBrowser && !window.__hexlineTabSounds) {
      window.__hexlineTabSounds = new WindowTabSounds(window);
    }
  },
};
