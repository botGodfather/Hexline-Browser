<#
.SYNOPSIS
  Registers the "Hexline Browser nightly" scheduled task for the current user.

.DESCRIPTION
  Runs scripts\pipeline.ps1 every night at 03:00, waking the PC if it sleeps, and again at logon; a run missed while
  the PC was off starts as soon as it can. It runs at below-normal priority, so the PC stays usable during a build.
  Run again to update the task; -Remove deletes it.
#>
[CmdletBinding()]
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Hexline Browser nightly'

if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Removed '$name'."
    return
}

$pipeline = Join-Path $PSScriptRoot 'pipeline.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$pipeline`"" -WorkingDirectory (Split-Path $PSScriptRoot)
$triggers = @(
    (New-ScheduledTaskTrigger -Daily -At '03:00'),
    (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME")
)
$settings = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6) -Priority 7
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -Principal $principal `
    -Description 'Builds, tests and publishes Hexline Browser when Mozilla releases a new Firefox.' -Force | Out-Null
Write-Host "Registered '$name': nightly at 03:00 (wakes the PC) and at logon."
