# One Hexline Browser release, start to finish: a clean build of the Firefox release named in version.json with the
# Hexline layer on top, the browser tests on the packaged build, a signed complete update MAR, and the upload to R2.
# Used by scripts/release.ps1 (by hand) and by the nightly pipeline.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
foreach ($m in 'Source', 'Overlay', 'Build', 'Update', 'Publish') { Import-Module (Join-Path $PSScriptRoot "$m.psm1") }

$script:WorkRoot = 'C:\hb'
$script:LockStream = $null
$script:LockDepth = 0

# One build at a time across the nightly job, the logon catch-up and a manual release.ps1. The lock is an open file
# handle (no sharing), so Windows releases it when the process ends, however it ends. Re-entrant within a process.
function Enter-ReleaseLock {
    param([string]$LockFile = 'C:\hb\release.lock')
    if ($script:LockDepth -gt 0) { $script:LockDepth++; return $true }
    New-Item -ItemType Directory -Force (Split-Path $LockFile) | Out-Null
    try { $script:LockStream = [IO.File]::Open($LockFile, 'OpenOrCreate', 'ReadWrite', 'None') }
    catch [IO.IOException] { return $false }
    $script:LockDepth = 1
    $true
}

function Exit-ReleaseLock {
    if ($script:LockDepth -le 0) { return }
    $script:LockDepth--
    if ($script:LockDepth -eq 0) { $script:LockStream.Dispose(); $script:LockStream = $null }
}

# True when HEAD is exactly one commit on top of $Remote and that commit changes nothing but version.json.
function Test-OnlyVersionBumpAhead {
    param([Parameter(Mandatory)][string]$RepoRoot, [Parameter(Mandatory)][string]$Remote)
    $parent = & git -C $RepoRoot rev-parse 'HEAD~1' 2>$null
    if ($LASTEXITCODE -or -not $parent -or "$parent".Trim() -ne $Remote) { return $false }
    $files = @(& git -C $RepoRoot diff --name-only $Remote HEAD)
    return ($files.Count -eq 1 -and $files[0] -eq 'version.json')
}

