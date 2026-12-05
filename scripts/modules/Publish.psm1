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
    # npx.cmd, not npx: npx.ps1 re-runs the caller's command line in its own scope, where $script: variables are unset.
    $out = & npx.cmd --yes "wrangler@$script:WranglerVersion" @WranglerArgs 2>&1
    @{ Code = $LASTEXITCODE; Output = ($out | Out-String) }
}

# The JSON text of an R2 object, $null when it does not exist; any other failure (not logged in, network) throws,
# so "couldn't read" is never taken for "not published".
function Get-R2Json {
    param([Parameter(Mandatory)][string]$Key, [string]$Bucket = 'hexline-releases')
    $r = Invoke-Wrangler @('r2', 'object', 'get', "$Bucket/$Key", '--remote', '--pipe')
    $start = $r.Output.IndexOf('{'); $end = $r.Output.LastIndexOf('}')
    if ($r.Code -eq 0 -and $start -ge 0 -and $end -gt $start) { return $r.Output.Substring($start, $end - $start + 1) }
    if ($r.Output -match 'does not exist|NoSuchKey|\b404\b') { return $null }
    throw "Could not read $Bucket/$Key from R2 (exit $($r.Code)): $($r.Output.Trim())"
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

    # A release key is published once. If its release.json is already there, either it is live (refuse) or the
    # previous run stopped before latest.json (finish that run: point latest.json at the files already uploaded).
    $existing = Get-R2Json -Key "$base/release.json" -Bucket $Bucket
    if ($existing) {
        $latest = Get-R2Json -Key "$($Prefix)latest.json" -Bucket $Bucket
        $existingVersion = ([regex]::Match($existing, '"version"\s*:\s*"([^"]+)"')).Groups[1].Value
        $latestVersion = if ($latest) { ([regex]::Match($latest, '"version"\s*:\s*"([^"]+)"')).Groups[1].Value } else { '' }
        if ($latestVersion -eq $existingVersion) {
            throw "Release $($Manifest.version) is already published ($base/release.json exists). Raise rev in version.json."
        }
        if ($DryRun) { Write-Host "Dry run: would point $($Prefix)latest.json at the already uploaded $existingVersion"; return }
        $resume = Join-Path ([IO.Path]::GetTempPath()) ("hexline-latest-" + [guid]::NewGuid().ToString('N') + '.json')
        try {
            [IO.File]::WriteAllText($resume, $existing, (New-Object Text.UTF8Encoding $false))
            $r = Invoke-Wrangler @('r2', 'object', 'put', "$Bucket/$($Prefix)latest.json", '--file', $resume, '--content-type', 'application/json', '--cache-control', 'no-cache', '--remote')
            if ($r.Code -ne 0) { throw "Uploading $($Prefix)latest.json failed.`n$($r.Output)" }
        } finally { Remove-Item $resume -ErrorAction SilentlyContinue }
        Write-Host "Finished the earlier upload of ${existingVersion}: $($Prefix)latest.json now points at it."
        return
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

Export-ModuleMember -Function Invoke-Wrangler, Get-R2Json, New-ReleaseManifest, Get-BuildId, Publish-HexlineRelease
