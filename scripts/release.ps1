<#
.SYNOPSIS
  Builds, tests and publishes one Hexline Browser release (the Firefox version and rev in version.json).

.DESCRIPTION
  1. Unpacks the verified Firefox source fresh and lays the Hexline layer on top.
  2. Builds an optimised release (PGO + LTO) in an empty objdir and packages it with en-US + nb-NO.
  3. Runs the browser tests against the package; a failure stops here.
  4. Makes a complete update MAR signed with the Hexline update key.
  5. Uploads installer, MAR and release.json to R2 (hexline-releases/browser/), then browser/latest.json last.
  6. Tags the commit v<firefox>-rev<rev> and pushes the tag.

  -DryRun does everything except the uploads and the tag.
  Needs: MozillaBuild, `npx wrangler login` once, keys in %LOCALAPPDATA%\Hexline\browser-keys.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -Command "& .\scripts\release.ps1 -Notes 'First change', 'Second change'"
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    # One line per change. Defaults to the commit subjects since the previous v* tag.
    [string[]]$Notes,
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Import-Module (Join-Path $PSScriptRoot 'modules\Release.psm1')

if (-not $Notes -or $Notes.Count -eq 0) {
    $prev = & git -C $root describe --tags --abbrev=0 --match 'v*' 2>$null
    $range = if ($LASTEXITCODE -eq 0 -and $prev) { "$prev..HEAD" } else { 'HEAD' }
    $Notes = @(& git -C $root log $range --no-merges --format=%s | Select-Object -First 12)
    if (-not $Notes -or $Notes.Count -eq 0) { $Notes = @('First public release.') }
}

$manifest = Invoke-HexlineRelease -RepoRoot $root -Notes $Notes -DryRun:$DryRun
Write-Host ("Hexline Browser {0} {1}" -f $manifest.displayVersion, $(if ($DryRun) { 'built and tested (dry run: nothing uploaded)' } else { 'published' })) -ForegroundColor Green
