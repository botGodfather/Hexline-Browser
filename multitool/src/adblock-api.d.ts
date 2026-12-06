// The privileged adBlocker experiment API (static/experiments/adblock-*.js), available only to the built-in MultiTool.
declare namespace browser.adBlocker {
  function isEnabled(): Promise<boolean>;
  function setEnabled(enabled: boolean): Promise<void>;
  function openDashboard(): Promise<void>;
  function setPaused(paused: boolean): Promise<void>;
  function state(): Promise<{ allowed: string[]; lists: string[] }>;
  function setAllowed(lines: string[]): Promise<void>;
  function setLists(keys: string[], managed: string[]): Promise<void>;
  function tabState(tabId: number, url: string): Promise<{ page: boolean; allowed: boolean; blocked: number }>;
  function allowOnSite(tabId: number, url: string, allowed: boolean): Promise<void>;
  function pickElement(tabId: number): Promise<void>;
}
