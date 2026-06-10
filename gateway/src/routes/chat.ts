/**
 * 路由：project chat（研究者 ↔ Hermes 协同生成 program.js）
 * 挂载点：/api/projects/:id/chat
 *
 * 契约（v0.3.4 异步化后）：
 * - GET    /sessions                                → 200 { sessions: ChatSessionRow[] }
 * - POST   /sessions                                body: { app_id? }         → 201 { session }
 * - DELETE /sessions/:sid                           → 204
 *   行为：删 session + 级联删 messages
 *   若有 app_versions.source_chat_id 引用本 session，先把 source_chat_id 置 NULL
 *   （保持 app_version 历史完整，只断引用；schema 上 FK 是 DEFERRABLE INITIALLY DEFERRED）
 * - GET    /sessions/:sid/messages                  → 200 { messages: ChatMessageRow[] }
 * - GET    /sessions/:sid/messages/:mid             → 200 { message }
 *   v0.3.4 异步化新增：前端轮询单条 message 的最新 status + attachments。
 *   若 assistant + status='pending' 且 created_at + CHAT_PENDING_TIMEOUT_MS < now()
 *   则 DTO 返回 status='error'（纯 stateless 兜底；PR4 才 UPDATE DB 持久化）。
 * - POST   /sessions/:sid/messages                  body: { content }
 *   v0.3.4 异步化后流程：
 *     1) 鉴权（requireUser + project owner）
 *     2) 存 user message（status='ready'）
 *     3) 建「空」assistant message（content='', attachments=[], status='pending'）
 *     4) 立即 200 返 { user_message, assistant_message(pending) }
 *   **不再同步调 hermes** —— 由 PR4 在后台发 hermes + 5min timeout 兜底。
 *   前端拿到 pending assistant 后用 GET /sessions/:sid/messages/:mid 轮询。
 *
 * 鉴权：必须 requireUser 通过；非 project owner 一律 404（防枚举）
 *
 * 安全约束（AGENTS.md）：
 * - 所有 LLM 调用走 hermes（PR4 还在本路由下；现在不调 hermes）
 * - 不绕过 hermes 直连 ollama
 * - 不存明文被试数据（chat message 里 researcher 写的可能是题目文本/材料描述，
 *   这些是 researcher 自有资产，不是被试作答 —— 不算 PII，但日志里不打印 content）
 */

import { Hono } from 'hono'

import { pool } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import { env } from '../env.js'
// v0.3.4-pre-alpha: 保留 HEAD 的 sendChat + HermesChatError import
// chat-async 分支删了这些 import（异步化不需要），但 v0.3.4-pre-alpha
// 仍走同步调 hermes 落盘法，需要这些 import
import { sendChat, HermesChatError } from '../services/hermes.js'
import { extractProgram } from '../services/manifestExtractor.js'
import { validateProgram } from '../services/programValidator.js'
import type { ChatSessionRow, ChatMessageRow, ProjectRow, MaterialListItem, AppRow } from '../db.js'

export const chatRoute = new Hono()

// 全部受保护
chatRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

/** 安全地从 Hono context 拿已认证 user id（绕开 c.get 的 generic 干扰） */
function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  const id: string = u.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[chat] user id missing or empty in context')
  }
  return id
}

/** 安全取 :id path param —— Hono 在子路由挂载时 type 推断不到 :id，返回 string | undefined */
function projectIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('id')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[chat] :id path param missing')
  }
  return id
}

/** 安全取 :sid path param */
function sidOrThrow(c: import('hono').Context): string {
  const sid = c.req.param('sid')
  if (typeof sid !== 'string' || sid.length === 0) {
    throw new Error('[chat] :sid path param missing')
  }
  return sid
}

// ============================================================
// 工具：鉴权 + 拿到 project 行（不存则 404；非 owner 404 防枚举）
// ============================================================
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
  if (r.rowCount === 0 || r.rows[0]?.owner_id !== userId) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Not Found', message: 'project not found' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  return { ok: true, project: r.rows[0] }
}

