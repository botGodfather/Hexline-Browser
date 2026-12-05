# Hexline Browser's own update channel: signing keys, complete update MARs (made with Mozilla's
# make_full_update.sh) signed with our key, and checks of what a MAR contains and who signed it.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Build.psm1')

$script:Channel = 'hexline-release'
$script:OpenSsl = 'C:\Program Files\Git\usr\bin\openssl.exe'

function Get-MarTool {
    $scripts = (& py -3 -c "import sysconfig; print(sysconfig.get_path('scripts', 'nt_user'))").Trim()
    $mar = Join-Path $scripts 'mar.exe'
    if (-not (Test-Path $mar)) { throw "Mozilla's mar tool not found at $mar (py -3 -m pip install --user mar==3.2.1)." }
    $mar
}

function Invoke-OpenSsl([string[]]$OpenSslArgs) {
    $ErrorActionPreference = 'Continue'
    $out = & $script:OpenSsl @OpenSslArgs 2>&1
    if ($LASTEXITCODE -ne 0) { throw "openssl $($OpenSslArgs[0]) failed:`n$($out | Out-String)" }
}

# Full path of Path, relative to PowerShell's current location (not the process directory .NET uses).
function Resolve-FullPath([string]$Path) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path) }

function ConvertTo-Slash([string]$Path) { (Resolve-FullPath $Path) -replace '\\', '/' }

# One-time: RSA-4096 update signing keys (private PEMs in KeysDir, never in the repo) and their self-signed
# certificates as DER (CertsDir, committed; the updater is built with them).
function New-MarKeyPair {
    param([Parameter(Mandatory)][string]$KeysDir, [Parameter(Mandatory)][string]$CertsDir)
    foreach ($n in 'primary', 'secondary') {
        if (Test-Path (Join-Path $KeysDir "mar-$n.pem")) { throw "Update signing key mar-$n.pem already exists in $KeysDir; refusing to replace it." }
    }
    New-Item -ItemType Directory -Force $KeysDir, $CertsDir | Out-Null
    foreach ($n in 'primary', 'secondary') {
        Invoke-OpenSsl @('req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-sha384', '-days', '36500',
            '-keyout', (ConvertTo-Slash (Join-Path $KeysDir "mar-$n.pem")),
            '-out', (ConvertTo-Slash (Join-Path $CertsDir "release_$n.der")), '-outform', 'DER',
            '-subj', "/CN=Hexline Browser updates ($n)")
    }
}

# A complete update MAR of PackageDir (dist\hexline), signed with mar-primary.pem.
function New-CompleteMar {
    param(
        [Parameter(Mandatory)][string]$SourceDir,
        [Parameter(Mandatory)][string]$PackageDir,
        [Parameter(Mandatory)][string]$OutFile,
        [Parameter(Mandatory)][string]$ProductVersion,
        [Parameter(Mandatory)][string]$KeysDir
    )
    $key = Join-Path $KeysDir 'mar-primary.pem'
    if (-not (Test-Path $key)) { throw "Update signing key not found: $key" }
    New-Item -ItemType Directory -Force (Split-Path $OutFile) | Out-Null
    $msys = { param($p) $f = Resolve-FullPath $p; '/' + $f.Substring(0, 1).ToLowerInvariant() + ($f.Substring(2) -replace '\\', '/') }
    $script = & $msys (Join-Path $SourceDir 'tools\update-packaging\make_full_update.sh')
    # make_full_update.sh calls `$MAR ... -C <workdir> -c output.mar <files>` and expects Mozilla's mar tool, which
    # creates output.mar inside <workdir>. The Python mar tool writes it to the current directory instead, so this
    # wrapper changes into <workdir> first and signs with our key.
    $wrapper = Join-Path ([IO.Path]::GetTempPath()) ("hexline-mar-" + [guid]::NewGuid().ToString('N') + '.sh')
    [IO.File]::WriteAllText($wrapper, @"
dir=.
args=()
while [ `$# -gt 0 ]; do
  if [ "`$1" = "-C" ]; then dir="`$2"; shift 2; else args+=("`$1"); shift; fi
done
cd "`$dir" && exec '$(& $msys (Get-MarTool))' -k '$(& $msys $key)' "`${args[@]}"

"@.Replace("`r`n", "`n"))
    $cmd = @(
        "export MAR=`"bash '$(& $msys $wrapper)'`""
        "export MOZ_PRODUCT_VERSION='$ProductVersion'"
        "export MAR_CHANNEL_ID='$script:Channel'"
        "'$script' -q '$(& $msys $OutFile)' '$(& $msys $PackageDir)' hexline"
    ) -join "`n"
    $log = Join-Path 'C:\hb\logs' ("mar-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    Remove-Item $OutFile -ErrorAction SilentlyContinue
    try { $code = Invoke-MozShell -Command $cmd -LogFile $log } finally { Remove-Item $wrapper -ErrorAction SilentlyContinue }
    if ($code -ne 0 -or -not (Test-Path $OutFile)) { throw "make_full_update.sh failed (exit $code). Log: $log" }
}

function Get-MarInfo {
    param([Parameter(Mandatory)][string]$MarFile)
    $MarFile = Resolve-FullPath $MarFile
    $ErrorActionPreference = 'Continue'
    $lines = & (Get-MarTool) -T $MarFile 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "Reading $MarFile failed:`n$($lines -join "`n")" }
    # mar -T prints "- MAR channel name: <x>", "- Product version: <x>" and then "<size> <mode> <name>" rows.
    $field = { param($label) $m = $lines | Where-Object { $_ -match "^\s*-\s*$label\s*:\s*(\S+)" } | Select-Object -First 1; if ($m -match "$label\s*:\s*(\S+)") { $Matches[1] } else { '' } }
    $files = @($lines | Where-Object { $_ -match '^\d+\s+\d{4}\s+(\S.*)$' } | ForEach-Object { ($_ -split '\s+', 3)[2].Trim() })
    [pscustomobject]@{ Channel = (& $field 'MAR channel name'); ProductVersion = (& $field 'Product version'); Files = $files; Raw = $lines }
}

function Test-MarSignature {
    param([Parameter(Mandatory)][string]$MarFile, [Parameter(Mandatory)][string]$CertFile)
    $MarFile = Resolve-FullPath $MarFile
    $pub = Join-Path ([IO.Path]::GetTempPath()) ("hexline-mar-pub-" + [guid]::NewGuid().ToString('N') + '.pem')
    try {
        Invoke-OpenSsl @('x509', '-inform', 'DER', '-in', (ConvertTo-Slash $CertFile), '-pubkey', '-noout', '-out', (ConvertTo-Slash $pub))
        $ErrorActionPreference = 'Continue'
        & (Get-MarTool) -v $MarFile -k $pub *> $null
        $LASTEXITCODE -eq 0
    } finally { Remove-Item $pub -ErrorAction SilentlyContinue }
}

function Get-FileSha512 {
    param([Parameter(Mandatory)][string]$Path)
    (Get-FileHash -Algorithm SHA512 -Path $Path).Hash.ToLowerInvariant()
}

Export-ModuleMember -Function New-MarKeyPair, New-CompleteMar, Get-MarInfo, Test-MarSignature, Get-FileSha512
