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
$updater = Get-Content (Join-Path $root 'windows/update.ps1') -Raw
if ($updater -notmatch 'snapshot/focusos-2026-11-local-first') {
  throw 'The Windows updater must use the SQLite branch.'
}
if ($updater -notmatch 'scripts.mjs.+backup') {
  throw 'The updater must create a database backup before replacing program files.'
}
Write-Host 'Windows launcher and updater syntax verified.'
