$ErrorActionPreference = "Stop"
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or
    [int](node -p "process.versions.node.split('.')[0]") -lt 22) {
  throw "请先安装 Node.js >= 22"
}

foreach ($file in @("dist/server/index.mjs", "dist/server/panel.mjs", "dist/hooks/trace-hook.mjs", "dist/ui/index.html")) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $file) -PathType Leaf)) {
    Push-Location $PSScriptRoot
    try {
      npm.cmd install --no-audit --no-fund
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
      Pop-Location
    }
    break
  }
}

node (Join-Path $PSScriptRoot "bin/agy-trace.mjs") install @args
exit $LASTEXITCODE
