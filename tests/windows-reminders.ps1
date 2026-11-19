$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot '../server/windows'
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('FocusOS-' + [Guid]::NewGuid())
New-Item -Path $root -ItemType Directory | Out-Null
Copy-Item (Join-Path $source '*.ps1') $root
$register = Join-Path $root 'register.ps1'
$notify = Join-Path $root 'notify.ps1'
$plan = Join-Path $root 'reminders.json'
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$prefix = 'FocusOS-Reminder-' + $identity.User.Value + '-'

try {
    foreach ($script in @($register, $notify)) {
        $tokens = $null
        $errors = $null
        [System.Management.Automation.Language.Parser]::ParseFile($script, [ref] $tokens, [ref] $errors) | Out-Null
        if ($errors.Count) { throw ($errors | Out-String) }
    }
    $time = [DateTimeOffset]::UtcNow.AddHours(1)
    @{enabled = $true; reminders = @(@{id = 'task:example'; title = 'Test reminder'; at = $time.ToString('o')})} |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $plan -Encoding UTF8
    & $register -PlanPath $plan
    $scheduled = @(Get-ScheduledTask -TaskName ($prefix + '*'))
    if ($scheduled.Count -ne 2) { throw 'Expected one due-time task and one sign-in task.' }
    if ($scheduled.Where({ $_.Settings.WakeToRun }).Count) { throw 'A reminder must leave a sleeping computer asleep.' }
    & $notify
    if (Test-Path -LiteralPath (Join-Path $root 'delivered.json')) { throw 'A future reminder must not be marked as delivered.' }
} finally {
    @{enabled = $false; reminders = @()} | ConvertTo-Json | Set-Content -LiteralPath $plan -Encoding UTF8
    try { & $register -PlanPath $plan }
    finally { Remove-Item -LiteralPath $root -Recurse -Force }
}
if (@(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue).Count) { throw 'Disabled reminders must be removed from Task Scheduler.' }