// ============================================================
// 工具：把 row 转成前端 DTO（Date → ISO string）
// ============================================================
function sessionToDto(row: ChatSessionRow) {
  return {
    id: row.id,
    project_id: row.project_id,
    app_id: row.app_id,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

function messageToDto(row: ChatMessageRow) {
  return {
    id: row.id,
    session_id: row.session_id,
    role: row.role,
    content: row.content,
    attachments: row.attachments ?? [],
    // v0.3.4：把 DB status 透给前端，前端据此判断 pending/ready/error
    status: row.status,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

// ============================================================
// 工具：拉 project context（project + materials + 当前 app）
// ============================================================
async function buildProjectContext(
  project: ProjectRow,
  appId: string | null,
): Promise<{
  projectName: string
  projectDescription: string | null
  appName: string | null
  materials: MaterialListItem[]
}> {
  const materialsRes = await pool.query<MaterialListItem>(
    `SELECT id, kind, name FROM materials WHERE project_id = $1 ORDER BY created_at ASC`,
    [project.id],
  )

  let appName: string | null = null
  if (appId) {
    const appRes = await pool.query<AppRow>(
      `SELECT id, project_id, name, current_version_id, status, created_at
       FROM apps WHERE id = $1 AND project_id = $2`,
      [appId, project.id],
    )
    appName = appRes.rows[0]?.name ?? null
  }

  return {
    projectName: project.name,
    projectDescription: project.description,
    appName,
    materials: materialsRes.rows,
  }
}

// ============================================================
// GET /sessions —— 列出当前 project 下的 chat sessions
// ============================================================
chatRoute.get('/sessions', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const result = await pool.query<ChatSessionRow>(
    `SELECT id, project_id, app_id, created_at
     FROM chat_sessions
     WHERE project_id = $1
     ORDER BY created_at DESC`,
    [projectId],
  )
  return c.json({ sessions: result.rows.map(sessionToDto) }, 200)
})

// ============================================================
// POST /sessions —— 新建 chat session
//   body: { app_id?: string }
// ============================================================
interface CreateSessionBody {
  app_id?: unknown
}

chatRoute.post('/sessions', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  // body 可选
  let body: CreateSessionBody = {}
  const raw = await c.req.text()
  if (raw.length > 0) {
    try {
      body = JSON.parse(raw) as CreateSessionBody
    } catch {
      return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
    }
  }

  let appId: string | null = null
  if (body.app_id !== undefined && body.app_id !== null) {
    if (typeof body.app_id !== 'string' || !isUuid(body.app_id)) {
      return c.json({ error: 'Bad Request', message: 'app_id must be a UUID' }, 400)
    }
    // 校验 app 存在且属于这个 project
    const appRes = await pool.query<{ id: string }>(
      `SELECT id FROM apps WHERE id = $1 AND project_id = $2`,
      [body.app_id, projectId],
    )
    if (appRes.rowCount === 0) {
      return c.json({ error: 'Not Found', message: 'app not found in this project' }, 404)
    }
    appId = body.app_id
  }

  const insert = await pool.query<ChatSessionRow>(
    `INSERT INTO chat_sessions (project_id, app_id)
     VALUES ($1, $2)
     RETURNING id, project_id, app_id, created_at`,
    [projectId, appId],
  )
  if (insert.rowCount !== 1 || !insert.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'chat_session insert returned no row' },
      500,
    )
  }
  return c.json({ session: sessionToDto(insert.rows[0]) }, 201)
})

// ============================================================
// DELETE /sessions/:sid —— 删 session（级联清 messages）
//
// 事务内：
//   1) 把引用本 session 的 app_versions.source_chat_id 置 NULL
//      （schema 上 FK 是 DEFERRABLE INITIALLY DEFERRED；不先断开会导致
//       事务提交时 FK violation —— 见 schema.sql L113-116）
//   2) DELETE FROM chat_sessions WHERE id = $1
//      （chat_messages 通过 ON DELETE CASCADE 自动清掉，见 schema.sql L123）
//
// 鉴权：requireUser + project owner + session 属于本 project
// 防枚举：非 owner 一律 404
// ============================================================
chatRoute.delete('/sessions/:sid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const sid = sidOrThrow(c)

  // ---------- 1) 鉴权 + 校验 session 归属 ----------
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(sid)) {
    return c.json({ error: 'Bad Request', message: 'session id must be a UUID' }, 400)
  }

  const sessRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }

  // ---------- 2) 事务内：断引用 + 删 session ----------
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // 断 app_versions.source_chat_id 引用（保持 app_version 历史完整）
    await client.query(
      `UPDATE app_versions SET source_chat_id = NULL WHERE source_chat_id = $1`,
      [sid],
    )
    // 删 session（chat_messages 通过 CASCADE 自动清）
    const del = await client.query(
      `DELETE FROM chat_sessions WHERE id = $1 AND project_id = $2`,
      [sid, projectId],
    )
    if (del.rowCount !== 1) {
      await client.query('ROLLBACK')
      return c.json(
        { error: 'Not Found', message: 'chat session not found' },
        404,
      )
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('[chat] delete session failed:', err)
    return c.json(
      { error: 'Internal Server Error', message: 'delete chat session failed' },
      500,
    )
  } finally {
    client.release()
  }

  return c.body(null, 204)
})

