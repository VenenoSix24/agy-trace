#!/usr/bin/env bash
set -euo pipefail

# agy-trace 本地安装脚本（macOS / Linux）

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/agy-trace"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node.js >= 22" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "需要 Node.js >= 22，当前版本为 $(node -v)" >&2
  exit 1
fi

if [ ! -f "${SCRIPT_DIR}/dist/server/index.mjs" ] || [ ! -f "${SCRIPT_DIR}/dist/ui/index.html" ]; then
  echo "正在安装依赖并构建 agy-trace..."
  (cd "${SCRIPT_DIR}" && npm install --no-audit --no-fund && npm run build)
fi

mkdir -p "$(dirname "${TARGET_DIR}")"
ln -sfn "${SCRIPT_DIR}" "${TARGET_DIR}"

echo "agy-trace 安装完成：${TARGET_DIR}"
echo "在 Antigravity 右上角「⋯ -> Plugins -> agy-trace」即可打开（若未显示请重启客户端）。"
