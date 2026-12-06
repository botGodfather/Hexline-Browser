<#
.SYNOPSIS
  Moves the extensions built into Hexline Browser (uBlock Origin, Dark Reader) to their current releases on
  addons.mozilla.org, by updating the pins in components/hexline/builtin-addons.json. The next build includes them.
#>
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'modules\Features.psm1')
$changes = Update-BuiltinAddonPins -RepoRoot (Split-Path $PSScriptRoot)
if ($changes) { $changes | ForEach-Object { Write-Host $_ } } else { Write-Host 'Built-in extensions are up to date.' }
