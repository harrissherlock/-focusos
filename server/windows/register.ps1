param([Parameter(Mandatory = $true)][string] $PlanPath)
$ErrorActionPreference = 'Stop'
$plan = Get-Content -LiteralPath $PlanPath -Raw -Encoding UTF8 | ConvertFrom-Json
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$prefix = 'FocusOS-Reminder-' + $identity.User.Value + '-'
$existing = @(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue)
$desired = @{}
if ($plan.enabled) {
    $helper = Join-Path $PSScriptRoot 'notify.ps1'
    $powershell = Join-Path $PSHOME 'powershell.exe'
    $arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -STA -ExecutionPolicy Bypass -File "' + $helper + '"'
    $action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1)
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $desired[$prefix + 'logon'] = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $now = [DateTimeOffset]::UtcNow
    $dueAsOf = $now.AddMinutes(1)
    $seen = @{}
    $delivered = Join-Path $PSScriptRoot 'delivered.json'
    if (Test-Path -LiteralPath $delivered) {
        foreach ($row in (Get-Content -LiteralPath $delivered -Raw -Encoding UTF8 | ConvertFrom-Json)) {
            $seen[$row.key] = $true
        }
    }
    foreach ($reminder in $plan.reminders) {
        if ($seen.ContainsKey($reminder.id + '/' + $reminder.at)) { continue }
        $at = [DateTimeOffset]::Parse([string] $reminder.at, [Globalization.CultureInfo]::InvariantCulture)
        if ($at -lt $now.AddDays(-14)) { continue }
        $start = if ($at -le $dueAsOf) { [DateTimeOffset]::FromUnixTimeSeconds($dueAsOf.ToUnixTimeSeconds() - ($dueAsOf.ToUnixTimeSeconds() % 60) + 60) } else { $at }
        $name = $prefix + $start.ToUnixTimeSeconds()
        if ($desired.ContainsKey($name)) { continue }
        $trigger = New-ScheduledTaskTrigger -Once -At $start.LocalDateTime
        $trigger.StartBoundary = $start.ToString("yyyy-MM-dd'T'HH:mm:sszzz")
        $trigger.EndBoundary = $start.AddDays(14).ToString("yyyy-MM-dd'T'HH:mm:sszzz")
        $desired[$name] = $trigger
    }
    $names = @($existing | ForEach-Object { $_.TaskName })
    foreach ($name in $desired.Keys) {
        if ($name -in $names) { continue }
        Register-ScheduledTask -TaskName $name -Action $action -Trigger $desired[$name] -Settings $settings -Principal $principal | Out-Null
    }
}
foreach ($task in $existing) {
    if (!$desired.ContainsKey($task.TaskName)) {
        Unregister-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath -Confirm:$false
    }
}
