# Firefox source for Hexline Browser: which version to build, and a verified copy of Mozilla's source tarball.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Primary key of "Mozilla Software Releases <release@mozilla.com>". Releases are signed by rotating subkeys of it,
# so the check is on the primary key's fingerprint (the last field of gpg's VALIDSIG line).
$script:MozillaReleaseKey = '14F26682D0916CDD81E37B6D61B7B526D98F0353'
$script:DefaultBaseUri = 'https://archive.mozilla.org/pub/firefox/releases'
$script:VerifiedMarker = '.hexline-verified'

function Read-HexlineVersion {
    param([Parameter(Mandatory)][string]$Path)
    $data = Get-Content -Raw -Path $Path | ConvertFrom-Json
    $firefox = if ($data.PSObject.Properties['firefox']) { [string]$data.firefox } else { '' }
    if ($firefox -notmatch '^\d+\.\d+(\.\d+)?$') { throw "version.json: 'firefox' must be a Firefox version like 152.0.1 (got '$firefox')." }
    $rev = if ($data.PSObject.Properties['rev']) { $data.rev } else { $null }
    if ($rev -isnot [int] -and $rev -isnot [long] -or $rev -lt 1) { throw "version.json: 'rev' must be a whole number of 1 or more (got '$rev')." }
    [pscustomobject]@{ firefox = $firefox; rev = [int]$rev }
}

function Get-DisplayVersion {
    param([Parameter(Mandatory)]$Version)
    "$($Version.firefox) rev $($Version.rev)"
}

function Get-ReleaseKey {
    param([Parameter(Mandatory)]$Version)
    "$($Version.firefox)-rev$($Version.rev)"
}

function Save-RemoteFile {
    param([Parameter(Mandatory)][string]$Uri, [Parameter(Mandatory)][string]$OutFile)
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $client = New-Object System.Net.WebClient
    try { $client.DownloadFile($Uri, $OutFile) } finally { $client.Dispose() }
}

function Get-LatestFirefoxVersion {
    param([string]$Uri = 'https://product-details.mozilla.org/1.0/firefox_versions.json')
    $file = [IO.Path]::GetTempFileName()
    try {
        Save-RemoteFile -Uri $Uri -OutFile $file
        $version = (Get-Content -Raw $file | ConvertFrom-Json).LATEST_FIREFOX_VERSION
    } finally { Remove-Item $file -ErrorAction SilentlyContinue }
    if ($version -notmatch '^\d+\.\d+(\.\d+)?$') { throw "Unexpected LATEST_FIREFOX_VERSION '$version' from $Uri." }
    $version
}

function Get-GpgPath {
    # Always Git for Windows' (MSYS) gpg: the paths below are given in MSYS form, which a native gpg (Gpg4win) rejects.
    $git = 'C:\Program Files\Git\usr\bin\gpg.exe'
    if (Test-Path $git) { return $git }
    throw "Git for Windows' gpg not found at $git."
}

# Full path of Path, relative to PowerShell's current location (not the process directory .NET uses).
function Resolve-FullPath([string]$Path) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path) }

function ConvertTo-MsysPath([string]$Path) {
    $full = Resolve-FullPath $Path
    '/' + $full.Substring(0, 1).ToLowerInvariant() + ($full.Substring(2) -replace '\\', '/')
}

