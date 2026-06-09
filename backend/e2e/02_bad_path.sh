#!/usr/bin/env bash
# 阶段6：bad path —— 残壳 HTML 必须被拒收
set -euo pipefail
TOKEN="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbWFpbCI6ImUyZV8xNzgxMDI4ODI5QHRlc3QuY29tIiwic3ViIjoiZTQyOTMzYzMtZjZlNi00NWQxLTg5MTctN2JkMDMyZTdiMGVkIiwiaWF0IjoxNzgxMDI4ODI5LCJleHAiOjE3ODExMTUyMjl9.riSjoE1bZA3VXkM-hmwVvTe2jEPjcwZUsJuUgyiUtUE"
APP_ID="bd3c99e9-136f-409c-81e5-1b7f9830bd14"

echo "[bad path] 残壳 HTML (109 字节)"
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X POST "http://localhost:4000/api/apps/$APP_ID/publish" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @/workspace/backend/e2e/__tmp_shell.json)
echo "$RESP"
CODE=$(echo "$RESP" | grep -o 'HTTP_CODE:[0-9]*' | cut -d: -f2)
[[ "$CODE" == "400" ]] || { echo "[FAIL] 期望 400 实际 $CODE"; exit 1; }
echo "[OK] 残壳 HTML 被 400 拒收"
rm /workspace/backend/e2e/__tmp_shell.json