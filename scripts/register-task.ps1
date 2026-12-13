<#
.SYNOPSIS
  Registers the "Hexline Browser nightly" and "Hexline Browser beta check" scheduled tasks for the current user.

.DESCRIPTION
  Runs scripts\pipeline.ps1 every night at 03:00, waking the PC if it sleeps, and again at logon; a run missed while
  the PC was off starts as soon as it can. It runs at below-normal priority, so the PC stays usable during a build.
  The beta check (scriptseta-check.ps1) runs every Saturday at 12:00 (or as soon as the PC is on after that) and
  warns when Hexline's patches or overrides no longer fit the next Firefox. Run again to update the tasks; -Remove
  deletes them.
#>
[CmdletBinding()]
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Hexline Browser nightly'
$betaName = 'Hexline Browser beta check'

if ($Remove) {
    foreach ($n in $name, $betaName) {
        Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
        Write-Host "Removed '$n'."
    }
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

$beta = Join-Path $PSScriptRoot 'beta-check.ps1'
$betaAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$beta`"" -WorkingDirectory (Split-Path $PSScriptRoot)
$betaTrigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At '12:00'
$betaSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1) -Priority 7
Register-ScheduledTask -TaskName $betaName -Action $betaAction -Trigger $betaTrigger -Settings $betaSettings -Principal $principal `
    -Description 'Checks that Hexline Browser''s patches and overrides still fit the current Firefox beta.' -Force | Out-Null
Write-Host "Registered '$betaName': Saturdays at 12:00."
