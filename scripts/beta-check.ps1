<#
.SYNOPSIS
  The weekly Hexline Browser beta check: do Hexline's patches and overrides still fit the current Firefox beta?

.DESCRIPTION
  The beta becomes the next Firefox release about four weeks later. Anything that no longer fits shows a Windows
  notification and is listed in C:\hb\logs\beta-check-*.log, so it can be fixed before release day instead of failing
  the nightly build. Run by the "Hexline Browser beta check" scheduled task (see register-task.ps1). -Version checks a
  given beta (or release) instead of the newest beta.
#>
[CmdletBinding()]
param([string]$Version)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'modules\BetaCheck.psm1')
Import-Module (Join-Path $PSScriptRoot 'modules\Pipeline.psm1')

$logs = 'C:\hb\logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs ("beta-check-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
Start-Transcript -Path $log | Out-Null
try {
    $r = Invoke-HexlineBetaCheck -RepoRoot (Split-Path $PSScriptRoot) -Version $Version
    Write-Host "Firefox $($r.Version): $($r.FailedPatches.Count) patch(es) don't apply, $($r.MissingOverrides.Count) override(s) replace nothing."
    foreach ($p in $r.FailedPatches) { Write-Host "`nPatch $($p.Name) does not apply:`n$($p.Output)" }
    foreach ($o in $r.MissingOverrides) { Write-Host "Override $o replaces nothing (moved or removed)." }
    $problems = @($r.FailedPatches | ForEach-Object Name) + @($r.MissingOverrides | ForEach-Object { Split-Path -Leaf $_ })
    if ($problems.Count -gt 0) {
        $shown = ($problems | Select-Object -First 4) -join ', '
        if ($problems.Count -gt 4) { $shown += " and $($problems.Count - 4) more" }
        Send-HexlineFailureToast -Title "Firefox $($r.Version) beta: Hexline needs fixes" -Message $shown -LogPath $log
    }
} catch {
    Write-Host "Beta check failed: $_"
    Send-HexlineFailureToast -Title 'Hexline beta check failed' -Message "$_" -LogPath $log
    throw
} finally {
    Stop-Transcript | Out-Null
}
