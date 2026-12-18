# agy-trace 本地安装脚本（Windows PowerShell）
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-trace"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "未检测到 Node.js，请先安装 Node.js >= 22"
  exit 1
}

$NodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($NodeMajor -lt 22) {
  Write-Error "需要 Node.js >= 22"
  exit 1
}

if (-not (Test-Path (Join-Path $ScriptDir "dist\server\index.mjs"))) {
  Push-Location $ScriptDir
  npm install --no-audit --no-fund
  npm run build
  Pop-Location
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $TargetDir) | Out-Null
if (Test-Path $TargetDir) {
  Remove-Item -Recurse -Force $TargetDir
}

# 复制运行所需最小文件集合
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
foreach ($item in @("plugin.json", "hooks.json", "mcp_config.json", "assets", "dist")) {
  $src = Join-Path $ScriptDir $item
  if (Test-Path $src) {
    Copy-Item -Recurse -Force $src (Join-Path $TargetDir $item)
  }
}

Write-Host "agy-trace 安装完成：$TargetDir"
Write-Host "在 Antigravity 右上角「⋯ -> Plugins -> agy-trace」即可打开。"
