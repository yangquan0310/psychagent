#!/usr/bin/env bash
# 阶段2-5 完整 e2e smoke
# 流程：register -> login -> create project -> create app -> publish 完整版 ->
#       list lobby -> enter run -> iframe 拉 program -> 模拟被试作答 ->
#       落 run_data / run_events -> 查回
set -euo pipefail

BASE="http://localhost:4000"
EMAIL="e2e_$(date +%s)@test.com"
PASS="e2e12345"

say() { printf "\n\033[1;36m[%s]\033[0m %s\n" "$(date +%H:%M:%S)" "$*"; }
fail() { printf "\n\033[1;31m[FAIL]\033[0m %s\n" "$*"; exit 1; }
ok()   { printf "\033[1;32m[OK]\033[0m %s\n" "$*"; }

# 全程 json + Authorization 头
auth_curl() {
  local method="$1" url="$2" body="${3:-}" extra="${4:-}"
  if [[ -n "$body" ]]; then
    curl -sS -X "$method" "$url" \
      -H "Authorization: Bearer $TOKEN" \
      -H "Content-Type: application/json" \
      --data-raw "$body" $extra
  else
    curl -sS -X "$method" "$url" \
      -H "Authorization: Bearer $TOKEN" $extra
  fi
}

say "=== 阶段 2.1 注册 e2e 用户 ==="
REG=$(curl -sS -X POST "$BASE/api/auth/register" \
  -H "Content-Type: application/json" \
  --data-raw "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"display_name\":\"e2e-smoke\"}")
echo "$REG"
TOKEN=$(echo "$REG" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token||''))")
[[ -z "$TOKEN" ]] && fail "register 没拿到 token"
ok "register token 长度 ${#TOKEN}"

say "=== 阶段 2.2 login 验证 token 真有效 ==="
ME=$(curl -sS "$BASE/api/auth/me" -H "Authorization: Bearer $TOKEN")
echo "$ME"
# v0.3.2-pre-beta m2 修复：/me 返 {"user": {...}}，id 在 user.id 下（不是顶层）
USER_ID=$(echo "$ME" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).user?.id||''))")
ok "user id = $USER_ID"

say "=== 阶段 2.3 建 project ==="
PROJ=$(curl -sS -X POST "$BASE/api/projects" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --data-raw '{"name":"E2E Smoke Project","description":"完整 e2e 测试","consent_text":"我已知情同意"}')
echo "$PROJ"
PROJECT_ID=$(echo "$PROJ" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).project.id||''))")
ok "project id = $PROJECT_ID"

say "=== 阶段 2.4 建 app ==="
APP=$(curl -sS -X POST "$BASE/api/projects/$PROJECT_ID/apps" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --data-raw '{"name":"Likert Survey"}')
echo "$APP"
APP_ID=$(echo "$APP" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).app.id||''))")
ok "app id = $APP_ID"

say "=== 阶段 2.5 publish 完整可运行 HTML（512 字节，v0.3.2 第一次跑通那版）==="
HTML='<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css"><script src="https://unpkg.com/jspsych@8.2.3"></script><script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script></head><body><div id="jspsych-target"></div><script>const jsPsych = initJsPsych({display_element:"jspsych-target"}); jsPsych.run([{type: jsPsychSurveyLikert, questions: [{prompt: "test", labels: ["1","2","3"], required: true}]}]);</script></body></html>'

PUB=$(curl -sS -X POST "$BASE/api/apps/$APP_ID/publish" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --data-raw "$(node -e "console.log(JSON.stringify({program_html:process.argv[1],manifest:{title:'Likert Survey',version:'1.0.0'}}))" "$HTML")")
echo "$PUB"
VERSION_ID=$(echo "$PUB" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.id||''))")
VERSION_NUM=$(echo "$PUB" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.version||''))")
PUB_SIZE=$(echo "$PUB" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.program_size_bytes||''))")
ok "version id = $VERSION_ID, num = $VERSION_NUM, size = $PUB_SIZE bytes"

# 保存关键 id 到文件给后续阶段用
cat > /tmp/e2e_state.env <<EOF
export BASE="$BASE"
export TOKEN="$TOKEN"
export EMAIL="$EMAIL"
export PASS="$PASS"
export USER_ID="$USER_ID"
export PROJECT_ID="$PROJECT_ID"
export APP_ID="$APP_ID"
export VERSION_ID="$VERSION_ID"
EOF
ok "状态写入 /tmp/e2e_state.env"