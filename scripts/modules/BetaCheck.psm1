# Early warning for the next Firefox: applies Hexline's patches and checks its overrides against the current Firefox
# beta, about four weeks before that version is released. Only the files Hexline touches are unpacked, so a check takes
# minutes, not a build.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Source.psm1')

$script:BaseUri = 'https://archive.mozilla.org/pub/firefox/releases'
# Windows' own tar (bsdtar): Git for Windows' GNU tar, first on PATH in a Git Bash session, can't take C:\ paths.
$script:Tar = Join-Path $env:SystemRoot 'System32\tar.exe'

function Get-FirefoxBetaVersion {
    param([string]$Uri = 'https://product-details.mozilla.org/1.0/firefox_versions.json')
    $file = [IO.Path]::GetTempFileName()
    try {
        Save-RemoteFile -Uri $Uri -OutFile $file
        $version = (Get-Content -Raw $file | ConvertFrom-Json).LATEST_FIREFOX_DEVEL_VERSION
    } finally { Remove-Item $file -ErrorAction SilentlyContinue }
    if ($version -notmatch '^\d+\.0b\d+$') { throw "Unexpected LATEST_FIREFOX_DEVEL_VERSION '$version' from $Uri." }
    $version
}

# The source files Hexline's layer needs: every file a patch changes, and every file an override replaces.
function Get-HexlineTouchedFiles {
    param([Parameter(Mandatory)][string]$RepoRoot)
    $patched = foreach ($p in Get-ChildItem (Join-Path $RepoRoot 'patches') -Filter '*.patch' -File) {
        Get-Content $p.FullName | Where-Object { $_ -match '^\+\+\+ b/(.+)$' } | ForEach-Object { $Matches[1].Trim() }
    }
    $overrides = Join-Path $RepoRoot 'overrides'
    $replaced = if (Test-Path $overrides) {
        $root = (Resolve-Path $overrides).Path
        Get-ChildItem $root -Recurse -File | ForEach-Object { $_.FullName.Substring($root.Length + 1) -replace '\\', '/' }
    } else { @() }
    [pscustomobject]@{ Patched = @($patched | Sort-Object -Unique); Replaced = @($replaced | Sort-Object -Unique) }
}

# Downloads the beta's source tarball (signed SHA512SUMS, checked hash), reusing one already downloaded.
function Get-BetaTarball {
    param([Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][string]$WorkRoot)
    $downloads = Join-Path $WorkRoot "downloads\$Version"
    New-Item -ItemType Directory -Force $downloads | Out-Null
    $base = "$script:BaseUri/$Version"
    $tarName = "firefox-$Version.source.tar.xz"
    $sums = Join-Path $downloads 'SHA512SUMS'
    $sig = Join-Path $downloads 'SHA512SUMS.asc'
    $key = Join-Path $downloads 'KEY'
    $tar = Join-Path $downloads $tarName
    Save-RemoteFile "$base/SHA512SUMS" $sums
    Save-RemoteFile "$base/SHA512SUMS.asc" $sig
    Save-RemoteFile "$base/KEY" $key
    $signer = Get-SignerFingerprint -SignatureFile $sig -DataFile $sums -KeyFile $key
    if ($signer -ne '14F26682D0916CDD81E37B6D61B7B526D98F0353') { throw "SHA512SUMS for Firefox $Version has no valid signature from Mozilla's release key." }
    $line = Get-Content $sums | Where-Object { $_ -match "^([0-9a-f]{128})\s+source/$([regex]::Escape($tarName))$" } | Select-Object -First 1
    if (-not $line) { throw "SHA512SUMS for Firefox $Version lists no hash for source/$tarName." }
    $expected = ($line -split '\s+')[0]
    if (-not (Test-Path $tar) -or (Get-FileHash -Algorithm SHA512 $tar).Hash.ToLowerInvariant() -ne $expected) {
        Save-RemoteFile "$base/source/$tarName" $tar
        if ((Get-FileHash -Algorithm SHA512 $tar).Hash.ToLowerInvariant() -ne $expected) {
            Remove-Item $tar -ErrorAction SilentlyContinue
            throw "SHA-512 hash of $tarName does not match Mozilla's signed SHA512SUMS."
        }
    }
    # Only the newest beta is kept.
    Get-ChildItem (Join-Path $WorkRoot 'downloads') -Directory | Where-Object Name -ne $Version | Remove-Item -Recurse -Force
    $tar
}