// ============================================================
// GET /sessions/:sid/messages —— 列消息
// ============================================================
chatRoute.get('/sessions/:sid/messages', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const sid = sidOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(sid)) {
    return c.json({ error: 'Bad Request', message: 'session id must be a UUID' }, 400)
  }

  // 校验 session 属于这个 project（防越权）
  const sessRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }

  const msgRes = await pool.query<ChatMessageRow>(
    `SELECT id, session_id, role, content, attachments, status, created_at
     FROM chat_messages
     WHERE session_id = $1
     ORDER BY created_at ASC`,
    [sid],
  )
  return c.json({ messages: msgRes.rows.map(messageToDto) }, 200)
})

// ============================================================
// GET /sessions/:sid/messages/:mid —— 单条 message 轮询端点（v0.3.4 新增）
//
//   用途：前端拿到 POST /messages 返的 pending assistant_message 后，
//   启动 setInterval（1s）调这个端点，直到 status != 'pending' 才停。
//
//   鉴权：requireUser + project owner + session 归属 + message 归属（message.session_id === sid）
//   防枚举：非 owner 一律 404
//
//   关键：stateless 超时兜底
//     若 row.status='pending' 且 row.role='assistant' 且
//        Date.now() - row.created_at.getTime() > env.CHAT_PENDING_TIMEOUT_MS
//     则 DTO 返回 status='error'，并在 attachments 里塞 { error: 'pending 超时未响应' }
//     —— **不**写 DB（PR4 才 UPDATE）。前端感知即可；下次轮询又算一次（幂等）。
// ============================================================
chatRoute.get('/sessions/:sid/messages/:mid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const sid = sidOrThrow(c)
  const mid = c.req.param('mid')
  if (typeof mid !== 'string' || mid.length === 0) {
    return c.json({ error: 'Bad Request', message: ':mid path param missing' }, 400)
  }

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(sid)) {
    return c.json({ error: 'Bad Request', message: 'session id must be a UUID' }, 400)
  }
  if (!isUuid(mid)) {
    return c.json({ error: 'Bad Request', message: 'message id must be a UUID' }, 400)
  }

  // 校验 session 属于这个 project（防越权）
  const sessRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }

  // 取单条 message —— 顺带校验 message.session_id === sid（防越权：拿 sid A 的 mid 查 sid B）
  const msgRes = await pool.query<ChatMessageRow>(
    `SELECT id, session_id, role, content, attachments, status, created_at
     FROM chat_messages
     WHERE id = $1 AND session_id = $2`,
    [mid, sid],
  )
  if (msgRes.rowCount === 0 || !msgRes.rows[0]) {
    return c.json({ error: 'Not Found', message: 'chat message not found' }, 404)
  }
  const row = msgRes.rows[0]
  const dto = messageToDto(row)

  // Stateless 超时兜底：仅对 assistant + pending 生效；前端拿到 error 就停止轮询
  // PR4 会改 DB status='error'；现在纯返回层处理，重启 / 多副本都不丢语义
  if (
    row.status === 'pending' &&
    row.role === 'assistant' &&
    row.created_at instanceof Date &&
    Date.now() - row.created_at.getTime() > env.CHAT_PENDING_TIMEOUT_MS
  ) {
    const existingAttachments = (row.attachments ?? []) as unknown[]
    return c.json(
      {
        message: {
          ...dto,
          status: 'error',
          // 把 attachments 包成 [{ kind: 'error', error: '...' }] 跟 ready 时形态对齐
          // —— 这里 attachments 实际还是 []（DB CHECK：pending 时必为 []），所以包到 message 上
          // 改用顶层 error 字段，前端 attachments 是 [] 时读 message.error
          error: 'pending 超时未响应（hermes 未在 ' + env.CHAT_PENDING_TIMEOUT_MS + 'ms 内上传产物）',
          // 保留原 attachments（虽必为 []）
          attachments: existingAttachments,
        },
      },
      200,
    )
  }

  return c.json({ message: dto }, 200)
})

