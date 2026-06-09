/**
 * E2E: runs + run_events + run_data 全链路测试
 * 跑在 dev 容器内：node /tmp/e2e-runs.mjs
 *
 * 覆盖：
 *  1) register alice + bob
 *  2) alice 登录拿 JWT
 *  3) alice 创建 project
 *  4) psql 注入 app + app_version（backend 暂无创建 app API）
 *  5) POST run
 *  6) GET /runs
 *  7) GET /runs/:rid
 *  8) PATCH /runs/:rid  (active → completed)
 *  9) POST /runs/:rid/events (page_view + ai_call)
 * 10) GET  /runs/:rid/events
 * 11) PUT  /runs/:rid/data/:key (answer_q1)
 * 12) PUT  /runs/:rid/data/:key (再写一次 → upsert)
 * 13) GET  /runs/:rid/data
 * 14) GET  /runs/:rid/data/:key
 * 15) bob 试访问 alice 的 run → 404
 * 16) DELETE /runs/:rid → 204
 * 17) GET /runs/:rid → 404
 */

const BASE = 'http://localhost:4000'
const SUFFIX = Date.now().toString().slice(-7) + Math.floor(Math.random() * 999).toString().padStart(3, '0')
const ALICE = { email: `alice-${SUFFIX}@e2e.local`, password: 'TestPass123!', display_name: 'Alice' }
const BOB = { email: `bob-${SUFFIX}@e2e.local`, password: 'TestPass123!', display_name: 'Bob' }

let pass = 0
let fail = 0
const fails = []

function ok(name, cond, detail) {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    fails.push({ name, detail })
    console.log(`  ✗ ${name}  ${detail ? '— ' + detail : ''}`)
  }
}

