#!/usr/bin/env bash
# 阶段6：bad path —— 残壳 HTML 必须被拒收
# 依赖 01_publish.sh 写的 /tmp/e2e_state.env（TOKEN + APP_ID）
set -euo pipefail

if [[ ! -f /tmp/e2e_state.env ]]; then
 echo "[FAIL] /tmp/e2e_state.env 不存在，请先跑 01_publish.sh" >&2
 exit 1
fi
# shellcheck disable=SC1091
source /tmp/e2e_state.env

# v0.3.2-pre-beta 修复：
# - 原脚本硬编码过期的 TOKEN / APP_ID（v0.3.0 时代留的）—— 改读 /tmp/e2e_state.env
# - 原脚本漏写 __tmp_shell.json 文件，curl --data-binary @file 找不到文件就 fail
# - 改成把残壳 HTML 内联写到 --data-raw，避免临时文件依赖
echo "[bad path] 残壳 HTML (109 字节)"
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X POST "http://localhost:4000/api/apps/$APP_ID/publish" \
 -H "Authorization: Bearer $TOKEN" \
 -H "Content-Type: application/json" \
 --data-raw '{"program_html":"<!DOCTYPE html><html><head><script src=\"https://unpkg.com/jspsych@8.2.3\"></script></head><body></body></html>","manifest":{}}')
echo "$RESP"
CODE=$(echo "$RESP" | grep -o 'HTTP_CODE:[0-9]*' | cut -d: -f2)
[[ "$CODE" == "400" ]] || { echo "[FAIL] 期望 400 实际 $CODE"; exit 1; }
echo "[OK] 残壳 HTML 被 400 拒收"