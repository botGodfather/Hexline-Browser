# The nightly job: when Mozilla ships a new Firefox release (or version.json has a new Hexline rev), build, test and
# publish a Hexline Browser release; on any failure publish nothing, keep the previous release and show a Windows
# notification with the reason and the log.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
foreach ($m in 'Source', 'Publish', 'Release') { Import-Module (Join-Path $PSScriptRoot "$m.psm1") }

function Get-PipelineAction {
    param([Parameter(Mandatory)][string]$LatestFirefox, [Parameter(Mandatory)]$RepoVersion, $Published)
    if (-not $Published) { return 'build-new-firefox' }
    $pubFirefox = [string]$Published.firefoxVersion
    $pubRev = if ([string]$Published.version -match '-rev(\d+)$') { [int]$Matches[1] } else { 0 }
    if ([version](Format-Version $LatestFirefox) -gt [version](Format-Version $pubFirefox)) { return 'build-new-firefox' }
    if ($RepoVersion.firefox -eq $pubFirefox -and [int]$RepoVersion.rev -gt $pubRev) { return 'build-rev' }
    'skip'
}

# [version] needs at least major.minor; Firefox versions are 161.0 or 161.0.1.
function Format-Version([string]$v) { if ($v -match '^\d+$') { "$v.0" } else { $v } }

function Get-PublishedRelease {
    param([string]$Bucket = 'hexline-releases', [string]$Prefix = 'browser/')
    # Missing latest.json means nothing is published yet; any other read failure stops the run (Get-R2Json throws).
    $json = Get-R2Json -Key "$($Prefix)latest.json" -Bucket $Bucket
    if ($json) { $json | ConvertFrom-Json } else { $null }
}

function Push-RepoChanges {
    param([Parameter(Mandatory)][string]$RepoRoot)
    $ErrorActionPreference = 'Continue'
    if ((& git -C $RepoRoot remote) -contains 'origin') {
        & git -C $RepoRoot push origin HEAD 2>&1 | Out-Null
        if ($LASTEXITCODE) { throw 'git push failed.' }
    }
}

function Send-HexlineFailureToast {
    param([Parameter(Mandatory)][string]$Message, [Parameter(Mandatory)][string]$LogPath, [string]$Title = 'Hexline Browser build failed')
    try {
        $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
        $texts = $xml.GetElementsByTagName('text')
        $null = $texts.Item(0).AppendChild($xml.CreateTextNode($Title))
        $null = $texts.Item(1).AppendChild($xml.CreateTextNode("$Message`nLog: $LogPath"))
        $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
    } catch {
        Write-Warning "Could not show the failure notification: $_"
    }
}

function Invoke-HexlinePipeline {
    param(
        [Parameter(Mandatory)][string]$RepoRoot,
        [string]$LockFile = 'C:\hb\release.lock',
        [string]$LogDir = 'C:\hb\logs',
        [switch]$DryRun
    )
    # One run at a time: the night run, the logon catch-up and a manual release.ps1 share one OS-held lock.
    if (-not (Enter-ReleaseLock -LockFile $LockFile)) { Write-Host "Another Hexline Browser build is running; exiting."; return 'locked' }
    # Unattended at 03:00: git must fail rather than wait for a sign-in prompt.
    $env:GIT_TERMINAL_PROMPT = '0'; $env:GCM_INTERACTIVE = 'never'
    New-Item -ItemType Directory -Force $LogDir | Out-Null
    $log = Join-Path $LogDir ("pipeline-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
    $versionFile = Join-Path $RepoRoot 'version.json'
    $bumpCommitted = $false
    $bumpWritten = $false
    try {
        Start-Transcript -Path $log -Append | Out-Null
        Assert-ReleasableRepo -RepoRoot $RepoRoot
        $repoVersion = Read-HexlineVersion -Path $versionFile
        $latest = Get-LatestFirefoxVersion
        $published = Get-PublishedRelease
        $action = Get-PipelineAction -LatestFirefox $latest -RepoVersion $repoVersion -Published $published
        Write-Host "Latest Firefox $latest; repo $($repoVersion.firefox) rev $($repoVersion.rev); action: $action"
        if ($action -eq 'skip') { return 'skip' }

        if ($action -eq 'build-new-firefox' -and $repoVersion.firefox -ne $latest) {
            [IO.File]::WriteAllText($versionFile, "{`n  `"firefox`": `"$latest`",`n  `"rev`": 1`n}`n")
            $bumpWritten = $true
            if (-not $DryRun) {
                # Committed before the build, so the release tag points at the commit the release is built from.
                & git -C $RepoRoot commit -q --only -m "chore: Firefox $latest" -- version.json
                if ($LASTEXITCODE) { throw 'Committing version.json failed.' }
                $bumpCommitted = $true
            }
            $notes = @("Based on Firefox $latest (security and stability fixes from Mozilla).")
        } else {
            $prev = & git -C $RepoRoot describe --tags --abbrev=0 --match 'v*' 2>$null
            $range = if ($LASTEXITCODE -eq 0 -and $prev) { "$prev..HEAD" } else { 'HEAD' }
            $notes = @(& git -C $RepoRoot log $range --no-merges --format=%s | Select-Object -First 12)
            if (-not $notes) { $notes = @("Hexline Browser $($repoVersion.firefox) rev $($repoVersion.rev).") }
        }

        $null = Invoke-HexlineRelease -RepoRoot $RepoRoot -Notes $notes -LockFile $LockFile -DryRun:$DryRun -VersionBumpCommitted:$bumpCommitted
        if ($bumpCommitted) { Push-RepoChanges -RepoRoot $RepoRoot }
        $action
    } catch {
        if ($bumpCommitted) { & git -C $RepoRoot reset -q --keep HEAD~1 2>$null }
        Send-HexlineFailureToast -Message ($_.Exception.Message -split "`n")[0] -LogPath $log
        throw
    } finally {
        if ($bumpWritten -and -not $bumpCommitted) { & git -C $RepoRoot checkout -q -- version.json 2>$null }
        try { Stop-Transcript | Out-Null } catch { }
        Exit-ReleaseLock
    }
}

Export-ModuleMember -Function Get-PipelineAction, Get-PublishedRelease, Push-RepoChanges, Send-HexlineFailureToast, Invoke-HexlinePipeline
