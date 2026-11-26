$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $node -or -not $npm) {
  Write-Host '请先安装 Node.js 22 或更新版本。'
  exit 1
}
$store = Join-Path $env:LOCALAPPDATA 'FocusOS'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path (Join-Path $store 'updates') $stamp
$temporary = Join-Path $env:TEMP ('FocusOS-update-' + [guid]::NewGuid().ToString('N'))
$managed = @('src','api','server','windows','tests','scripts.mjs','package.json','package-lock.json','README.md','vercel.json','Start-FocusOS.cmd','Update-FocusOS.cmd')
$backed = $false
try {
  New-Item -ItemType Directory -Force -Path $backup,$temporary | Out-Null
  $snapshot = Join-Path $backup 'application'
  New-Item -ItemType Directory -Force -Path $snapshot | Out-Null
  foreach ($item in $managed) {
    $original = Join-Path $root $item
    if (Test-Path $original) {
      Copy-Item $original (Join-Path $snapshot $item) -Recurse -Force
    }
  }
  $database = if ($env:FOCUSOS_SQLITE_PATH) { $env:FOCUSOS_SQLITE_PATH } else { Join-Path $store 'data/focusos.sqlite' }
  if (Test-Path -LiteralPath $database) {
    & $node.Source (Join-Path $root 'scripts.mjs') backup (Join-Path $backup 'focusos.sqlite')
    if ($LASTEXITCODE -ne 0) { throw '无法创建 SQLite 数据库备份。' }
  }
  foreach ($folder in @('workspace', 'ai')) {
    $source = Join-Path $store $folder
    if (Test-Path $source) {
      Copy-Item $source (Join-Path $backup $folder) -Recurse -Force
    }
  }
  $backed = $true
  $zip = Join-Path $temporary 'focusos.zip'
  $uri = 'https://github.com/harrissherlock/-focusos/archive/refs/heads/snapshot/focusos-2026-11-local-first.zip'
  $headers = @{ 'User-Agent' = 'FocusOS-Windows-Updater' }
  $gh = Get-Command gh.exe -ErrorAction SilentlyContinue
  if ($gh) {
    $auth = (& $gh.Source auth token 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -eq 0 -and $auth) {
      $uri = 'https://api.github.com/repos/harrissherlock/-focusos/zipball/snapshot/focusos-2026-11-local-first'
      $headers.Authorization = 'Bearer ' + $auth
    }
  }
  Write-Host '正在下载 FocusOS 最新代码。'
  Invoke-WebRequest -Uri $uri -Headers $headers -OutFile $zip -UseBasicParsing -TimeoutSec 60
  Expand-Archive -Path $zip -DestinationPath (Join-Path $temporary 'source') -Force
  $candidate = Get-ChildItem (Join-Path $temporary 'source') -Directory | Select-Object -First 1
  if (-not $candidate -or -not (Test-Path (Join-Path $candidate.FullName 'package.json'))) {
    throw '下载的更新文件无效。'
  }
  foreach ($item in $managed) {
    $source = Join-Path $candidate.FullName $item
    if (Test-Path $source) {
      $dest = Join-Path $root $item
      if (Test-Path $dest) {
        Remove-Item $dest -Recurse -Force
      }
      Copy-Item $source $dest -Recurse -Force
    }
  }
  Push-Location $root
  try {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw '依赖检查失败。' }
    & $npm.Source run check
    if ($LASTEXITCODE -ne 0) { throw '语法检查失败。' }
    & $npm.Source test
    if ($LASTEXITCODE -ne 0) { throw '自动测试失败。' }
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw '构建失败。' }
  } finally {
    Pop-Location
  }
  Write-Host "更新完成。原有应用副本保存在：$backup"
  Write-Host 'SQLite 数据库和浏览器缓存已保留，原数据库备份位于 updates 目录。'
  $pidFile = Join-Path $store 'focusos.pid'
  if (Test-Path $pidFile) {
    $servicePid = [int](Get-Content $pidFile -Raw)
    $service = Get-CimInstance Win32_Process -Filter "ProcessId=$servicePid" -ErrorAction SilentlyContinue
    if ($service -and $service.Name -like 'node*' -and $service.CommandLine.Contains('scripts.mjs')) {
      Stop-Process -Id $servicePid -Force
      Remove-Item $pidFile -Force
    }
  }
  & (Join-Path $root 'windows\start.ps1')
} catch {
  Write-Host ('更新未完成：' + $_.Exception.Message)
  if ($backed) {
    foreach ($item in $managed) {
      $saved = Join-Path $snapshot $item
      $target = Join-Path $root $item
      if (Test-Path $saved) {
        if (Test-Path $target) {
          Remove-Item $target -Recurse -Force
        }
        Copy-Item $saved $target -Recurse -Force
      }
    }
  }
  exit 1
} finally {
  if (Test-Path $temporary) {
    Remove-Item $temporary -Recurse -Force
  }
}
