#!/usr/bin/env bash
# 给两个 draft app publish + publish app/project
# 用 node 串所有 JSON 构造避免 bash 引号转义
set -euo pipefail
B="http://localhost:4000"
PW="test12345"

say() { printf "\n\033[1;36m[%s]\033[0m %s\n" "$(date +%H:%M:%S)" "$*"; }
ok()   { printf "\033[1;32m[OK]\033[0m %s\n" "$*"; }
fail() { printf "\n\033[1;31m[FAIL]\033[0m %s\n" "$*"; exit 1; }

login() {
  curl -sS -X POST "$B/api/auth/login" -H "Content-Type: application/json" \
    --data-raw "{\"email\":\"$1\",\"password\":\"$PW\"}" \
    | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{const j=JSON.parse(d);console.log(j.token||'')})"
}

publish_html() {
  local app_id="$1" token="$2" html_file="$3" manifest_file="$4"
  curl -sS -X POST "$B/api/apps/$app_id/publish" \
    -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    --data-raw "$(node -e "const fs=require('fs');const html=fs.readFileSync(process.argv[1],'utf-8');const m=JSON.parse(fs.readFileSync(process.argv[2],'utf-8'));console.log(JSON.stringify({program_html:html,manifest:m}))" "$html_file" "$manifest_file")"
}

patch_status() {
  curl -sS -X PATCH "$1" -H "Authorization: Bearer $2" \
    -H "Content-Type: application/json" --data-raw "{\"status\":\"$3\"}"
}

# 写两个 HTML 文件 + 两个 manifest 文件到 /tmp/
node <<'NODE_EOF'
const fs = require('fs')
fs.writeFileSync('/tmp/phq.html', `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css"><script src="https://unpkg.com/jspsych@8.2.3"></script><script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script></head><body><div id="jspsych-target"></div><script>
const jsPsych = initJsPsych({
  display_element: "jspsych-target",
  on_finish: function(){ jsPsych.data.displayData(); }
});
const QUESTIONS = [
  {prompt:"做事时提不起劲或没有兴趣", labels:["完全不会","好几天","一半以上的天数","几乎每天"]},
  {prompt:"感到心情低落、沮丧或绝望", labels:["完全不会","好几天","一半以上的天数","几乎每天"]},
  {prompt:"入睡困难、睡不安稳或睡得过多", labels:["完全不会","好几天","一半以上的天数","几乎每天"]},
  {prompt:"感觉疲倦或没有活力", labels:["完全不会","好几天","一半以上的天数","几乎每天"]},
  {prompt:"食欲不振或吃太多", labels:["完全不会","好几天","一半以上的天数","几乎每天"]},
  {prompt:"觉得自己很差、是个失败者、或让自己和家人失望", labels:["完全不会","好几天","一半以上的天数","几乎每天"]}
];
const timeline = [];
timeline.push({
  type: jsPsychSurveyLikert,
  questions: QUESTIONS.map(function(q){return {prompt:q.prompt, labels:q.labels, required:true};})
});
jsPsych.run(timeline);
</script></body></html>`)
console.log('phq.html:', fs.statSync('/tmp/phq.html').size, 'bytes')

fs.writeFileSync('/tmp/phq.json', JSON.stringify({title:'PHQ-9 简化版',type:'survey',items:6}))

fs.writeFileSync('/tmp/stroop.html', `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css"><script src="https://unpkg.com/jspsych@8.2.3"></script><script src="https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0"></script></head><body><div id="jspsych-target"></div><script>
const jsPsych = initJsPsych({
  display_element: "jspsych-target",
  on_finish: function(){ jsPsych.data.displayData(); }
});
const COLORS = {red:"#e74c3c", blue:"#3498db", green:"#2ecc71", yellow:"#f1c40f"};
const WORDS  = ["红","蓝","绿","黄"];
const COLOR_KEYS = {red:"r", blue:"b", green:"g", yellow:"y"};
const trials = [];
for (let i = 0; i < 4; i++) {
  const wordIdx = Math.floor(Math.random()*4);
  const colorIdx = Math.floor(Math.random()*4);
  const word = WORDS[wordIdx];
  const colorName = Object.keys(COLORS)[colorIdx];
  const hex = COLORS[colorName];
  const congruent = wordIdx === colorIdx;
  trials.push({
    type: jsPsychHtmlKeyboardResponse,
    stimulus: "<p style=\"font-size:80px;color:"+hex+";font-weight:bold;\">"+word+"</p>",
    choices: ["r","b","g","y"],
    data: { task: "stroop", congruent: congruent, color: colorName, word: word },
    prompt: "<p>按字义对应的颜色键 (r=红 b=蓝 g=绿 y=黄)</p>",
    on_finish: function(data){
      data.correct = (data.response === COLOR_KEYS[data.color]) ? 1 : 0;
    }
  });
}
jsPsych.run(trials);
</script></body></html>`)
console.log('stroop.html:', fs.statSync('/tmp/stroop.html').size, 'bytes')

