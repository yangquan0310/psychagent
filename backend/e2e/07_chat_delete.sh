#!/bin/sh
# Quick smoke test for DELETE /chat/sessions/:sid
set -eu
. /tmp/e2e_state.env

echo "== 1) POST create session =="
CREATE=$(curl -sS -X POST "${BASE}/api/projects/${PROJECT_ID}/chat/sessions" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H 'Content-Type: application/json' \
  -d '{}' \
  --max-time 15)
echo "$CREATE"
SID=$(echo "$CREATE" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -1)
if [ -z "$SID" ]; then
  echo "FAIL: no session id in response"
  exit 1
fi
echo "new session id = $SID"

echo ""
echo "== 2) POST a message (so the session has data) =="
curl -sS -X POST "${BASE}/api/projects/${PROJECT_ID}/chat/sessions/${SID}/messages" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H 'Content-Type: application/json' \
  -d '{"content":"smoke test message"}' \
  --max-time 30 | head -c 300
echo ""

echo ""
echo "== 3) GET messages (should have 2) =="
curl -sS -X GET "${BASE}/api/projects/${PROJECT_ID}/chat/sessions/${SID}/messages" \
  -H "Authorization: Bearer ${TOKEN}" \
  --max-time 10 | head -c 400
echo ""

echo ""
echo "== 4) DELETE session =="
HTTP_CODE=$(curl -sS -o /tmp/del.out -w '%{http_code}' -X DELETE \
  "${BASE}/api/projects/${PROJECT_ID}/chat/sessions/${SID}" \
  -H "Authorization: Bearer ${TOKEN}" \
  --max-time 10)
echo "HTTP $HTTP_CODE"
cat /tmp/del.out 2>/dev/null || true

echo ""
echo "== 5) GET messages again (should 404) =="
HTTP_CODE2=$(curl -sS -o /tmp/get2.out -w '%{http_code}' -X GET \
  "${BASE}/api/projects/${PROJECT_ID}/chat/sessions/${SID}/messages" \
  -H "Authorization: Bearer ${TOKEN}" \
  --max-time 10)
echo "HTTP $HTTP_CODE2"
cat /tmp/get2.out
echo ""

echo ""
echo "== 6) DELETE again (idempotent? expect 404) =="
HTTP_CODE3=$(curl -sS -o /tmp/del2.out -w '%{http_code}' -X DELETE \
  "${BASE}/api/projects/${PROJECT_ID}/chat/sessions/${SID}" \
  -H "Authorization: Bearer ${TOKEN}" \
  --max-time 10)
echo "HTTP $HTTP_CODE3"
cat /tmp/del2.out
echo ""
