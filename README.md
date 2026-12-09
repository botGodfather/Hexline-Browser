# Hexline Browser

A Hexline browser for Windows, built on Mozilla's Firefox engine (Gecko). No Chromium.

This repository holds only the Hexline layer: branding, default settings, patches, the public update-signing
certificates and the build scripts. Each build downloads the official Firefox Release source, checks Mozilla's
signature and hash, lays the Hexline layer on top and builds it with Mozilla's own tools.

## Building

Needs Windows 11 x64, [MozillaBuild](https://wiki.mozilla.org/MozillaBuild), Git for Windows and about 40 GB free.

```powershell
Import-Module .\scripts\modules\Source.psm1
$version = Read-HexlineVersion .\version.json
Get-FirefoxSource -Version $version.firefox   # verified source in C:\hb\src\firefox-<version>
```

`version.json` names the Firefox release the build is based on (`firefox`) and the Hexline revision on top of it
(`rev`). The browser shows them as `<firefox> rev <rev>`.

## Hexline MultiTool

Hexline Browser comes with the **Hexline MultiTool** (`multitool/`), a built-in add-on with Hexline's own tools. It is
built from TypeScript with esbuild and laid into the browser as a built-in add-on, so it is the only add-on that may use
the browser's privileged "experiment" APIs (`extensions.experiments.enabled` stays off for every other add-on).

### Clear my sins

The MultiTool's first tool removes every trace of sites in four categories — adult content, gambling, piracy and
dating — from your profile:

- history (and address-bar suggestions), cookies and site data, the cache for those sites, saved logins, bookmarks,
  download entries, open tabs, recently closed tabs and windows, closed and saved tab groups, "Restore Previous
  Session" (when it holds one of those sites) and older bookmark backups; saved form history is emptied;
- on ordinary sites, only matching pages are removed from history (for example a search for one of those sites);
- there is no keep list: every site on a list for a category that is turned on is cleared;
- **Clear my sins** runs from its button on the History page (with a confirmation), and optionally on its own the next time the
  browser starts after it hasn't been used for a number of days (off by default; 14 days when turned on). With a
  primary password, an automatic run never asks for it: saved logins are removed once it has been entered.

Nothing is put in place of what is removed, and nothing records what was removed: only the counts of the last run.

Category lists: [Université Toulouse Capitole (UT1)](https://dsi.ut-capitole.fr/blacklists/), CC BY-SA 4.0. They are
downloaded when the tool is first used and refreshed weekly.

### Faceit

On www.faceit.com the MultiTool shows 20-level badges in place of Faceit's 10 levels, match room stats (Elo, K/D, ADR,
win rate and form per player, win chance and Elo at stake), a map vote helper, and level progress, recent stats and Elo
won or lost per match on profiles and match history. The tool is on by default; the badges show whenever it is on, and
the match room stats, the map vote helper and the profile and history parts each have their own switch in the
MultiTool's settings. Optional automations are all off until turned on: accept and ready up click Faceit's own
buttons; copying the connect command puts a "connect …" console command, built from the page's steam://connect link,
on the clipboard; joining the server opens that steam://connect link; and posting positions writes your text into the
team chat box on the page and sends it. Apart from those clicks and that chat message, none of them changes anything on
Faceit: they only read what the match room shows, from the page and from faceit.com's own match data (read-only, with
your login).

Stats come from the FACEIT Data API through a small proxy on rosvold.dev, which holds the API key and caches answers, so
no key is needed in the browser. Besides the proxy, the tool also reads faceit.com's own pages and API as you, with your
login: who is signed in (sessions/me), Elo history and the match state. Not made or endorsed by FACEIT.

## Moving from Opera

Hexline Browser imports bookmarks, history and saved passwords from Opera and Opera GX: open the menu, choose
**Bookmarks › Manage bookmarks › Import and Backup › Import Data from Another Browser**, and pick Opera.

If your passwords don't come across (newer Chromium-based browsers can lock their saved passwords to themselves),
move them with a file instead:

1. In Opera, open `opera://password-manager/settings` and choose **Export passwords**. Opera saves a `.csv` file.
2. In Hexline Browser, open `about:logins`, click the **⋯** menu and choose **Import from a File…**, then pick that file.
3. Delete the `.csv` file afterwards. It holds your passwords in plain text.

## Extensions

Two extensions are built in. [uBlock Origin](https://github.com/gorhill/uBlock) blocks ads and is always on. [Dark Reader](https://github.com/darkreader/darkreader)
darkens every page ("Force dark pages", on by default, under **Settings › Appearance**). Both are the signed releases from
addons.mozilla.org, pinned by hash in `components/hexline/builtin-addons.json`; `scripts/update-builtin-addons.ps1`
moves them to the newest releases.

**Add-ons and themes** opens on Hexline's own catalog of hand-picked extensions (Bitwarden, 1Password, SponsorBlock).
Any other extension can still be installed from a `.xpi` file with **Install Add-on From File…** in the gear menu.

## Licence

Hexline Browser is based on Firefox source code, which is under the [Mozilla Public License 2.0](LICENSE). The files
in this repository are under the same licence, except `installer/7zSD.Win32.sfx`, which is Mozilla's build of the 7-Zip self-extractor (LGPL 2.1, see Firefox's
`other-licenses/7zstub`) with Hexline's name and icon. The built-in extensions keep their own licences and ship unchanged
(except that Dark Reader doesn't open its help page when installed): uBlock Origin is GPL 3.0 (its source is the
extension itself, and at the link above) and Dark Reader is MIT. Firefox and the Firefox logo are trademarks of the Mozilla Foundation;
Hexline Browser is not made or endorsed by Mozilla.
