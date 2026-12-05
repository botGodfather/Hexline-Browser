# Publishes a Hexline Browser release to Cloudflare R2 (bucket hexline-releases, prefix browser/), the same way the
# other Hexline apps do: the files first, then release.json, and browser/latest.json last, so the download page and
# the update feed switch to the new build only once everything is uploaded.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Source.psm1')

$script:WranglerVersion = '4.158.0'

function Invoke-Wrangler {
    param([string[]]$WranglerArgs)
    # Windows PowerShell turns a native command's stderr into error records; callers check the exit code instead.
    $ErrorActionPreference = 'Continue'
    $out = & npx --yes "wrangler@$script:WranglerVersion" @WranglerArgs 2>&1
    @{ Code = $LASTEXITCODE; Output = ($out | Out-String) }
}

function New-ReleaseManifest {
    param(
        [Parameter(Mandatory)]$Version,
        [Parameter(Mandatory)][string]$BuildId,
        [Parameter(Mandatory)][string]$InstallerPath,
        [Parameter(Mandatory)][string]$MarPath,
        [Parameter(Mandatory)][string[]]$Notes,
        [string]$Prefix = 'browser/'
    )
    if ($BuildId -notmatch '^\d{14}$') { throw "BuildId must be Firefox's 14-digit build ID (got '$BuildId')." }
    $key = Get-ReleaseKey -Version $Version
    $base = "$($Prefix)releases/$key"
    $installerName = "Hexline-Browser-Setup-$key.exe"
    $marName = "hexline-$key.complete.mar"
    [ordered]@{
        version        = $key
        displayVersion = Get-DisplayVersion -Version $Version
        firefoxVersion = $Version.firefox
        buildID        = $BuildId
        publishedAt    = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        key            = "$base/$installerName"
        fileName       = $installerName
        size           = (Get-Item $InstallerPath).Length
        sha256         = (Get-FileHash -Algorithm SHA256 $InstallerPath).Hash.ToLowerInvariant()
        mar            = [ordered]@{
            key      = "$base/$marName"
            fileName = $marName
            size     = (Get-Item $MarPath).Length
            sha512   = (Get-FileHash -Algorithm SHA512 $MarPath).Hash.ToLowerInvariant()
        }
        notes          = @($Notes)
    }
}

function Get-BuildId {
    param([Parameter(Mandatory)][string]$PackageDir)
    $line = Get-Content (Join-Path $PackageDir 'application.ini') | Where-Object { $_ -match '^BuildID=(\d{14})$' } | Select-Object -First 1
    if (-not $line) { throw "No BuildID in $PackageDir\application.ini." }
    ($line -split '=')[1]
}

function Publish-HexlineRelease {
    param(
        [Parameter(Mandatory)]$Manifest,
        [Parameter(Mandatory)][string]$InstallerPath,
        [Parameter(Mandatory)][string]$MarPath,
        [string]$Bucket = 'hexline-releases',
        [string]$Prefix = 'browser/',
        [switch]$DryRun
    )
    $base = $Manifest.key.Substring(0, $Manifest.key.LastIndexOf('/'))

    # Refuse to publish over an existing release: a release key is published once.
    $existing = Invoke-Wrangler @('r2', 'object', 'get', "$Bucket/$base/release.json", '--remote', '--pipe')
    if ($existing.Code -eq 0 -and $existing.Output -match '\{') {
        throw "Release $($Manifest.version) is already published ($base/release.json exists). Raise rev in version.json."
    }

    $manifestPath = Join-Path ([IO.Path]::GetTempPath()) ("hexline-release-" + [guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::WriteAllText($manifestPath, (ConvertTo-Json -InputObject $Manifest -Depth 5), (New-Object Text.UTF8Encoding $false))
    $uploads = @(
        @{ Key = $Manifest.key; File = $InstallerPath; Type = 'application/vnd.microsoft.portable-executable'; Extra = @() },
        @{ Key = $Manifest.mar.key; File = $MarPath; Type = 'application/octet-stream'; Extra = @() },
        @{ Key = "$base/release.json"; File = $manifestPath; Type = 'application/json'; Extra = @() },
        # Last: the site and the update feed read this and switch to the new build.
        @{ Key = "$($Prefix)latest.json"; File = $manifestPath; Type = 'application/json'; Extra = @('--cache-control', 'no-cache') }
    )
    try {
        foreach ($u in $uploads) {
            if ($DryRun) { Write-Host ("Dry run: would put {0} ({1:N1} MB)" -f $u.Key, ((Get-Item $u.File).Length / 1MB)); continue }
            $r = Invoke-Wrangler (@('r2', 'object', 'put', "$Bucket/$($u.Key)", '--file', $u.File, '--content-type', $u.Type) + $u.Extra + @('--remote'))
            if ($r.Code -ne 0) { throw "Uploading $($u.Key) failed; latest.json was not changed.`n$($r.Output)" }
        }
    } finally { Remove-Item $manifestPath -ErrorAction SilentlyContinue }
}

Export-ModuleMember -Function Invoke-Wrangler, New-ReleaseManifest, Get-BuildId, Publish-HexlineRelease
