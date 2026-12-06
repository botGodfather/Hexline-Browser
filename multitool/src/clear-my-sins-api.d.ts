// The privileged clearMySins experiment API (static/experiments/), available only to the built-in MultiTool.
declare namespace browser.clearMySins {
  function baseDomains(hosts: string[]): Promise<string[]>;
  function loginHosts(): Promise<string[]>;
  function removeLogins(hosts: string[]): Promise<number>;
  function deleteSiteData(baseDomains: string[]): Promise<void>;
  function forgetPreviousSession(hosts: string[]): Promise<boolean>;
  function refreshBookmarkBackups(): Promise<void>;
}
