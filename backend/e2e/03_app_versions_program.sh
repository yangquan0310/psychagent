#!/usr/bin/env bash
# 阶段3：app-versions/:id/program 端点 ——
# 验证 sandbox iframe 拿到的 program_html 完整、可被前端 inline 替换 jsPsych
# 依赖 01_publish.sh 写的 /tmp/e2e_state.env（TOKEN + VERSION_ID）
set -euo pipefail

if [[ ! -f /tmp/e2e_state.env ]]; then
 echo "[FAIL] /tmp/e2e_state.env 不存在，请先跑 01_publish.sh" >&2
 exit 1
fi
# shellcheck disable=SC1091
source /tmp/e2e_state.env

# v0.3.2-pre-beta 修复：原脚本硬编码过期的 TOKEN / VERSION_ID（v0.3.0 时代留的）
# —— 改读 /tmp/e2e_state.env 拿 01_publish.sh 刚生成的 state

echo "=== 阶段 3.1 GET /api/app-versions/:id/program (owner 读) ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -H "Authorization: Bearer $TOKEN" "http://localhost:4000/api/app-versions/$VERSION_ID/program")
echo "$RESP"
CODE=$(echo "$RESP" | grep -o 'HTTP_CODE:[0-9]*' | cut -d: -f2)
[[ "$CODE" == "200" ]] || { echo "[FAIL] 期望 200 实际 $CODE"; exit 1; }

echo ""
echo "=== 阶段 3.2 验关键字段都在 ==="
BODY=$(echo "$RESP" | grep -v 'HTTP_CODE:')
echo "$BODY" | node -e '
let d="";process.stdin.on("data",c=>d+=c);process.stdin.on("end",()=>{
 const j=JSON.parse(d);
 console.log("manifest:", JSON.stringify(j.manifest));
 console.log("program_hash:", j.program_hash);
 console.log("program_html 长度:", j.program_html ? j.program_html.length : 0);
 console.log("program_html 前 100:", j.program_html ? j.program_html.slice(0,100) : "");
 console.log("contains initJsPsych:", /initJsPsych\(/.test(j.program_html||""));
 console.log("contains jsPsych.run:", /jsPsych\.run\(/.test(j.program_html||""));
 console.log("contains <script src:", /<script[^>]+src/.test(j.program_html||""));
});
'