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
