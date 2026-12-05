<#
.SYNOPSIS
  The nightly Hexline Browser job: if Mozilla has a new Firefox release (or version.json a new rev), build, test and
  publish it. Run by the "Hexline Browser nightly" scheduled task (see register-task.ps1).

.DESCRIPTION
  Logs to C:\hb\logs\pipeline-*.log. On failure nothing is published, version.json is left as it was, and a Windows
  notification shows the reason and the log. -DryRun builds and tests but uploads nothing.
#>
[CmdletBinding()]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'modules\Pipeline.psm1')
$result = Invoke-HexlinePipeline -RepoRoot (Split-Path $PSScriptRoot) -DryRun:$DryRun
Write-Host "Pipeline finished: $result"