function headers(token) {
  return {
    'content-type': 'application/json',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
}

async function call(method, path, { token, body } = {}) {
  const opts = { method, headers: headers(token) }
  if (body !== undefined) opts.body = JSON.stringify(body)
  const r = await fetch(BASE + path, opts)
  let json = null
  const text = await r.text()
  if (text) {
    try { json = JSON.parse(text) } catch { json = { _raw: text } }
  }
  return { status: r.status, body: json }
}

function logSection(title) {
  console.log(`\n=== ${title} ===`)
}

async function main() {
  // ---------- 1) register ----------
  logSection('register alice + bob')
  const regA = await call('POST', '/api/auth/register', { body: ALICE })
  ok('register alice → 201', regA.status === 201, JSON.stringify(regA))
  const regB = await call('POST', '/api/auth/register', { body: BOB })
  ok('register bob → 201', regB.status === 201, JSON.stringify(regB))
  ok('register duplicate → 409', (await call('POST', '/api/auth/register', { body: ALICE })).status === 409)
  ok('register no password → 400', (await call('POST', '/api/auth/register', { body: { email: ALICE.email } })).status === 400)

  // ---------- 2) login ----------
  logSection('login alice + bob')
  const loginA = await call('POST', '/api/auth/login', { body: { email: ALICE.email, password: ALICE.password } })
  ok('login alice → 200', loginA.status === 200, JSON.stringify(loginA))
  const aliceToken = loginA.body?.token
  ok('alice has token', typeof aliceToken === 'string' && aliceToken.length > 10)
  const loginB = await call('POST', '/api/auth/login', { body: { email: BOB.email, password: BOB.password } })
  ok('login bob → 200', loginB.status === 200, JSON.stringify(loginB))
  const bobToken = loginB.body?.token

  // ---------- /me ----------
  const meA = await call('GET', '/api/auth/me', { token: aliceToken })
  ok('GET /me → 200', meA.status === 200 && meA.body?.user?.email === ALICE.email)
  const meNoAuth = await call('GET', '/api/auth/me')
  ok('GET /me no auth → 401', meNoAuth.status === 401)

  // ---------- 3) project ----------
  logSection('alice creates project')
  const projRes = await call('POST', '/api/projects', {
    token: aliceToken,
    body: { name: `runs-e2e-${SUFFIX}`, description: 'runs e2e' },
  })
  ok('POST /projects → 201', projRes.status === 201, JSON.stringify(projRes))
  const projectId = projRes.body?.project?.id
  ok('project has UUID id', /^[0-9a-f-]{36}$/.test(projectId || ''))

  // ---------- 4) 直接用 pg 注入 app + app_version（backend 暂无创建 app API） ----------
  logSection('seed app + app_version')
  const programJs = `(() => { return { type: 'survey', intro: () => 'hello' }; })()`
  const seed = await import('./pg-seed.mjs')
  const appVersionId = await seed.seedAppAndVersion(projectId, programJs)
  ok('seeded app_version', /^[0-9a-f-]{36}$/.test(appVersionId || ''))

  // ---------- 5) POST run ----------
  logSection('runs CRUD')
  const create = await call('POST', `/api/projects/${projectId}/runs`, {
    token: aliceToken,
    body: { app_version_id: appVersionId },
  })
  ok('POST /runs → 201', create.status === 201, JSON.stringify(create))
  const run = create.body?.run
  ok('run has UUID', /^[0-9a-f-]{36}$/.test(run?.id || ''))
  ok('run status = active', run?.status === 'active')
  ok('run participant = alice', run?.participant_user_id === meA.body?.user?.id)
  ok('run app_version_id matches', run?.app_version_id === appVersionId)
  ok('run ended_at is null', run?.ended_at === null)
  const rid = run.id

  // POST run with bad app_version_id
  const badAv = await call('POST', `/api/projects/${projectId}/runs`, {
    token: aliceToken,
    body: { app_version_id: 'not-a-uuid' },
  })
  ok('POST /runs bad app_version_id → 400', badAv.status === 400)

  // POST run without auth
  const noAuth = await call('POST', `/api/projects/${projectId}/runs`, { body: { app_version_id: appVersionId } })
  ok('POST /runs no auth → 401', noAuth.status === 401)

  // POST run with cross-project app_version_id
  // （用 alice 的 project 创建 run 但传一个不存在的 app_version_id）
  const crossAv = await call('POST', `/api/projects/${projectId}/runs`, {
    token: aliceToken,
    body: { app_version_id: '00000000-0000-4000-8000-000000000000' },
  })
  ok('POST /runs cross-project app_version → 404', crossAv.status === 404)

  // ---------- 6) GET /runs ----------
  const list = await call('GET', `/api/projects/${projectId}/runs`, { token: aliceToken })
  ok('GET /runs → 200', list.status === 200)
  ok('list contains the new run', Array.isArray(list.body?.runs) && list.body.runs.some((r) => r.id === rid))

  // ---------- 7) GET /runs/:rid ----------
  const get = await call('GET', `/api/projects/${projectId}/runs/${rid}`, { token: aliceToken })
  ok('GET /runs/:rid → 200', get.status === 200 && get.body?.run?.id === rid)

  // bad rid
  const getBad = await call('GET', `/api/projects/${projectId}/runs/not-a-uuid`, { token: aliceToken })
  ok('GET /runs/:rid bad UUID → 400', getBad.status === 400)

  // unknown rid
  const getUnknown = await call('GET', `/api/projects/${projectId}/runs/00000000-0000-4000-8000-000000000000`, { token: aliceToken })
  ok('GET /runs/:rid unknown → 404', getUnknown.status === 404)

  // ---------- 8) PATCH status ----------
  const patch = await call('PATCH', `/api/projects/${projectId}/runs/${rid}`, {
    token: aliceToken,
    body: { status: 'completed' },
  })
  ok('PATCH /runs/:rid → 200 completed', patch.status === 200 && patch.body?.run?.status === 'completed')
  ok('PATCH ended_at is set', patch.body?.run?.ended_at !== null)

  // invalid status
  const patchBad = await call('PATCH', `/api/projects/${projectId}/runs/${rid}`, {
    token: aliceToken,
    body: { status: 'frobnicate' },
  })
  ok('PATCH bad status → 400', patchBad.status === 400)

  // re-open run
  const reopen = await call('PATCH', `/api/projects/${projectId}/runs/${rid}`, {
    token: aliceToken,
    body: { status: 'active' },
  })
  ok('PATCH status active → ended_at null', reopen.body?.run?.ended_at === null)

  // ---------- 9) POST events ----------
  logSection('run_events')
  const ev1 = await call('POST', `/api/projects/${projectId}/runs/${rid}/events`, {
    token: aliceToken,
    body: { kind: 'page_view', payload: { page: 1, t: Date.now() } },
  })
  ok('POST event 1 → 201', ev1.status === 201 && typeof ev1.body?.event?.seq === 'number')
  const ev2 = await call('POST', `/api/projects/${projectId}/runs/${rid}/events`, {
    token: aliceToken,
    body: { kind: 'ai_call', payload: { model: 'gpt-4', prompt_tokens: 100 } },
  })
  ok('POST event 2 → 201', ev2.status === 201)
  ok('event seq is monotonic', ev2.body.event.seq > ev1.body.event.seq)

  // bad event kind
  const evBad = await call('POST', `/api/projects/${projectId}/runs/${rid}/events`, {
    token: aliceToken,
    body: { kind: '' },
  })
  ok('POST event empty kind → 400', evBad.status === 400)
  const evNoKind = await call('POST', `/api/projects/${projectId}/runs/${rid}/events`, {
    token: aliceToken,
    body: { payload: { x: 1 } },
  })
  ok('POST event no kind → 400', evNoKind.status === 400)

  // ---------- 10) GET events ----------
  const getEv = await call('GET', `/api/projects/${projectId}/runs/${rid}/events`, { token: aliceToken })
  ok('GET /events → 200', getEv.status === 200)
  ok('events count = 2', getEv.body?.events?.length === 2)
  ok('events are ordered by seq', getEv.body?.events?.[0]?.seq < getEv.body?.events?.[1]?.seq)
  ok('event payload preserved', getEv.body?.events?.[0]?.payload?.page === 1)

  // ---------- 11) PUT data ----------
  logSection('run_data')
  const put1 = await call('PUT', `/api/projects/${projectId}/runs/${rid}/data/answer_q1`, {
    token: aliceToken,
    body: { value: 5, meta: { question: 'q1' } },
  })
  ok('PUT /data/answer_q1 → 200', put1.status === 200 && put1.body?.data?.value === 5)
  const put2 = await call('PUT', `/api/projects/${projectId}/runs/${rid}/data/answer_q2`, {
    token: aliceToken,
    body: { value: { choice: 'A', note: 'changed mind' } },
  })
  ok('PUT /data/answer_q2 → 200', put2.status === 200)

  // upsert (写同 key 两次)
  const put3 = await call('PUT', `/api/projects/${projectId}/runs/${rid}/data/answer_q1`, {
    token: aliceToken,
    body: { value: 4, meta: { question: 'q1', revised: true } },
  })
  ok('PUT upsert → value updated', put3.status === 200 && put3.body?.data?.value === 4)
  ok('PUT upsert → meta updated', put3.body?.data?.meta?.revised === true)
  ok('PUT upsert → recorded_at updated',
    put3.body?.data?.recorded_at !== put1.body?.data?.recorded_at)

  // ---------- 12) GET data ----------
  const getData = await call('GET', `/api/projects/${projectId}/runs/${rid}/data`, { token: aliceToken })
  ok('GET /data → 200', getData.status === 200)
  ok('GET /data count = 2', getData.body?.data?.length === 2)
  ok('GET /data answer_q1 value=4', getData.body?.data?.find((d) => d.key === 'answer_q1')?.value === 4)

  // ---------- 13) GET data by key ----------
  const getKey = await call('GET', `/api/projects/${projectId}/runs/${rid}/data/answer_q1`, { token: aliceToken })
  ok('GET /data/answer_q1 → 200', getKey.status === 200 && getKey.body?.data?.value === 4)
  const getKeyMissing = await call('GET', `/api/projects/${projectId}/runs/${rid}/data/no_such_key`, { token: aliceToken })
  ok('GET /data/:key missing → 404', getKeyMissing.status === 404)

  // ---------- 14) bob 跨 user 越权 ----------
  logSection('cross-user 鉴权')
  const bobGetRun = await call('GET', `/api/projects/${projectId}/runs/${rid}`, { token: bobToken })
  ok('bob GET alice run → 404', bobGetRun.status === 404, JSON.stringify(bobGetRun))
  const bobGetProject = await call('GET', `/api/projects/${projectId}`, { token: bobToken })
  ok('bob GET alice project → 404', bobGetProject.status === 404)
  const bobPostEv = await call('POST', `/api/projects/${projectId}/runs/${rid}/events`, {
    token: bobToken,
    body: { kind: 'evil' },
  })
  ok('bob POST event to alice run → 404', bobPostEv.status === 404)
  const bobPutData = await call('PUT', `/api/projects/${projectId}/runs/${rid}/data/evil`, {
    token: bobToken,
    body: { value: 'evil' },
  })
  ok('bob PUT data to alice run → 404', bobPutData.status === 404)
  const bobDel = await call('DELETE', `/api/projects/${projectId}/runs/${rid}`, { token: bobToken })
  ok('bob DELETE alice run → 404', bobDel.status === 404)

  // ---------- 15) alice DELETE ----------
  const del = await call('DELETE', `/api/projects/${projectId}/runs/${rid}`, { token: aliceToken })
  ok('alice DELETE /runs/:rid → 204', del.status === 204)
  const delGet = await call('GET', `/api/projects/${projectId}/runs/${rid}`, { token: aliceToken })
  ok('GET deleted run → 404', delGet.status === 404)
  // run_events/run_data 已经被 ON DELETE CASCADE 带走
  const delEv = await call('GET', `/api/projects/${projectId}/runs/${rid}/events`, { token: aliceToken })
  ok('GET deleted run events → 404', delEv.status === 404)

  // ---------- 16) cleanup ----------
  logSection('cleanup')
  const delProj = await call('DELETE', `/api/projects/${projectId}`, { token: aliceToken })
  ok('DELETE project → 204', delProj.status === 204)

  console.log(`\n=== RESULT: ${pass} pass, ${fail} fail ===`)
  if (fail > 0) {
    console.log('FAIL details:')
    for (const f of fails) console.log('  -', f.name, f.detail || '')
    process.exit(1)
  }
}

main().catch((e) => {
  console.error('FATAL:', e)
  process.exit(1)
})
