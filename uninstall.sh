#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="${HOME}/.gemini/config/plugins/agy-trace"
if [ -L "${TARGET_DIR}" ] || [ -d "${TARGET_DIR}" ]; then
  rm -rf "${TARGET_DIR}"
  echo "已卸载 agy-trace：${TARGET_DIR}"
else
  echo "未发现已安装的 agy-trace。"
fi
