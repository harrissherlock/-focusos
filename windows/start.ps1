$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host '请先安装 Node.js 22 或更新版本。'
  exit 1
}
$version = & $node.Source --version
if ([int]($version.TrimStart('v').Split('.')[0]) -lt 22) {
  Write-Host 'FocusOS 需要 Node.js 22 或更高版本。'
  exit 1
}
$address = 'http://localhost:3000/'
function Is-FocusOSPage {
  try {
    $res = Invoke-WebRequest -Uri $address -UseBasicParsing -TimeoutSec 2
    return $res.StatusCode -eq 200 -and $res.Content.Contains('FocusOS')
  } catch { return $false }
}
function Is-FocusOSReady {
  if (-not (Is-FocusOSPage)) { return $false }
  try {
    $storage = Invoke-RestMethod -Uri ($address + 'api/workspace-storage') -TimeoutSec 2
    return $storage.backend -eq 'sqlite'
  } catch { return $false }
}
if (-not (Is-FocusOSReady)) {
  if (Is-FocusOSPage) {
    Write-Host '端口 3000 正在运行其他 FocusOS 服务。请关闭原来的服务，再启动当前 SQLite 版本。'
    exit 1
  }
  $folder = Join-Path $env:LOCALAPPDATA 'FocusOS'
  $logs = Join-Path $folder 'logs'
  New-Item -ItemType Directory -Force -Path $logs | Out-Null
  $output = Join-Path $logs 'server.out.log'
  $errors = Join-Path $logs 'server.err.log'
  $proc = Start-Process -FilePath $node.Source -ArgumentList @('scripts.mjs','serve') -WorkingDirectory $root -WindowStyle Minimized -RedirectStandardOutput $output -RedirectStandardError $errors -PassThru
  [System.IO.File]::WriteAllText((Join-Path $folder 'focusos.pid'), [string]$proc.Id)
  $ok = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 300
    if (Is-FocusOSReady) { $ok = $true; break }
    if ($proc.HasExited) { break }
  }
  if (-not $ok) {
    Write-Host "无法启动 FocusOS。日志位置：$errors"
    exit 1
  }
}
Start-Process $address
Write-Host 'FocusOS 已在浏览器中打开。关闭网页后，已登记的 Windows 提醒仍可触发。'