// ============================================================
// POST /sessions/:sid/messages —— 发送消息（v0.3.4 异步化）
//   body: { content: string }
//
//   旧版（v0.3.3）：同步调 hermes → 解析 → 填 attachments → 写 assistant → 返完整结果
//   新版（v0.3.4）：
//     1) 鉴权 + session 归属
//     2) 校验 body
//     3) 写 user message（status='ready'）
//     4) 写「空」assistant message（content='', attachments=[], status='pending'）
//     5) 立即 200 返 { user_message, assistant_message(pending) }
//
//   不再同步调 hermes。Hermes 处理由 v0.3.4 引入的新流程接管：
//     - v0.3.4 短期：gateway 同步调 hermes（POST 仍同步，但产物已写空 assistant 占位），
//       拿到结果后 UPDATE attachments + status='ready'。这套本期（PR3+PR4）一并实现。
//     - v0.3.4 终态：hermes 在自己工作区写盘 → 主动调 gateway POST /api/internal/hermes/upload
//       → gateway UPDATE 填实。本期 PR4 才上；先让 POST /messages 异步语义跑通。
//
//   本 PR3 实际干的事：
//     - 写空 pending assistant 后立即返 200（不调 hermes，不 UPDATE）
//     - GET /sessions/:sid/messages/:mid 单独轮询端点会读最新 status + attachments
//     - PR4 会加：POST 后台发 hermes / INSERT app_version / 5 分钟超时改 error
//
//   状态语义（前端用）：
//     - 'pending'：assistant 占位已建，hermes 还没产物；前端渲染 skeleton + 「生成中…」
//     - 'ready'：产物就绪；前端正常渲染 program/manifest
//     - 'error'：超时 / 上传失败 / 校验失败；前端展示 error 态
// ============================================================
interface SendMessageBody {
  content?: unknown
}

const CONTENT_MAX = 16_000  // 16KB 文字上限（防止 researcher 误传整本书）

