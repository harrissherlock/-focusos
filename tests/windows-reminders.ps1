$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$prefix = 'FocusOS-Reminder-' + $identity.User.Value + '-'
if (@(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue).Count) {
    throw 'Run this test in a Windows session without existing FocusOS scheduled tasks.'
}

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('FocusOS-' + [Guid]::NewGuid())
$installed = Join-Path $root 'FocusOS/reminders'
$delivered = Join-Path $installed 'delivered.json'
$localAppData = $env:LOCALAPPDATA
$server = $null

function Start-FocusOS {
    $env:LOCALAPPDATA = $root
    try {
        Start-Process -FilePath (Get-Command node).Source -ArgumentList 'scripts.mjs', 'serve', '--port', $port `
            -WorkingDirectory $repo -PassThru -NoNewWindow
    } finally { $env:LOCALAPPDATA = $localAppData }
}

function Wait-FocusOS {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        if ($server.HasExited) { throw 'The FocusOS server exited before serving requests.' }
        try { return Invoke-RestMethod -Uri $api -TimeoutSec 2 -DisableKeepAlive }
        catch { Start-Sleep -Milliseconds 250 }
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'The FocusOS local reminder API did not respond.'
}

function Set-ReminderPlan($enabled, $reminders) {
    $body = @{enabled = $enabled; reminders = @($reminders)} | ConvertTo-Json -Depth 4 -Compress
    Invoke-RestMethod -Uri $api -Method Put -Headers @{Origin = $origin} -ContentType 'application/json' -Body $body -TimeoutSec 60 -DisableKeepAlive
}

try {
    foreach ($filename in @('register.ps1', 'notify.ps1')) {
        $tokens = $null
        $errors = $null
        $script = Join-Path $repo ('server/windows/' + $filename)
        [System.Management.Automation.Language.Parser]::ParseFile($script, [ref] $tokens, [ref] $errors) | Out-Null
        if ($errors.Count) { throw ($errors | Out-String) }
    }
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try { $port = $listener.LocalEndpoint.Port } finally { $listener.Stop() }
    $origin = 'http://127.0.0.1:' + $port
    $api = $origin + '/api/windows-reminders'
    $server = Start-FocusOS
    if (!(Wait-FocusOS).supported) { throw 'The Windows reminder API is unavailable.' }

    $start = [DateTimeOffset]::FromUnixTimeSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 75)
    $at = $start.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'")
    $reminder = @{id = 'task:example'; title = 'Test reminder'; at = $at}
    $plan = Set-ReminderPlan $true @($reminder)
    if (!$plan.enabled -or $plan.count -ne 1) { throw 'The reminder plan was not saved.' }
    $scheduled = @(Get-ScheduledTask -TaskName ($prefix + '*'))
    if ($scheduled.Count -ne 2) { throw 'Expected one due-time task and one sign-in task.' }
    if ($scheduled.Where({ $_.Settings.WakeToRun }).Count) { throw 'A reminder must leave a sleeping computer asleep.' }

    $taskName = $prefix + $start.ToUnixTimeSeconds()
    if (!(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) { throw 'The reminder was not scheduled at its due time.' }
    $task = Get-ScheduledTask -TaskName $taskName
    $nonvisualAction = New-ScheduledTaskAction -Execute $task.Actions[0].Execute -Argument ($task.Actions[0].Arguments + ' -NoDisplay')
    Set-ScheduledTask -TaskName $taskName -TaskPath $task.TaskPath -Action $nonvisualAction | Out-Null
    Stop-Process -InputObject $server
    if (!$server.WaitForExit(5000)) { throw 'The server remained active.' }
    $server = $null
    & (Join-Path $installed 'notify.ps1') -NoDisplay
    if (Test-Path -LiteralPath $delivered) { throw 'A future reminder was marked as delivered.' }

    $deadline = $start.AddSeconds(40)
    do {
        Start-Sleep -Seconds 1
        $task = Get-ScheduledTask -TaskName $taskName
        $info = Get-ScheduledTaskInfo -TaskName $taskName
        if ($info.LastRunTime -ge $start.LocalDateTime.AddSeconds(-1) -and
            $task.State -ne 'Running' -and $info.LastTaskResult -eq 0 -and
            (Test-Path -LiteralPath $delivered)) { break }
    } while ([DateTimeOffset]::UtcNow -lt $deadline)
    if ($info.LastRunTime -lt $start.LocalDateTime.AddSeconds(-1) -or
        $task.State -eq 'Running' -or $info.LastTaskResult -ne 0 -or
        !(Test-Path -LiteralPath $delivered)) {
        throw ('The scheduled notifier did not run successfully after the server stopped. Last result: ' + $info.LastTaskResult)
    }
    $seen = @(Get-Content -LiteralPath $delivered -Raw -Encoding UTF8 | ConvertFrom-Json)
    if ($seen.Count -ne 1 -or $seen[0].key -ne ('task:example/' + $at)) { throw 'The scheduled notifier did not process the saved reminder.' }
    $deliveredAt = (Get-Item -LiteralPath $delivered).LastWriteTimeUtc
    & (Join-Path $installed 'notify.ps1') -NoDisplay
    if ((Get-Item -LiteralPath $delivered).LastWriteTimeUtc -ne $deliveredAt) { throw 'A delivered reminder was processed again.' }
    Write-Host 'The scheduled notifier processed the due reminder with the FocusOS server stopped.'

    $server = Start-FocusOS
    if (!(Wait-FocusOS).enabled) { throw 'The enabled reminder setting was not retained on restart.' }
    $result = Set-ReminderPlan $false @()
    if ($result.enabled -or @(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue).Count) {
        throw 'Disabled reminders were not removed from Task Scheduler.'
    }
} finally {
    if ($server -and !$server.HasExited) { Stop-Process -InputObject $server }
    if (Test-Path -LiteralPath $root) {
        foreach ($task in @(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue)) {
            if ($task.Actions.Arguments -like ('*' + $installed + '*')) {
                Unregister-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath -Confirm:$false
            }
        }
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
