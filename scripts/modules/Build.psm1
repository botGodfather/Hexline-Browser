# Builds Hexline Browser from an overlaid Firefox source tree with Mozilla's own tools (MozillaBuild + mach).
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Overlay.psm1')

$script:MozillaBuild = 'C:\mozilla-build'
$script:ObjDir = 'C:\hb\obj'
$script:LogDir = 'C:\hb\logs'

function New-Mozconfig {
    param(
        [Parameter(Mandatory)][string]$RepoRoot,
        [Parameter(Mandatory)][string]$KeysDir,
        [Parameter(Mandatory)][string]$OutFile,
        [switch]$Release
    )
    foreach ($key in @('safebrowsing.key')) {
        if (-not (Test-Path (Join-Path $KeysDir $key))) { throw "Missing key file $key in $KeysDir." }
    }
    $template = (Get-Content -Raw (Join-Path $RepoRoot 'mozconfig.template')).Replace('@KEYS_DIR@', ($KeysDir -replace '\\', '/'))
    $releaseOptions = if ($Release) {
        # Release builds are optimised with PGO (instrumented build, profiling run, final build) and ThinLTO for C++.
        # Not cross-language LTO: that needs Rust and clang on the same LLVM version, which mach bootstrap doesn't pin. MOZ_PGO=1 makes `mach build` do all three steps locally. Firefox's own test programs
        # are left out: they aren't shipped, and their build rules break in the PGO instrumented build.
        @('ac_add_options --enable-release', 'ac_add_options MOZ_PGO=1', 'ac_add_options --enable-lto=thin', 'ac_add_options --disable-tests') -join "`n"
    } else { '' }
    # sccache (installed by mach bootstrap) keeps compiled objects outside the obj dir, so a rebuild of the same source
    # (say, after a failed test) reuses them. PGO's final step compiles against a fresh profile, so that part still
    # compiles; the instrumented build, Rust and everything PGO leaves alone are reused.
    $sccache = Join-Path $env:USERPROFILE '.mozbuild\sccache\sccache.exe'
    if (Test-Path $sccache) {
        $releaseOptions = (@("ac_add_options --with-ccache=$($sccache -replace '\\', '/')", 'export SCCACHE_CACHE_SIZE=60G') + @($releaseOptions) |
            Where-Object { $_ }) -join "`n"
    }
    $text = $template.Replace('@RELEASE_OPTIONS@', $releaseOptions) -replace "`r`n", "`n"
    # mozconfig is sourced by sh: LF line endings only.
    [IO.File]::WriteAllText($OutFile, $text.TrimEnd() + "`n")
}

# Full path of Path, relative to PowerShell's current location (not the process directory .NET uses).
function Resolve-FullPath([string]$Path) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path) }

function ConvertTo-MsysPath([string]$Path) {
    $full = Resolve-FullPath $Path
    '/' + $full.Substring(0, 1).ToLowerInvariant() + ($full.Substring(2) -replace '\\', '/')
}

# Runs a bash command line in the MozillaBuild environment (what start-shell.bat sets up), logging to LogFile.
function Invoke-MozShell {
    param([Parameter(Mandatory)][string]$Command, [Parameter(Mandatory)][string]$LogFile, [hashtable]$Environment = @{})
    $bash = Join-Path $script:MozillaBuild 'msys2\usr\bin\bash.exe'
    if (-not (Test-Path $bash)) { throw "MozillaBuild not found at $($script:MozillaBuild)." }
    $saved = @{}
    $vars = @{ MOZILLABUILD = "$($script:MozillaBuild)\"; USE_MINTTY = '0'; CHERE_INVOKING = '1'; MSYS2_PATH_TYPE = 'inherit'; CYGWIN = ''; INCLUDE = ''; LIB = '' } + $Environment
    foreach ($k in $vars.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $vars[$k]) }
    try {
        New-Item -ItemType Directory -Force (Split-Path $LogFile) | Out-Null
        # The command goes in a script file (Windows PowerShell mangles embedded quotes in native arguments), and
        # output is redirected inside bash (a PowerShell redirect writes UTF-16 and loses the exit status).
        $scriptFile = Join-Path ([IO.Path]::GetTempPath()) ("hexline-moz-" + [guid]::NewGuid().ToString('N') + '.sh')
        [IO.File]::WriteAllText($scriptFile, "exec > '$(ConvertTo-MsysPath $LogFile)' 2>&1`n$Command`n")
        try {
            $ErrorActionPreference = 'Continue'
            & $bash -l (ConvertTo-MsysPath $scriptFile) 2>&1 | Out-Null
            $LASTEXITCODE
        } finally { Remove-Item $scriptFile -ErrorAction SilentlyContinue }
    } finally {
        foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k]) }
    }
}

