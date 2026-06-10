#!/usr/bin/env bash
# 阶段4-5：publish app/project + run 创建 + data/event 落库
# 依赖 01_publish.sh 写的 /tmp/e2e_state.env
set -euo pipefail

if [[ ! -f /tmp/e2e_state.env ]]; then
 echo "[FAIL] /tmp/e2e_state.env 不存在，请先跑 01_publish.sh" >&2
 exit 1
fi
# shellcheck disable=SC1091
source /tmp/e2e_state.env

# v0.3.2-pre-beta 修复：原脚本硬编码过期的 TOKEN / PROJECT_ID / APP_ID /
# VERSION_ID（v0.3.0 时代留的）—— 改读 /tmp/e2e_state.env

H_AUTH="Authorization: Bearer $TOKEN"
H_JSON="Content-Type: application/json"
B="http://localhost:4000"

say() { printf "\n\033[1;36m[%s]\033[0m %s\n" "$(date +%H:%M:%S)" "$*"; }
fail() { printf "\n\033[1;31m[FAIL]\033[0m %s\n" "$*"; exit 1; }
ok()   { printf "\033[1;32m[OK]\033[0m %s\n" "$*"; }

say "=== 阶段 4.1 PATCH project status → published ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X PATCH "$B/api/projects/$PROJECT_ID" -H "$H_AUTH" -H "$H_JSON" --data-raw '{"status":"published"}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:200' || fail "project publish 失败"
ok "project published"

say "=== 阶段 4.2 PATCH app status → published ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X PATCH "$B/api/apps/$APP_ID" -H "$H_AUTH" -H "$H_JSON" --data-raw '{"status":"published"}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:200' || fail "app publish 失败"
ok "app published"

say "=== 阶段 4.3 GET /api/lobby/projects 验证对外可见（auth） ==="
RESP=$(curl -sS "$B/api/lobby/projects" -H "$H_AUTH")
echo "$RESP" | head -c 600
echo ""
echo "$RESP" | grep -q "$PROJECT_ID" || fail "lobby 没列出 e2e project"
ok "lobby 可见 e2e project"

say "=== 阶段 4.4 GET /api/lobby/projects/:id 取详情 ==="
DETAIL=$(curl -sS "$B/api/lobby/projects/$PROJECT_ID" -H "$H_AUTH")
echo "$DETAIL" | head -c 800
echo ""
echo "$DETAIL" | grep -q "$VERSION_ID" || fail "lobby project 详情没列 current_app_version_id"
ok "lobby 详情可见（含 current_app_version_id）"

say "=== 阶段 4.5 GET /api/app-versions/:id/program （带 token，模拟 ParticipantView） ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" "$B/api/app-versions/$VERSION_ID/program" -H "$H_AUTH")
echo "$RESP" | head -c 300
echo ""
echo "$RESP" | grep -q 'HTTP_CODE:200' || fail "公开读 program 失败"
ok "published 后 program_html 可读（带 token）"

say "=== 阶段 4.6 创建 run（被试加入） ==="
RUN=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X POST "$B/api/projects/$PROJECT_ID/runs" -H "$H_AUTH" -H "$H_JSON" --data-raw "{\"app_version_id\":\"$VERSION_ID\"}")
echo "$RUN"
RUN_BODY=$(echo "$RUN" | grep -v 'HTTP_CODE:')
RUN_ID=$(echo "$RUN_BODY" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).run.id||''))")
echo "$RUN" | grep -q 'HTTP_CODE:201' || fail "run 创建失败"
ok "run id = $RUN_ID"

say "=== 阶段 5.1 模拟被试作答：POST /runs/:rid/events ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X POST "$B/api/projects/$PROJECT_ID/runs/$RUN_ID/events" \
  -H "$H_AUTH" -H "$H_JSON" \
  --data-raw '{"kind":"trial_start","payload":{"trial_type":"survey-likert","trial_index":0}}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:201' || fail "event 落库失败"
ok "trial_start 事件落库"

say "=== 阶段 5.2 模拟被试作答：POST events trial_response ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X POST "$B/api/projects/$PROJECT_ID/runs/$RUN_ID/events" \
  -H "$H_AUTH" -H "$H_JSON" \
  --data-raw '{"kind":"trial_response","payload":{"response":{"Q0":2},"rt":1234}}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:201' || fail "event 2 落库失败"
ok "trial_response 事件落库"

say "=== 阶段 5.3 持久化作答：PUT /runs/:rid/data/:key ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X PUT "$B/api/projects/$PROJECT_ID/runs/$RUN_ID/data/answer_q1" \
  -H "$H_AUTH" -H "$H_JSON" \
  --data-raw '{"value":{"selected":2,"label":"2"},"meta":{"prompt":"test"}}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:200' || fail "data upsert 失败"
ok "answer_q1 落库"

say "=== 阶段 5.4 模拟 run 完成：PATCH status=completed ==="
RESP=$(curl -sS -w "\nHTTP_CODE:%{http_code}" -X PATCH "$B/api/projects/$PROJECT_ID/runs/$RUN_ID" -H "$H_AUTH" -H "$H_JSON" --data-raw '{"status":"completed"}')
echo "$RESP"
echo "$RESP" | grep -q 'HTTP_CODE:200' || fail "run finish 失败"
ok "run status=completed"

say "=== 阶段 5.5 GET 回查 run + events + data ==="
echo "[run]"
curl -sS "$B/api/projects/$PROJECT_ID/runs/$RUN_ID" -H "$H_AUTH"
echo ""
echo "[events count]"
curl -sS "$B/api/projects/$PROJECT_ID/runs/$RUN_ID/events" -H "$H_AUTH" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const j=JSON.parse(d);console.log('events:',j.events?.length,'kinds:',j.events?.map(e=>e.kind).join(','))})"
echo "[data count]"
curl -sS "$B/api/projects/$PROJECT_ID/runs/$RUN_ID/data" -H "$H_AUTH" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const j=JSON.parse(d);console.log('data:',j.data?.length,'keys:',j.data?.map(x=>x.key).join(','))})"

ok "全部落库验证通过"
echo ""
echo "RUN_ID=$RUN_ID" > /tmp/e2e_run_id.env