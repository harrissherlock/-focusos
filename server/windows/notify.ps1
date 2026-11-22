param([switch] $NoDisplay)
$ErrorActionPreference = 'Stop'
$mutexName = 'Local\FocusOSReminder-' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex = [System.Threading.Mutex]::new($false, $mutexName)
$locked = $false
$icon = $null
try {
    try { $locked = $mutex.WaitOne(15000) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { return }
    $config = Join-Path $PSScriptRoot 'reminders.json'
    if (!(Test-Path -LiteralPath $config)) { return }
    $plan = Get-Content -LiteralPath $config -Raw -Encoding UTF8 | ConvertFrom-Json
    if (!$plan.enabled) { return }
    $seenFile = Join-Path $PSScriptRoot 'delivered.json'
    $seen = @{}
    $now = [DateTimeOffset]::UtcNow
    if (Test-Path -LiteralPath $seenFile) {
        foreach ($row in (Get-Content -LiteralPath $seenFile -Raw -Encoding UTF8 | ConvertFrom-Json)) {
            if ([DateTimeOffset]::Parse([string] $row.at) -ge $now.AddDays(-14)) { $seen[$row.key] = $row }
        }
    }
    $due = @()
    foreach ($row in $plan.reminders) {
        $at = [DateTimeOffset]::Parse([string] $row.at, [Globalization.CultureInfo]::InvariantCulture)
        $key = $row.id + '/' + $row.at
        if ($at -gt $now -or $at -lt $now.AddDays(-14) -or $seen.ContainsKey($key)) { continue }
        $due += $row
        $seen[$key] = @{key = $key; at = $row.at}
    }
    if (!$due.Count) { return }
    if (!$NoDisplay) {
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $icon = New-Object System.Windows.Forms.NotifyIcon
      $icon.Icon = [System.Drawing.SystemIcons]::Information
      $icon.Visible = $true
      $body = ($due | Select-Object -First 3 | ForEach-Object { $_.title }) -join "`n"
      if ($body.Length -gt 220) { $body = $body.Substring(0, 220) + '...' }
      if ($due.Count -gt 3) { $body += "`n+" + ($due.Count - 3) }
      $icon.ShowBalloonTip(8000, 'FocusOS', $body, [System.Windows.Forms.ToolTipIcon]::Info)
      }
    $temporary = $seenFile + '.tmp'
    ConvertTo-Json -InputObject @($seen.Values) -Compress | Set-Content -LiteralPath $temporary -Encoding UTF8
    Move-Item -LiteralPath $temporary -Destination $seenFile -Force
    if (!$NoDisplay) { Start-Sleep -Seconds 8 }
} finally {
    if ($null -ne $icon) { $icon.Dispose() }
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
