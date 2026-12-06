/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Hexline Browser feature defaults (browser/components/hexline).

// Force dark pages: the built-in Dark Reader darkens every site. Settings > Appearance > Force dark pages.
pref("hexline.forceDark.enabled", true);
// A short Hexline sound when a tab opens and a different one when it closes. Settings > Tabs and browsing.
pref("hexline.tabSounds.enabled", true);
// Loudness of the tab sounds, 0-100.
pref("hexline.tabSounds.volume", 40);

// Hexline's new tab and home page (HexlineNewTab.sys.mjs).
pref("hexline.newtab.enabled", true);
// Name in the new tab greeting ("Good morning, <name>"); empty: no name.
pref("hexline.userName", "");
// Ctrl+1..9 switch workspaces (HexlineWorkspaces.sys.mjs); off: Firefox's jump to tab 1..9.
pref("hexline.workspaces.shortcuts", true);
// The web panel rail at the far left (HexlinePanels.sys.mjs).
pref("hexline.webPanels.show", true);
// Glance (HexlineGlance.sys.mjs): Shift+click on a link previews it over the window instead of a new window.
pref("hexline.glance.enabled", true);
// Compact mode (HexlineChrome.sys.mjs): sidebar and top bar hidden, a floating address pill.
pref("hexline.compact", false);

// Claude AI (Settings > Claude AI; HexlineClaude.sys.mjs). Off: no Claude panel.
pref("hexline.claude.enabled", true);
// "account": the Claude panel is claude.ai with the user's plan. "api": Hexline's own chat with the user's API key,
// which is kept in the login manager, never in prefs.
pref("hexline.claude.connection", "account");
// Set when the stored API key last answered /v1/models.
pref("hexline.claude.keyWorks", false);
// Token budgets Hexline keeps for an API key (it has no limits of its own), over 5 hours and 7 days.
pref("hexline.claude.budget5h", 200000);
pref("hexline.claude.budgetWeek", 2000000);
// A notice in the Claude panel when either budget passes this percentage.
pref("hexline.claude.warnAt", 80);
// The model new chats start with, the ones in the panel's picker (JSON list; empty: Hexline's four) and model IDs
// added by hand (JSON list).
pref("hexline.claude.defaultModel", "claude-opus-5-5");
pref("hexline.claude.pickerModels", "");
pref("hexline.claude.customModels", "");
pref("hexline.claude.showOlder", false);
// Models for quick tasks: selected text, summarising a page, flashcards.
pref("hexline.claude.model.selection", "claude-haiku-4-5");
pref("hexline.claude.model.summarise", "claude-sonnet-4-6");
pref("hexline.claude.model.flashcards", "claude-opus-4-8");
// Extended thinking: "off", "auto" or "always"; the budget is for models that take a fixed one.
pref("hexline.claude.thinking", "auto");
pref("hexline.claude.thinkingBudget", 16000);
pref("hexline.claude.showThinking", true);
// Whether the chat may send the page you are on: "ask" (the This page chip decides), "always" or "never".
pref("hexline.claude.sharePage", "ask");
// The Ask Claude button on selected text.
pref("hexline.claude.selectionButton", true);

// Firefox's own prefs that Hexline sets differently are in HexlineDefaults.sys.mjs: this file is read before
// Firefox's firefox.js, so values for Firefox's prefs here would be overwritten.
