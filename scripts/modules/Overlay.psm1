# Lays the Hexline layer (this repo) onto a Firefox source tree: branding, theme, update certificates, display
# version, and the patches in patches/ in name order.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Source.psm1')
Import-Module (Join-Path $PSScriptRoot 'Features.psm1')

function Invoke-GitApply([string]$SourceDir, [string]$Patch, [string[]]$Extra = @()) {
    $ErrorActionPreference = 'Continue'
    # Firefox sources are LF; with core.autocrlf=true (Git for Windows' default) git apply would write CRLF.
    $out = & git -C $SourceDir -c core.autocrlf=false -c core.eol=lf apply --whitespace=nowarn @Extra $Patch 2>&1
    @{ Ok = ($LASTEXITCODE -eq 0); Output = ($out | Out-String).Trim() }
}

# git apply can't chain several patches to the same file in one call, so they go on one at a time (each checked
# first). If one fails, the ones already applied are reversed, newest first, so the source is left as it was.
function Add-Patches([string]$SourceDir, [string[]]$Patches) {
    $applied = New-Object System.Collections.Generic.List[string]
    foreach ($patch in $Patches) {
        $check = Invoke-GitApply $SourceDir $patch @('--check')
        if ($check.Ok) { $check = Invoke-GitApply $SourceDir $patch }
        if (-not $check.Ok) {
            for ($i = $applied.Count - 1; $i -ge 0; $i--) {
                $undo = Invoke-GitApply $SourceDir $applied[$i] @('-R')
                if (-not $undo.Ok) { throw "Patch $(Split-Path -Leaf $patch) failed, and undoing $(Split-Path -Leaf $applied[$i]) failed too; unpack the source again.`n$($undo.Output)" }
            }
            throw "Patch $(Split-Path -Leaf $patch) does not apply to $SourceDir`n$($check.Output)"
        }
        $applied.Add($patch)
    }
}

function Copy-Folder([string]$From, [string]$To) {
    if (-not (Test-Path $From)) { return }
    New-Item -ItemType Directory -Force $To | Out-Null
    Copy-Item -Path (Join-Path $From '*') -Destination $To -Recurse -Force
}

# Firefox's own feature names (Firefox View, Firefox Home, ...) are Fluent terms in toolkit/branding/brandings.ftl.
# Rewrites the terms listed in TermsFile (JSON: term -> new name) in place, keeping everything else.
function Set-BrandTerms {
    param([Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][string]$TermsFile)
    if (-not (Test-Path $File) -or -not (Test-Path $TermsFile)) { return }
    $terms = Get-Content -Raw $TermsFile | ConvertFrom-Json
    $text = [IO.File]::ReadAllText($File) -replace "`r`n", "`n"
    foreach ($p in $terms.PSObject.Properties) {
        $text = [regex]::Replace($text, "(?m)^$([regex]::Escape($p.Name)) = .*$", "$($p.Name) = $($p.Value)")
    }
    [IO.File]::WriteAllText($File, $text, (New-Object Text.UTF8Encoding $false))
}

function Invoke-Overlay {
    param([Parameter(Mandatory)][string]$SourceDir, [Parameter(Mandatory)][string]$RepoRoot)
    $version = Read-HexlineVersion -Path (Join-Path $RepoRoot 'version.json')
    $patchDir = Join-Path $RepoRoot 'patches'
    $patches = @(if (Test-Path $patchDir) { Get-ChildItem -Path $patchDir -Filter '*.patch' -File | Sort-Object Name | ForEach-Object FullName })

    # Patches first: if one fails, nothing else has been copied or written.
    Add-Patches $SourceDir $patches

    Copy-Folder (Join-Path $RepoRoot 'branding\hexline') (Join-Path $SourceDir 'browser\branding\hexline')
    Copy-Folder (Join-Path $RepoRoot 'themes\hexline') (Join-Path $SourceDir 'browser\themes\addons\hexline')
    Add-HexlineComponents -SourceDir $SourceDir -RepoRoot $RepoRoot
    $certs = Join-Path $RepoRoot 'updater-certs'
    if (Test-Path $certs) {
        Get-ChildItem -Path $certs -Filter '*.der' -File | Copy-Item -Destination (Join-Path $SourceDir 'toolkit\mozapps\update\updater') -Force
    }
    $terms = Join-Path $RepoRoot 'branding\brand-terms.json'
    if (Test-Path $terms) {
        Set-BrandTerms -File (Join-Path $SourceDir 'toolkit\locales\en-US\toolkit\branding\brandings.ftl') -TermsFile $terms
        # Kept next to the branding so packaging can rename the same terms in the translations (Get-FirefoxL10n).
        $dest = Join-Path $SourceDir 'browser\branding\hexline'
        if (Test-Path $dest) { Copy-Item $terms (Join-Path $dest 'brand-terms.json') -Force }
    }
    # Mozilla's prebuilt 7-Zip self-extractor carries Firefox's name and icon; ours is rebranded (branding/build-installer-stub.mjs).
    $stub = Join-Path $RepoRoot 'installer\7zSD.Win32.sfx'
    if (Test-Path $stub) { Copy-Item $stub (Join-Path $SourceDir 'other-licenses\7zstub\firefox\7zSD.Win32.sfx') -Force }
    [IO.File]::WriteAllText((Join-Path $SourceDir 'browser\config\version_display.txt'), "$(Get-DisplayVersion -Version $version)`n")
}

Export-ModuleMember -Function Invoke-Overlay, Set-BrandTerms
