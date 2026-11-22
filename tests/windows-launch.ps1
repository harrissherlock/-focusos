$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
foreach ($name in @('start.ps1', 'update.ps1')) {
  $path = Join-Path (Join-Path $root 'windows') $name
  $tokens = $null
  $errors = $null
  [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors) | Out-Null
  if ($errors.Count) { throw ('PowerShell script invalid: ' + $name + ' ' + ($errors | Out-String)) }
}
foreach ($launcher in @('Start-FocusOS.cmd', 'Update-FocusOS.cmd')) {
  $content = Get-Content (Join-Path $root $launcher) -Raw
  if ($content -notmatch 'powershell.exe -NoProfile') { throw ('Windows launch entry missing: ' + $launcher) }
}
Write-Host 'Windows launcher and updater syntax verified.'