# Verifies DataFile against SignatureFile using only the keys in KeyFile (a throwaway keyring, never the user's).
# Returns the signing primary key's fingerprint, or $null when the signature is not good.
function Get-SignerFingerprint {
    param([Parameter(Mandatory)][string]$SignatureFile, [Parameter(Mandatory)][string]$DataFile, [Parameter(Mandatory)][string]$KeyFile)
    $gpg = Get-GpgPath
    $gnupgHome = Join-Path ([IO.Path]::GetTempPath()) ("hexline-gpg-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory $gnupgHome | Out-Null
    try {
        # Git for Windows' gpg is an MSYS program: with a C:/ homedir its keybox fails ("General error"), so every
        # path is handed over in MSYS form (/c/...).
        $h = ConvertTo-MsysPath $gnupgHome
        $ErrorActionPreference = 'Continue'
        & $gpg --homedir $h --batch --quiet --import (ConvertTo-MsysPath $KeyFile) 2>&1 | Out-Null
        $status = & $gpg --homedir $h --batch --status-fd 1 --verify (ConvertTo-MsysPath $SignatureFile) (ConvertTo-MsysPath $DataFile) 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        $valid = @($status | Where-Object { $_ -like '`[GNUPG:`] VALIDSIG *' })
        if ($valid.Count -ne 1) { return $null }
        ($valid[0] -split ' ')[-1].ToUpperInvariant()
    } finally {
        Remove-Item -Recurse -Force $gnupgHome -ErrorAction SilentlyContinue
    }
}

function Get-FirefoxSource {
    param(
        [Parameter(Mandatory)][string]$Version,
        [string]$WorkRoot = 'C:\hb',
        [string]$BaseUri = $script:DefaultBaseUri
    )
    if ($Version -notmatch '^\d+\.\d+(\.\d+)?$') { throw "Not a Firefox release version: '$Version'." }
    $target = Join-Path $WorkRoot "src\firefox-$Version"
    if (Test-Path (Join-Path $target $script:VerifiedMarker)) { return $target }

    $downloads = Join-Path $WorkRoot "downloads\$Version"
    New-Item -ItemType Directory -Force $downloads | Out-Null
    $base = "$($BaseUri.TrimEnd('/'))/$Version"
    $tarName = "firefox-$Version.source.tar.xz"
    $sums = Join-Path $downloads 'SHA512SUMS'
    $sig = Join-Path $downloads 'SHA512SUMS.asc'
    $key = Join-Path $downloads 'KEY'
    $tar = Join-Path $downloads $tarName
    Save-RemoteFile "$base/SHA512SUMS" $sums
    Save-RemoteFile "$base/SHA512SUMS.asc" $sig
    Save-RemoteFile "$base/KEY" $key

    $signer = Get-SignerFingerprint -SignatureFile $sig -DataFile $sums -KeyFile $key
    if ($signer -ne $script:MozillaReleaseKey) {
        throw "SHA512SUMS for Firefox $Version has no valid signature from Mozilla's release key (got '$signer')."
    }

    $line = Get-Content $sums | Where-Object { $_ -match "^([0-9a-f]{128})\s+source/$([regex]::Escape($tarName))$" } | Select-Object -First 1
    if (-not $line) { throw "SHA512SUMS for Firefox $Version lists no hash for source/$tarName." }
    $expected = ($line -split '\s+')[0]

    if (-not (Test-Path $tar) -or (Get-FileHash -Algorithm SHA512 $tar).Hash.ToLowerInvariant() -ne $expected) {
        Save-RemoteFile "$base/source/$tarName" $tar
    }
    $actual = (Get-FileHash -Algorithm SHA512 $tar).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
        Remove-Item $tar -ErrorAction SilentlyContinue
        throw "SHA-512 hash of $tarName does not match Mozilla's signed SHA512SUMS."
    }

    # Unpack beside the target and move it into place only when complete, so a cut-off unpack is never reused.
    $srcRoot = Join-Path $WorkRoot 'src'
    $partial = Join-Path $srcRoot ".partial-$Version"
    if (Test-Path $partial) { Remove-Item -Recurse -Force $partial }
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    New-Item -ItemType Directory -Force $partial | Out-Null
    # Windows' own tar by full path: Git for Windows' GNU tar, first on PATH when run from Git Bash, can't take C:\ paths.
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -xJf $tar -C $partial
    if ($LASTEXITCODE -ne 0) { throw "Unpacking $tarName failed (tar exit $LASTEXITCODE)." }
    Move-Item (Join-Path $partial "firefox-$Version") $target
    Remove-Item -Recurse -Force $partial
    Set-Content -Path (Join-Path $target $script:VerifiedMarker) -Value $expected -Encoding ascii
    $target
}

Export-ModuleMember -Function Save-RemoteFile, Read-HexlineVersion, Get-DisplayVersion, Get-ReleaseKey, Get-LatestFirefoxVersion, Get-FirefoxSource, Get-SignerFingerprint