fs.writeFileSync('/tmp/stroop.json', JSON.stringify({title:'Stroop 彩义冲突',type:'rt',trials:4}))
NODE_EOF

# ============ App 1: Likert 五点量表（owner=e2e-tester） ============
say "=== App 1: Likert 五点量表 → PHQ-9 6 题（owner=e2e-tester） ==="
TESTER_TOKEN=$(login "e2e-tester@test.com")
[[ -z "$TESTER_TOKEN" ]] && fail "e2e-tester login 失败"
ok "e2e-tester login OK, token 长度 ${#TESTER_TOKEN}"

say "[1] publish PHQ-9 HTML"
RESP=$(publish_html "61a9c9c9-5c3e-4894-9019-de99ec13a74a" "$TESTER_TOKEN" "/tmp/phq.html" "/tmp/phq.json")
echo "$RESP" | head -c 400
echo ""
VERSION_ID=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.id||''))")
SIZE=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.program_size_bytes||''))")
[[ -z "$VERSION_ID" ]] && fail "publish 失败"
ok "version $VERSION_ID, size=$SIZE 字节"

say "[2] PATCH app → published"
patch_status "$B/api/apps/61a9c9c9-5c3e-4894-9019-de99ec13a74a" "$TESTER_TOKEN" "published" | head -c 200
echo ""
ok "app published"

say "[3] PATCH project → published"
patch_status "$B/api/projects/365e379f-02fa-48d5-8ecd-ceb2bcfc0d7b" "$TESTER_TOKEN" "published" | head -c 200
echo ""
ok "project published"

# ============ App 2: test-app (owner=alice) ============
say ""
say "=== App 2: test-app → Stroop 4 试次（owner=alice） ==="
ALICE_TOKEN=$(login "alice-6207973648@e2e.local")
[[ -z "$ALICE_TOKEN" ]] && fail "alice login 失败"
ok "alice login OK, token 长度 ${#ALICE_TOKEN}"

say "[1] publish Stroop HTML"
RESP=$(publish_html "40c44f8e-78c6-4f1a-99d1-43f4821f614f" "$ALICE_TOKEN" "/tmp/stroop.html" "/tmp/stroop.json")
echo "$RESP" | head -c 400
echo ""
VERSION_ID=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.id||''))")
SIZE=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version.program_size_bytes||''))")
[[ -z "$VERSION_ID" ]] && fail "publish 失败"
ok "version $VERSION_ID, size=$SIZE 字节"

say "[2] PATCH app → published"
patch_status "$B/api/apps/40c44f8e-78c6-4f1a-99d1-43f4821f614f" "$ALICE_TOKEN" "published" | head -c 200
echo ""
ok "app published"

say "[3] PATCH project → published"
patch_status "$B/api/projects/ce2517f7-ce6a-459b-b1ac-c531d645f859" "$ALICE_TOKEN" "published" | head -c 200
echo ""
ok "project published"

say ""
say "=== 验证 lobby 可见 3 个项目 ==="
curl -sS "$B/api/lobby/projects" -H "Authorization: Bearer $TESTER_TOKEN" | node -e "
let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{
  const j=JSON.parse(d);
  console.log('lobby 列出项目数:', j.projects.length);
  j.projects.forEach(p=>console.log(' -', p.name, '| owner:', p.owner_display, '| version:', p.current_app_version_id));
})"

echo ""
ok "全部 publish 完成。打开 http://localhost:5173/lobby 应该能看到 3 个项目。"