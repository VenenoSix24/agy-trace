#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  echo "请先安装 Node.js >= 22" >&2
  exit 1
fi
if [[ ! -s "$root/dist/server/index.mjs" || ! -s "$root/dist/server/panel.mjs" || ! -s "$root/dist/hooks/trace-hook.mjs" || ! -s "$root/dist/ui/index.html" ]]; then
  (cd "$root" && npm install --no-audit --no-fund)
fi
exec node "$root/bin/agy-trace.mjs" install --symlink "$@"
