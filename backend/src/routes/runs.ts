/**
 * 路由：runs + run_events + run_data（被试作答 + 行为流 + 关键状态）
 * 挂载点：/api/projects/:id/runs
 *
 * 契约（v0.3.0+）：
 * - POST   /                              body: { app_version_id }
 *                                          → 201 { run }                          // 创建一次 run
 * - GET    /                              → 200 { runs: RunRow[] }                // 列当前 project 的 run
 * - GET    /:rid                          → 200 { run }                            // 单个
 * - PATCH  /:rid                          body: { status }                         // 改 status: completed/abandoned/error
 *                                          → 200 { run }
 * - DELETE /:rid                          → 204                                     // 硬删除（带 events/data）
 * - POST   /:rid/events                   body: { kind, payload? }                 // 追加一条 run_event
 *                                          → 201 { event }
 * - GET    /:rid/events                   → 200 { events: RunEventRow[] }          // 列
 * - PUT    /:rid/data/:key                body: { value, meta? }                   // upsert run_data
 *                                          → 200 { data }
 * - GET    /:rid/data                     → 200 { data: RunDataRow[] }             // 列出
 * - GET    /:rid/data/:key                → 200 { data }                            // 取单个
 *
 * 鉴权：必须 requireUser 通过；project owner 一律可见 run；非 owner 404（防枚举）。
 * 被试端（ParticipantView）实时性靠前端 in-memory refs 持有 run，
 * 不通过 GET /api/projects/:id/runs/:rid 回查；participant 视角查询留给 v0.4.0。
 *
 * 安全约束（AGENTS.md）：
 * - 锁定 app_version_id 而非 app_id（实验可复现）
 * - 不打印 run_data 的 value 到日志（可能含被试作答）
 * - 任何错误响应不泄露其他 user / run / project 的存在
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import type { RunRow, RunEventRow, RunDataRow, ProjectRow } from '../db.js'

export const runsRoute = new Hono()

// 全部受保护
runsRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

const VALID_RUN_STATUS = ['active', 'completed', 'abandoned', 'error'] as const
type ValidRunStatus = (typeof VALID_RUN_STATUS)[number]

const EVENT_KIND_MAX = 64
const DATA_KEY_MAX = 128
// v0.3.2-pre-beta M6 修复：run_data.value 体积上限（与 frontend IframeSandbox.vue:209 同步）
const DATA_VALUE_MAX = 64 * 1024

// ---------- path param helpers ----------
function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  const id: string = u.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[runs] user id missing in context')
  }
  return id
}

function projectIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('id')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[runs] :id path param missing')
  }
  return id
}

function ridOrThrow(c: import('hono').Context): string {
  const rid = c.req.param('rid')
  if (typeof rid !== 'string' || rid.length === 0) {
    throw new Error('[runs] :rid path param missing')
  }
  return rid
}

function dataKeyOrThrow(c: import('hono').Context): string {
  const key = c.req.param('key')
  if (typeof key !== 'string' || key.length === 0) {
    throw new Error('[runs] :key path param missing')
  }
  return key
}

// ---------- 工具：project owner 校验 + 拿到 project ----------
async function assertProjectOwner(
  projectId: string,
  userId: string,
): Promise<{ ok: true; project: ProjectRow } | { ok: false; response: Response }> {
  if (!isUuid(projectId)) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Bad Request', message: 'project id must be a UUID' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  const r = await pool.query<ProjectRow>(
    `SELECT id, owner_id, name, description, status, created_at, updated_at
     FROM projects WHERE id = $1`,
    [projectId],
  )
  if (r.rowCount === 0 || !r.rows[0]) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Not Found', message: 'project not found' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  const p = r.rows[0]
  // v0.3.2+：被试端可读 / 创建 run（project published 时）
  const isOwner = p.owner_id === userId
  const isPublished = p.status === 'published'
  if (!isOwner && !isPublished) {
    // 防泄漏：draft/archived 状态对非 owner 返 404
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Not Found', message: 'project not found' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  return { ok: true, project: p }
}

// ---------- 工具：run 归属校验（必须属于这个 project） ----------
async function assertRunInProject(
  runId: string,
  projectId: string,
): Promise<{ ok: true; run: RunRow } | { ok: false; status: number; message: string }> {
  if (!isUuid(runId)) {
    return { ok: false, status: 400, message: 'run id must be a UUID' }
  }
  const r = await pool.query<RunRow>(
    `SELECT id, project_id, app_version_id, participant_user_id, status, started_at, ended_at
     FROM runs WHERE id = $1 AND project_id = $2`,
    [runId, projectId],
  )
  if (r.rowCount === 0 || !r.rows[0]) {
    return { ok: false, status: 404, message: 'run not found' }
  }
  return { ok: true, run: r.rows[0] }
}

// ---------- 工具：run 写权限校验（v0.3.2-pre-beta B1+B2+B3 修复） ----------
// 任意登录用户对 published project 的 run "可读"是被试端实验需要；
// 但 "写"（PATCH status / POST events / PUT data / DELETE）必须限定为
// run 主人（participant_user_id === ctx.id）。
// 研究伦理（AGENTS.md 红线 2）：不修改被试已提交数据 / 不实现绕过"撤回作答"。
async function assertRunParticipant(
  run: RunRow,
  userId: string,
  requireActive: boolean,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  if (run.participant_user_id !== userId) {
    // 防泄漏：跨用户尝试写别人的 run 一律 404（与"非 owner 读 published"语义一致）
    return { ok: false, status: 404, message: 'run not found' }
  }
  if (requireActive && run.status !== 'active') {
    return {
      ok: false,
      status: 409,
      message: `run is not active (current status: ${run.status}); cannot append events`,
    }
  }
  return { ok: true }
}

// ---------- DTO helpers ----------
function runToDto(row: RunRow) {
  return {
    id: row.id,
    project_id: row.project_id,
    app_version_id: row.app_version_id,
    participant_user_id: row.participant_user_id,
    status: row.status,
    started_at:
      row.started_at instanceof Date ? row.started_at.toISOString() : String(row.started_at),
    ended_at: row.ended_at instanceof Date ? row.ended_at.toISOString() : row.ended_at,
  }
}

function eventToDto(row: RunEventRow) {
  return {
    id: row.id,
    run_id: row.run_id,
    ts: row.ts instanceof Date ? row.ts.toISOString() : String(row.ts),
    seq: Number(row.seq),
    kind: row.kind,
    payload: row.payload ?? {},
  }
}

function dataToDto(row: RunDataRow) {
  return {
    id: row.id,
    run_id: row.run_id,
    key: row.key,
    value: row.value,
    meta: row.meta ?? {},
    recorded_at:
      row.recorded_at instanceof Date ? row.recorded_at.toISOString() : String(row.recorded_at),
  }
}

// ============================================================
// POST / —— 创建 run（被试加入一次实验）
//   body: { app_version_id: UUID }
// ============================================================
interface CreateRunBody {
  app_version_id?: unknown
}

runsRoute.post('/', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  let body: CreateRunBody
  try {
    body = (await c.req.json()) as CreateRunBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  const appVersionId = body.app_version_id
  if (typeof appVersionId !== 'string' || !isUuid(appVersionId)) {
    return c.json(
      { error: 'Bad Request', message: 'app_version_id is required and must be a UUID' },
      400,
    )
  }

  // 校验 app_version 存在且属于这个 project（防止跨 project 注入 run）
  const avRes = await pool.query<{ app_id: string; project_id: string }>(
    `SELECT av.app_id, a.project_id
     FROM app_versions av
     JOIN apps a ON a.id = av.app_id
     WHERE av.id = $1 AND a.project_id = $2`,
    [appVersionId, projectId],
  )
  if (avRes.rowCount === 0) {
    return c.json(
      { error: 'Not Found', message: 'app_version not found in this project' },
      404,
    )
  }

  const insert = await pool.query<RunRow>(
    `INSERT INTO runs (project_id, app_version_id, participant_user_id, status)
     VALUES ($1, $2, $3, 'active')
     RETURNING id, project_id, app_version_id, participant_user_id, status, started_at, ended_at`,
    [projectId, appVersionId, userId],
  )
  if (insert.rowCount !== 1 || !insert.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'run insert returned no row' },
      500,
    )
  }
  return c.json({ run: runToDto(insert.rows[0]) }, 201)
})

// ============================================================
// GET / —— 列出当前 project 的 runs
// ============================================================
runsRoute.get('/', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await pool.query<RunRow>(
    `SELECT id, project_id, app_version_id, participant_user_id, status, started_at, ended_at
     FROM runs
     WHERE project_id = $1
     ORDER BY started_at DESC
     LIMIT 200`,
    [projectId],
  )
  return c.json({ runs: r.rows.map(runToDto) }, 200)
})

// ============================================================
// GET /:rid —— 单个
// ============================================================
runsRoute.get('/:rid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: r.ok ? undefined : 'Not Found', message: r.message }, r.status as 404)
  }
  return c.json({ run: runToDto(r.run) }, 200)
})

// ============================================================
// PATCH /:rid —— 改 status
//   body: { status: 'active'|'completed'|'abandoned'|'error' }
// ============================================================
interface PatchRunBody {
  status?: unknown
}

runsRoute.patch('/:rid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  // v0.3.2-pre-beta B1+B2 修复：仅 run 主人可改 status（被试可"撤回作答" / 标记 abandoned/completed）
  // 防泄漏：跨用户尝试改别人 run 一律 404
  const partCheck = await assertRunParticipant(r.run, userId, false)
  if (!partCheck.ok) {
    return c.json({ error: 'Not Found', message: partCheck.message }, partCheck.status as 404)
  }

  let body: PatchRunBody
  try {
    body = (await c.req.json()) as PatchRunBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  if (
    typeof body.status !== 'string' ||
    !VALID_RUN_STATUS.includes(body.status as ValidRunStatus)
  ) {
    return c.json(
      { error: 'Bad Request', message: `status must be one of: ${VALID_RUN_STATUS.join(', ')}` },
      400,
    )
  }
  const newStatus = body.status as ValidRunStatus

  // 状态机：active → completed/abandoned/error；其他 → 同样允许覆盖
  // 简单实现：直接 UPDATE；ended_at 在变到非 active 时自动写
  const upd = await pool.query<RunRow>(
    `UPDATE runs
        SET status = $1,
            ended_at = CASE WHEN $1 = 'active' THEN NULL ELSE NOW() END
      WHERE id = $2
      RETURNING id, project_id, app_version_id, participant_user_id, status, started_at, ended_at`,
    [newStatus, rid],
  )
  if (upd.rowCount !== 1 || !upd.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'run update returned no row' },
      500,
    )
  }
  return c.json({ run: runToDto(upd.rows[0]) }, 200)
})

// ============================================================
// DELETE /:rid —— 硬删除（带 events/data，ON DELETE CASCADE）
// ============================================================
runsRoute.delete('/:rid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  // v0.3.2-pre-beta B1 修复：仅 run 主人可 DELETE（被试撤回作答）
  const partCheck = await assertRunParticipant(r.run, userId, false)
  if (!partCheck.ok) {
    return c.json({ error: 'Not Found', message: partCheck.message }, partCheck.status as 404)
  }

  await pool.query(`DELETE FROM runs WHERE id = $1`, [rid])
  return c.body(null, 204)
})

// ============================================================
// POST /:rid/events —— 追加一条 run_event
//   body: { kind: string, payload?: object }
// ============================================================
interface CreateEventBody {
  kind?: unknown
  payload?: unknown
}

runsRoute.post('/:rid/events', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  // v0.3.2-pre-beta B3 修复：仅 run 主人可写 events + 仅 active 状态可写
  // 防泄漏：跨用户尝试写别人 run 一律 404；run 已结束不能再加事件
  const partCheck = await assertRunParticipant(r.run, userId, true)
  if (!partCheck.ok) {
    return c.json({ error: 'Not Found', message: partCheck.message }, partCheck.status as 404)
  }

  let body: CreateEventBody
  try {
    body = (await c.req.json()) as CreateEventBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  if (typeof body.kind !== 'string' || body.kind.length === 0) {
    return c.json({ error: 'Bad Request', message: 'kind is required' }, 400)
  }
  if (body.kind.length > EVENT_KIND_MAX) {
    return c.json(
      { error: 'Bad Request', message: `kind must be <= ${EVENT_KIND_MAX} chars` },
      400,
    )
  }
  const payload =
    body.payload !== undefined && body.payload !== null
      ? body.payload
      : {}

  const ins = await pool.query<RunEventRow>(
    `INSERT INTO run_events (run_id, kind, payload)
     VALUES ($1, $2, $3::jsonb)
     RETURNING id, run_id, ts, seq, kind, payload`,
    [rid, body.kind, JSON.stringify(payload)],
  )
  if (ins.rowCount !== 1 || !ins.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'run_event insert returned no row' },
      500,
    )
  }
  return c.json({ event: eventToDto(ins.rows[0]) }, 201)
})

// ============================================================
// GET /:rid/events —— 列（按 seq 升序）
// ============================================================
runsRoute.get('/:rid/events', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  const res = await pool.query<RunEventRow>(
    `SELECT id, run_id, ts, seq, kind, payload
     FROM run_events
     WHERE run_id = $1
     ORDER BY seq ASC
     LIMIT 1000`,
    [rid],
  )
  return c.json({ events: res.rows.map(eventToDto) }, 200)
})

// ============================================================
// PUT /:rid/data/:key —— upsert run_data（被试作答 / 量表分数 / 关键状态）
//   body: { value: any, meta?: object }
// ============================================================
interface PutDataBody {
  value?: unknown
  meta?: unknown
}

runsRoute.put('/:rid/data/:key', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const key = dataKeyOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  // v0.3.2-pre-beta B1/B2 修复：仅 run 主人可 PUT data
  const partCheck = await assertRunParticipant(r.run, userId, false)
  if (!partCheck.ok) {
    return c.json({ error: 'Not Found', message: partCheck.message }, partCheck.status as 404)
  }

  if (key.length > DATA_KEY_MAX) {
    return c.json(
      { error: 'Bad Request', message: `key must be <= ${DATA_KEY_MAX} chars` },
      400,
    )
  }

  let body: PutDataBody
  try {
    body = (await c.req.json()) as PutDataBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }
  if (!('value' in body)) {
    return c.json({ error: 'Bad Request', message: 'value is required' }, 400)
  }

  // v0.3.2-pre-beta M6 修复：value 体积上限（防被试端绕过前端校验塞大数据）
  const valueBytes = Buffer.byteLength(JSON.stringify(body.value), 'utf-8')
  if (valueBytes > DATA_VALUE_MAX) {
    return c.json(
      {
        error: 'Bad Request',
        message: `value too large: ${valueBytes} bytes > ${DATA_VALUE_MAX} (max ${DATA_VALUE_MAX} bytes)`,
      },
      400,
    )
  }

  const meta =
    body.meta !== undefined && body.meta !== null && typeof body.meta === 'object'
      ? body.meta
      : {}

  const upsert = await pool.query<RunDataRow>(
    `INSERT INTO run_data (run_id, key, value, meta)
     VALUES ($1, $2, $3::jsonb, $4::jsonb)
     ON CONFLICT (run_id, key) DO UPDATE
       SET value = EXCLUDED.value,
           meta = EXCLUDED.meta,
           recorded_at = NOW()
     RETURNING id, run_id, key, value, meta, recorded_at`,
    [rid, key, JSON.stringify(body.value), JSON.stringify(meta)],
  )
  if (upsert.rowCount !== 1 || !upsert.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'run_data upsert returned no row' },
      500,
    )
  }
  return c.json({ data: dataToDto(upsert.rows[0]) }, 200)
})

// ============================================================
// GET /:rid/data —— 列出
// ============================================================
runsRoute.get('/:rid/data', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  const res = await pool.query<RunDataRow>(
    `SELECT id, run_id, key, value, meta, recorded_at
     FROM run_data
     WHERE run_id = $1
     ORDER BY key ASC`,
    [rid],
  )
  return c.json({ data: res.rows.map(dataToDto) }, 200)
})

// ============================================================
// GET /:rid/data/:key —— 单个
// ============================================================
runsRoute.get('/:rid/data/:key', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const rid = ridOrThrow(c)
  const key = dataKeyOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await assertRunInProject(rid, projectId)
  if (!r.ok) {
    return c.json({ error: 'Not Found', message: r.message }, r.status as 404)
  }

  const res = await pool.query<RunDataRow>(
    `SELECT id, run_id, key, value, meta, recorded_at
     FROM run_data
     WHERE run_id = $1 AND key = $2`,
    [rid, key],
  )
  if (res.rowCount === 0 || !res.rows[0]) {
    return c.json({ error: 'Not Found', message: 'run_data not found' }, 404)
  }
  return c.json({ data: dataToDto(res.rows[0]) }, 200)
})