function Invoke-BetaGitApply([string]$Dir, [string]$Patch, [string[]]$Extra = @()) {
    $ErrorActionPreference = 'Continue'
    $out = & git -C $Dir -c core.autocrlf=false -c core.eol=lf apply --whitespace=nowarn @Extra $Patch 2>&1
    @{ Ok = ($LASTEXITCODE -eq 0); Output = ($out | Out-String).Trim() }
}

<#
  Unpacks the files Hexline touches from the beta, applies the patches in name order (as Invoke-Overlay does) and
  checks that every override still replaces a file. A patch that doesn't apply is skipped so the rest are still tried.
  Returns { Version; FailedPatches = @(@{ Name; Output }); MissingOverrides = @(paths) }.
#>
function Test-HexlineOnFirefox {
    param(
        [Parameter(Mandatory)][string]$RepoRoot,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$TarPath,
        [Parameter(Mandatory)][string]$WorkRoot
    )
    $files = Get-HexlineTouchedFiles -RepoRoot $RepoRoot
    $dir = Join-Path $WorkRoot 'src'
    if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
    New-Item -ItemType Directory -Force $dir | Out-Null
    $list = Join-Path $WorkRoot 'files.txt'
    # A beta's tarball unpacks to firefox-163.0, not firefox-163.0b3.
    $folder = "firefox-$($Version -replace 'b\d+$', '')"
    $prefix = "$folder/"
    $names = @($files.Patched) + @($files.Replaced) | Sort-Object -Unique | ForEach-Object { $prefix + $_ }
    [IO.File]::WriteAllLines($list, [string[]]$names)
    try {
        # A file missing from the beta makes tar exit non-zero after unpacking the rest; the checks below name it.
        $ErrorActionPreference = 'Continue'
        $null = & $script:Tar -xJf $TarPath -C $dir -T $list 2>&1
        $ErrorActionPreference = 'Stop'
        $src = Join-Path $dir $folder
        if (-not (Test-Path $src)) { throw "None of Hexline's files were found in firefox-$Version.source.tar.xz." }

        $missing = @($files.Replaced | Where-Object { -not (Test-Path (Join-Path $src $_)) })
        $failed = New-Object System.Collections.Generic.List[object]
        foreach ($patch in Get-ChildItem (Join-Path $RepoRoot 'patches') -Filter '*.patch' -File | Sort-Object Name) {
            $check = Invoke-BetaGitApply $src $patch.FullName @('--check')
            if ($check.Ok) { $check = Invoke-BetaGitApply $src $patch.FullName }
            if (-not $check.Ok) { $failed.Add([pscustomobject]@{ Name = $patch.Name; Output = $check.Output }) }
        }
        [pscustomobject]@{ Version = $Version; FailedPatches = $failed.ToArray();MissingOverrides = $missing }
    } finally {
        Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
        Remove-Item $list -ErrorAction SilentlyContinue
    }
}

function Invoke-HexlineBetaCheck {
    param([Parameter(Mandatory)][string]$RepoRoot, [string]$WorkRoot = 'C:\hb\beta', [string]$Version)
    if (-not $Version) { $Version = Get-FirefoxBetaVersion }
    $tar = Get-BetaTarball -Version $Version -WorkRoot $WorkRoot
    Test-HexlineOnFirefox -RepoRoot $RepoRoot -Version $Version -TarPath $tar -WorkRoot $WorkRoot
}

Export-ModuleMember -Function Get-FirefoxBetaVersion, Get-HexlineTouchedFiles, Test-HexlineOnFirefox, Invoke-HexlineBetaCheck
