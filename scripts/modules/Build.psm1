# Builds Hexline Browser from an overlaid Firefox source tree with Mozilla's own tools (MozillaBuild + mach).
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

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
    $template = Get-Content -Raw (Join-Path $RepoRoot 'mozconfig.template')
    $releaseOptions = if ($Release) {
        # Mozilla's own release builds are optimised with PGO (instrumented build, profiling run, final build) and
        # cross-language LTO. MOZ_PGO=1 makes `mach build` do all three steps locally.
        @('ac_add_options --enable-release', 'ac_add_options MOZ_PGO=1', 'ac_add_options --enable-lto=cross') -join "`n"
    } else { '' }
    $text = $template.Replace('@RELEASE_OPTIONS@', $releaseOptions) -replace "`r`n", "`n"
    # mozconfig is sourced by sh: LF line endings only.
    [IO.File]::WriteAllText($OutFile, $text.TrimEnd() + "`n")
}

function ConvertTo-MsysPath([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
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

function Invoke-FirefoxBuild {
    param([Parameter(Mandatory)][string]$SourceDir, [Parameter(Mandatory)][string]$Mozconfig)
    $log = Join-Path $script:LogDir ("build-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    $code = Invoke-MozShell -Command "cd '$(ConvertTo-MsysPath $SourceDir)' && ./mach build" -LogFile $log -Environment @{ MOZCONFIG = $Mozconfig }
    if ($code -ne 0) { throw "mach build failed (exit $code). Log: $log" }
    $script:ObjDir
}

function Get-BuiltBrowserExe {
    param([string]$ObjDir = $script:ObjDir)
    Join-Path $ObjDir 'dist\bin\hexline.exe'
}

Export-ModuleMember -Function New-Mozconfig, Invoke-MozShell, Invoke-FirefoxBuild, Get-BuiltBrowserExe