# Releases are public and must match a public commit: only from a clean main that equals origin/main.
# -AllowVersionBump: the nightly pipeline commits the version.json bump for a new Firefox before building and pushes it
# only after a good release, so main may then be exactly that one bump commit ahead of origin/main.
function Assert-ReleasableRepo {
    param([Parameter(Mandatory)][string]$RepoRoot, [switch]$AllowVersionBump)
    $ErrorActionPreference = 'Continue'
    $branch = (& git -C $RepoRoot rev-parse --abbrev-ref HEAD).Trim()
    if ($branch -ne 'main') { throw "Releases are built from main only (the repo is on '$branch')." }
    $dirty = & git -C $RepoRoot status --porcelain --untracked-files=no
    if ($dirty) { throw "The repo has uncommitted changes; commit or stash them before a release:`n$($dirty -join "`n")" }
    if ((& git -C $RepoRoot remote) -contains 'origin') {
        & git -C $RepoRoot fetch -q origin main 2>&1 | Out-Null
        if ($LASTEXITCODE) { throw 'git fetch origin main failed.' }
        $head = (& git -C $RepoRoot rev-parse HEAD).Trim(); $remote = (& git -C $RepoRoot rev-parse origin/main).Trim()
        if ($head -ne $remote -and -not ($AllowVersionBump -and (Test-OnlyVersionBumpAhead -RepoRoot $RepoRoot -Remote $remote))) {
            throw "main ($head) is not the same as origin/main ($remote); push or pull first."
        }
    }
}

# Release builds always start from a fresh source unpack and an empty objdir: generated files such as the exe
# version resources are not rebuilt when branding changes, so an old objdir can leak stale names into a release.
function Clear-BuildTree {
    param([Parameter(Mandatory)][string]$FirefoxVersion)
    Stop-ObjDirProcesses
    foreach ($dir in (Join-Path $script:WorkRoot 'obj'), (Join-Path $script:WorkRoot "src\firefox-$FirefoxVersion")) {
        if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
    }
}

# The browser tests (tests\browser, kept on this PC only) against the packaged build. Releases are made on this PC,
# so a missing test folder is an error rather than a skipped gate.
function Invoke-SmokeTests {
    param([Parameter(Mandatory)][string]$RepoRoot, [Parameter(Mandatory)][string]$PackageDir, [Parameter(Mandatory)][string]$InstallerPath)
    $tests = Join-Path $RepoRoot 'tests\browser'
    if (-not (Test-Path (Join-Path $tests 'package.json'))) { throw "Browser tests not found in $tests; refusing to release an untested build." }
    $log = Join-Path $script:WorkRoot ("logs\smoke-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    $saved = @{ HEXLINE_EXE = $env:HEXLINE_EXE; HEXLINE_PACKAGE = $env:HEXLINE_PACKAGE; HEXLINE_INSTALLER = $env:HEXLINE_INSTALLER }
    $env:HEXLINE_EXE = Join-Path $PackageDir 'hexline.exe'; $env:HEXLINE_PACKAGE = $PackageDir; $env:HEXLINE_INSTALLER = $InstallerPath
    Push-Location $tests
    try {
        $ErrorActionPreference = 'Continue'
        & npx.cmd tsx --test (Get-ChildItem -Filter '*.test.ts' | ForEach-Object Name) *> $log
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
        foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k]) }
    }
    if ($code -ne 0) {
        # [char]0x2716 is node:test's failure mark; written as a char so the file's encoding can't garble it.
        $failed = (Select-String -Path $log -Pattern "^\s*$([char]0x2716) " | ForEach-Object { $_.Line.Trim() } | Select-Object -Unique) -join '; '
        throw "Browser tests failed: $failed. Log: $log"
    }
}

function Add-ReleaseTag {
    param([Parameter(Mandatory)][string]$RepoRoot, [Parameter(Mandatory)][string]$Tag)
    $ErrorActionPreference = 'Continue'
    & git -C $RepoRoot rev-parse -q --verify "refs/tags/$Tag" *> $null
    if ($LASTEXITCODE -ne 0) { & git -C $RepoRoot tag $Tag; if ($LASTEXITCODE) { throw "git tag $Tag failed." } }
    $remote = & git -C $RepoRoot remote
    if ($remote -contains 'origin') { & git -C $RepoRoot push origin $Tag 2>&1 | Out-Null; if ($LASTEXITCODE) { throw "Pushing tag $Tag failed." } }
}

function Invoke-HexlineRelease {
    param(
        [Parameter(Mandatory)][string]$RepoRoot,
        [Parameter(Mandatory)][string[]]$Notes,
        [string]$KeysDir = (Join-Path $env:LOCALAPPDATA 'Hexline\browser-keys'),
        [string]$LockFile = 'C:\hb\release.lock',
        [switch]$DryRun,
        # Set by the nightly pipeline when it has just committed (not yet pushed) the version.json bump.
        [switch]$VersionBumpCommitted
    )
    if (-not (Enter-ReleaseLock -LockFile $LockFile)) { throw 'Another Hexline Browser build is running (release lock held).' }
    try {
        if (-not $DryRun) { Assert-ReleasableRepo -RepoRoot $RepoRoot -AllowVersionBump:$VersionBumpCommitted }
        Invoke-ReleaseSteps -RepoRoot $RepoRoot -Notes $Notes -KeysDir $KeysDir -DryRun:$DryRun
    } finally { Exit-ReleaseLock }
}

function Invoke-ReleaseSteps {
    param([string]$RepoRoot, [string[]]$Notes, [string]$KeysDir, [switch]$DryRun)
    $version = Read-HexlineVersion -Path (Join-Path $RepoRoot 'version.json')
    $releaseKey = Get-ReleaseKey -Version $version

    Clear-BuildTree -FirefoxVersion $version.firefox
    $src = Get-FirefoxSource -Version $version.firefox
    $null = Invoke-MultiToolBuild -RepoRoot $RepoRoot
    Invoke-Overlay -SourceDir $src -RepoRoot $RepoRoot
    $mozconfig = Join-Path $script:WorkRoot 'mozconfig'
    New-Mozconfig -RepoRoot $RepoRoot -KeysDir $KeysDir -OutFile $mozconfig -Release
    $null = Invoke-FirefoxBuild -SourceDir $src -Mozconfig ($mozconfig -replace '\\', '/')
    $package = Invoke-FirefoxPackage -SourceDir $src -Mozconfig ($mozconfig -replace '\\', '/')

    Invoke-SmokeTests -RepoRoot $RepoRoot -PackageDir $package.PackageDir -InstallerPath $package.InstallerPath

    $out = Join-Path $script:WorkRoot "out\$releaseKey"
    New-Item -ItemType Directory -Force $out | Out-Null
    $mar = Join-Path $out "hexline-$releaseKey.complete.mar"
    New-CompleteMar -SourceDir $src -PackageDir $package.PackageDir -OutFile $mar -ProductVersion $version.firefox -KeysDir $KeysDir
    $manifest = New-ReleaseManifest -Version $version -BuildId (Get-BuildId -PackageDir $package.PackageDir) -InstallerPath $package.InstallerPath -MarPath $mar -Notes $Notes
    Publish-HexlineRelease -Manifest $manifest -InstallerPath $package.InstallerPath -MarPath $mar -DryRun:$DryRun
    if (-not $DryRun) { Add-ReleaseTag -RepoRoot $RepoRoot -Tag "v$releaseKey" }
    $manifest
}

Export-ModuleMember -Function Invoke-HexlineRelease, Invoke-SmokeTests, Clear-BuildTree, Add-ReleaseTag, Enter-ReleaseLock, Exit-ReleaseLock, Assert-ReleasableRepo