chatRoute.post('/sessions/:sid/messages', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const sid = sidOrThrow(c)

  // ---------- 1) 鉴权 + session 归属校验 ----------
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(sid)) {
    return c.json({ error: 'Bad Request', message: 'session id must be a UUID' }, 400)
  }

  const sessRes = await pool.query<{ id: string; app_id: string | null }>(
    `SELECT id, app_id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }
  const session = sessRes.rows[0] as { id: string; app_id: string | null }

  // ---------- 2) 解析 + 校验 body ----------
  let body: SendMessageBody
  try {
    body = (await c.req.json()) as SendMessageBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }
  if (typeof body.content !== 'string') {
    return c.json({ error: 'Bad Request', message: 'content is required' }, 400)
  }
  const content = body.content.trim()
  if (content.length === 0) {
    return c.json({ error: 'Bad Request', message: 'content must not be empty' }, 400)
  }
  if (content.length > CONTENT_MAX) {
    return c.json(
      { error: 'Bad Request', message: `content too long (max ${CONTENT_MAX})` },
      400,
    )
  }

  // ---------- 3) 存 user message（同步落库，status='ready'）----------
  const userMsgInsert = await pool.query<ChatMessageRow>(
    `INSERT INTO chat_messages (session_id, role, content, attachments, status)
     VALUES ($1, 'user', $2, '[]'::jsonb, 'ready')
     RETURNING id, session_id, role, content, attachments, status, created_at`,
    [session.id, content],
  )
  if (userMsgInsert.rowCount !== 1 || !userMsgInsert.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'chat_message insert returned no row' },
      500,
    )
  }
  const userMessage = messageToDto(userMsgInsert.rows[0])

 // ----------4)调 hermes ----------
 // v0.3.4-pre-alpha 决策：保留 HEAD 的同步实现（channel 落盘法主路径）
 // chat-async 的 PR3 异步化改造留作 v0.3.5 后续接入，不在 v0.3.4 范围
 // 原因：channel 落盘法 + 异步化是两条独立路径，混合会产生半同步半异步的中间态
 // PR4 异步化实施时只需要把本段 try/catch 抽到 fire-and-forget 队列，并把下方 INSERT 的 status='ready' 改成 status='pending'
 let assistantText = ''
 let hermesMeta: {
 latency_ms: number
 model: string | null
 prompt_tokens: number
 endpoint: string
 error: string | null
 } = {
 latency_ms: 0,
 model: null,
 prompt_tokens: 0,
 endpoint: '',
 error: null,
 }

 try {
 const projectContext = await buildProjectContext(check.project, session.app_id)
 const t0 = Date.now()
 const chatResult = await sendChat(content, { projectContext })
 // sendChat 内部已经算了 latencyMs（fetch + parse）；这里额外包一层是为了
 // 即便 hermes 抛错也能拿到耗时
 assistantText = chatResult.text
 hermesMeta = {
 latency_ms: chatResult.latencyMs,
 model: chatResult.model,
 prompt_tokens: chatResult.promptTokens,
 endpoint: chatResult.endpoint,
 error: null,
 }
 // 防止 hermesMeta 浪费 token —— 此处无操作，留给未来
 void t0
 } catch (err) {
 const msg = err instanceof Error ? err.message : String(err)
 const endpoint = err instanceof HermesChatError ? err.endpoint : 'unknown'
 const status = err instanceof HermesChatError ? err.status : null
 console.error('[chat] hermes call failed:', msg)
 hermesMeta = {
 latency_ms: 0,
 model: null,
 prompt_tokens: 0,
 endpoint,
 error: `[${status ?? 'n/a'}] ${truncate(msg, 500)}`,
 }
 assistantText = `[hermes 调用失败] ${truncate(msg, 200)}`
 }

 // ----------5)解析 ===PROGRAM=== / ===MANIFEST=== ----------
 const extracted = extractProgram(assistantText)
 let programJs: string | null = null
 let manifest: ReturnType<typeof extractProgram> extends infer R
 ? R extends null
 ? never
 : R extends { manifest: infer M }
 ? M
 : never
 : never = null as never
 let valid = false
 let validationError: string | undefined

 if (extracted) {
 programJs = extracted.program_js
 manifest = extracted.manifest
 const v = validateProgram(programJs, manifest.entry_point)
 valid = v.valid
 if (!valid) {
 validationError = v.error
 }
 }

 // ----------5.5)解析 artifact-upload marker（v0.3.x+落盘协议） ----------
 // Hermes 在 assistantText 里会写 `artifact_id=<UUID>`，告诉 gateway
 // "我刚刚把完整 HTML 上传到 gateway 这个 artifact 了"。
 // gateway 把 marker 抽出来存到 attachments，前端 chat面板按需 GET /api/app-versions/:id/program。
 //详细协议：docs/artifact-upload-protocol.md
 const artifactMarker = parseArtifactMarker(assistantText)

 // ----------6)存 assistant message ----------
 // v0.3.x+ 落盘法：content 不再硬塞完整 HTML，只存短描述 + marker
 //完整 HTML 在 app_versions.program_html 里，按需 GET
 // attachments存：program_js + manifest + valid + error + hermesMeta + artifact_id(s)
 // status='ready'：v0.3.4 chat-async PR1 引入的 status 字段，本段同步完成后
 // 写 'ready'；v0.3.5 PR3 异步化后会改写 'pending' + 后台 UPDATE
 const shortContent = buildShortContent(extracted, assistantText, artifactMarker)
 const attachments = JSON.stringify({
 program_js: programJs,
 manifest: extracted ? extracted.manifest : null,
 valid,
 validation_error: validationError ?? null,
 hermes_meta: hermesMeta,
 explanation: extracted ? extracted.explanation : assistantText,
 // v0.3.x+ 新增：artifact引用（Hermes 通过 artifact-upload 上传后写的 marker）
 artifact_id: artifactMarker.artifact_id ?? null,
 artifact_ids: artifactMarker.artifact_ids ?? null,
 })

 const asstMsgInsert = await pool.query<ChatMessageRow>(
 `INSERT INTO chat_messages (session_id, role, content, attachments, status)
 VALUES ($1, 'assistant', $2, $3::jsonb, 'ready')
 RETURNING id, session_id, role, content, attachments, status, created_at`,
 [session.id, shortContent, attachments],
 )
  if (asstMsgInsert.rowCount !== 1 || !asstMsgInsert.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'assistant chat_message insert returned no row' },
      500,
    )
  }
  const assistantMessage = messageToDto(asstMsgInsert.rows[0])

  // ---------- 5) 立即返 200（异步化的关键：不调 hermes）----------
  //   注意：现在不返 program_js / manifest / valid / hermes_meta，因为还没产物
  //   前端拿到 assistant_message（status='pending'）后启动 setInterval 轮询
  //   GET /sessions/:sid/messages/:mid 直到 status='ready' / 'error'
  return c.json(
    {
      user_message: userMessage,
      assistant_message: assistantMessage,
    },
    200,
  )
})

// ============================================================
// 工具：truncate
// ============================================================
function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`
}

