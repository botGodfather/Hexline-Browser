// The privileged clearMySins experiment API (static/experiments/), available only to the built-in MultiTool.
declare namespace browser.clearMySins {
  function baseDomains(hosts: string[]): Promise<string[]>;
  function loginsUnlocked(): Promise<boolean>;
  function sessionRestored(): Promise<void>;
  function sessionUrls(): Promise<string[]>;
  function forgetClosedHosts(hosts: string[]): Promise<number>;
  function loginHosts(): Promise<string[]>;
  function removeLogins(hosts: string[]): Promise<number>;
  function deleteSiteData(baseDomains: string[]): Promise<number>;
  function forgetPreviousSession(hosts: string[]): Promise<boolean>;
  function refreshBookmarkBackups(): Promise<void>;
  function reportResult(id: string, result: string): Promise<void>;
  function setStatus(status: string): Promise<void>;
  function openHistory(): Promise<void>;
  const onRunRequested: { addListener(cb: (id: string) => void): void };
}