# A browser still running from the objdir locks its DLLs and makes the link step fail ("Access is denied").
# Only processes started from inside ObjDir are stopped; an installed Hexline Browser is never touched.
function Stop-ObjDirProcesses {
    param([string]$ObjDir = $script:ObjDir)
    $root = [IO.Path]::GetFullPath($ObjDir).TrimEnd('\') + '\'
    Get-Process -ErrorAction SilentlyContinue |
        Where-Object { try { $_.Path -and $_.Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } catch { $false } } |
        Stop-Process -Force -ErrorAction SilentlyContinue
}

function Invoke-FirefoxBuild {
    param([Parameter(Mandatory)][string]$SourceDir, [Parameter(Mandatory)][string]$Mozconfig)
    Stop-ObjDirProcesses
    $log = Join-Path $script:LogDir ("build-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    $code = Invoke-MozShell -Command "cd '$(ConvertTo-MsysPath $SourceDir)' && ./mach build" -LogFile $log -Environment @{ MOZCONFIG = $Mozconfig }
    if ($code -ne 0) { throw "mach build failed (exit $code). Log: $log" }
    $script:ObjDir
}

# Checks out one locale from Mozilla's translation monorepo at the revision this Firefox release pins
# (browser/locales/l10n-changesets.json), sparse and blob-filtered so only that locale's files are downloaded.
function Get-FirefoxL10n {
    param(
        [Parameter(Mandatory)][string]$SourceDir,
        [string]$Locale = 'nb-NO',
        [string]$L10nBase = 'C:\hb\l10n',
        [string]$RepoUrl = 'https://github.com/mozilla-l10n/firefox-l10n'
    )
    $changesets = Get-Content -Raw (Join-Path $SourceDir 'browser\locales\l10n-changesets.json') | ConvertFrom-Json
    $entry = $changesets.PSObject.Properties[$Locale]
    if (-not $entry -or -not $entry.Value.revision) { throw "Firefox pins no l10n revision for $Locale." }
    $rev = $entry.Value.revision

    $git = { param([string[]]$a) $ErrorActionPreference = 'Continue'; $out = & git -C $L10nBase -c core.autocrlf=false @a 2>&1; if ($LASTEXITCODE) { throw "git $($a -join ' ') failed:`n$($out | Out-String)" } }
    if (-not (Test-Path (Join-Path $L10nBase '.git'))) {
        New-Item -ItemType Directory -Force $L10nBase | Out-Null
        & $git @('init', '-q')
        & $git @('config', 'core.autocrlf', 'false')
        & $git @('remote', 'add', 'origin', $RepoUrl)
        & $git @('sparse-checkout', 'set', '--no-cone', "/$Locale/")
    }
    & $git @('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', $rev)
    & $git @('checkout', '-q', '--force', $rev)
    # Same Hexline names for Firefox's feature terms as in en-US (Invoke-Overlay put the list next to the branding).
    Set-BrandTerms -File (Join-Path $L10nBase "$Locale\toolkit\toolkit\branding\brandings.ftl") -TermsFile (Join-Path $SourceDir 'browser\branding\hexline\brand-terms.json')
    $L10nBase
}

# Packages the build with en-US + Norwegian (one multi-locale package) and builds the Windows installer from it.
function Invoke-FirefoxPackage {
    param([Parameter(Mandatory)][string]$SourceDir, [string]$Mozconfig = 'C:/hb/mozconfig', [string[]]$Locales = @('nb-NO'))
    $null = Get-FirefoxL10n -SourceDir $SourceDir -Locale $Locales[0]
    $log = Join-Path $script:LogDir ("package-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    $multi = $Locales -join ' '
    $src = ConvertTo-MsysPath $SourceDir
    # On Windows `mach package` (run by package-multi-locale) also builds the NSIS installer into dist\.
    $cmd = "cd '$src' && ./mach package-multi-locale --locales en-US $multi"
    $started = Get-Date
    $code = Invoke-MozShell -Command $cmd -LogFile $log -Environment @{ MOZCONFIG = $Mozconfig }
    if ($code -ne 0) { throw "Packaging failed (exit $code). Log: $log" }
    $installer = Get-ChildItem (Join-Path $script:ObjDir 'dist') -Filter '*.installer.exe' |
        Where-Object { $_.LastWriteTime -ge $started } | Sort-Object LastWriteTime | Select-Object -Last 1
    if (-not $installer) { throw "Packaging finished but no installer was found. Log: $log" }
    @{ PackageDir = (Join-Path $script:ObjDir 'dist\hexline'); InstallerPath = $installer.FullName; Log = $log }
}

# Builds the Hexline MultiTool (multitool/) into multitool/dist with its pinned dependencies; Invoke-Overlay then
# puts it into the Firefox source as a built-in add-on.
function Invoke-MultiToolBuild {
    param([Parameter(Mandatory)][string]$RepoRoot)
    $dir = Join-Path $RepoRoot 'multitool'
    Push-Location $dir
    try {
        $ErrorActionPreference = 'Continue'
        $out = & npm.cmd ci --no-audit --no-fund 2>&1
        if ($LASTEXITCODE) { throw "npm ci failed in ${dir}:`n$($out -join "`n")" }
        $out = & node build.mjs 2>&1
        if ($LASTEXITCODE) { throw "Building the MultiTool failed in ${dir}:`n$($out -join "`n")" }
    } finally { Pop-Location }
    Join-Path $dir 'dist'
}

function Get-BuiltBrowserExe {
    param([string]$ObjDir = $script:ObjDir)
    Join-Path $ObjDir 'dist\bin\hexline.exe'
}

Export-ModuleMember -Function New-Mozconfig, Invoke-MozShell, Invoke-FirefoxBuild, Get-FirefoxL10n, Invoke-FirefoxPackage, Invoke-MultiToolBuild, Stop-ObjDirProcesses, Get-BuiltBrowserExe