// ============================================================
// 工具：v0.3.x+ artifact-upload marker 解析（docs/artifact-upload-protocol.md）
// ============================================================
/**
 * 解析 Hermes 写在 chat content 里的 artifact_id 引用 marker。
 * 格式（详见协议文档 §2.2）：
 *   artifact_id=<UUID>
 * 允许多 marker（多版本号场景），但通常只有第一个。
 *
 * @returns artifact_id 为第一个 marker；artifact_ids 为所有 marker；null 表示没找到
 */
function parseArtifactMarker(text: string): { artifact_id: string | null; artifact_ids: string[] | null } {
  // 严格 UUID 形式（4-2-2-2-6 hex），大小写不敏感
  const re = /artifact_id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi
  const matches = text.match(re)
  if (!matches || matches.length === 0) {
    return { artifact_id: null, artifact_ids: null }
  }
  // 抽出 UUID 部分（去掉 artifact_id= 前缀），去重保序
  const uuids: string[] = []
  const seen = new Set<string>()
  for (const m of matches) {
    const eq = m.indexOf('=')
    const uuid = eq >= 0 ? m.slice(eq + 1).toLowerCase() : m.toLowerCase()
    if (!seen.has(uuid)) {
      seen.add(uuid)
      uuids.push(uuid)
    }
  }
  return {
    artifact_id: uuids[0] ?? null,
    artifact_ids: uuids.length > 0 ? uuids : null,
  }
}

/**
 * 构造 assistant message.content 短描述。
 * v0.3.x+ 落盘法：
 *  - 若有 programJs：取 explanation（剥离了 ===PROGRAM=== 代码块），保留对话文本 + marker，避免 HTML 塞 content。
 *  - 若无 programJs（纯文本问答场景）：truncate 到 8000 字符保兼容。
 */
function buildShortContent(
  extracted: ReturnType<typeof extractProgram>,
  assistantText: string,
  marker: { artifact_id: string | null; artifact_ids: string[] | null },
): string {
  if (extracted) {
    // 有 program 时：explanation 是剥离后的对话文本（来自 manifestExtractor）
    // 末尾追加 artifact marker 行，方便前端 chat 面板直接展示引用。
    const base = (extracted.explanation ?? '').trim()
    const lines: string[] = []
    if (base.length > 0) lines.push(base)
    if (marker.artifact_id) {
      lines.push('')
      lines.push(`--- artifact 已上传到 gateway ---`)
      lines.push(`artifact_id=\${marker.artifact_id}`)
      if (marker.artifact_ids && marker.artifact_ids.length > 1) {
        for (let i = 1; i < marker.artifact_ids.length; i++) {
          const id = marker.artifact_ids[i]
          if (id) lines.push(`artifact_id=\${id}`)
        }
      }
    }
    return truncate(lines.join('\n'), 8000)
  }
  // 无 program：纯文本问答场景，截断到 8KB 保持历史行为
  return truncate(assistantText, 8000)
}
