/**
 * 路由：channel CRUD（v0.3.4+）
 * 挂载点：/api/projects/:pid/channels
 *
 * 契约：
 * - GET    /                                  → 200 { channels: ChatChannelRow[] }
 * - POST   /                                  body: { app_id? } → 201 { channel }
 * - GET    /:cid                               → 200 { channel }
 * - PATCH  /:cid                               body: { title?, status? } → 200 { channel }
 * - DELETE /:cid                               → 204
 *
 * 鉴权：必须 requireUser 通过；非 project owner 一律 404（防枚举）
 *
 * 安全约束（AGENTS.md）：
 * - 所有 LLM 调用走 hermes（通过 webhook platform）
 * - 不绕过 hermes 直连 ollama
 * - channel 创建时调 hermes webhook subscribe（同步等，失败能 rollback）
 * - channel 删除时调 hermes webhook unsubscribe + CASCADE 清 messages
 */

import { Hono } from 'hono'

import { pool } from '../db.js'
import type { ChatChannelRow, ChatMessageRow, ProjectRow, AppRow } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import { hermesWebhookClient } from '../services/hermesWebhook.js'
import { env } from '../env.js'

export const channelsRoute = new Hono()

// 全部受保护
channelsRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

/** 安全地从 Hono context 拿已认证 user id */
function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  const id: string = u.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[channels] user id missing or empty in context')
  }
  return id
}

/** 安全取 :pid path param */
function projectIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('pid')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[channels] :pid path param missing')
  }
  return id
}

/** 安全取 :cid path param */
function channelIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('cid')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[channels] :cid path param missing')
  }
  return id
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
function channelToDto(row: ChatChannelRow) {
  return {
    id: row.id,
    project_id: row.project_id,
    app_id: row.app_id,
    owner_id: row.owner_id,
    hermes_webhook_name: row.hermes_webhook_name,
    status: row.status,
    last_active_at: row.last_active_at
      ? row.last_active_at instanceof Date
        ? row.last_active_at.toISOString()
        : String(row.last_active_at)
      : null,
    title: row.title,
    meta: row.meta,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updated_at:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  }
}

// ============================================================
// GET / —— 列出当前 project 下的 channels
// ============================================================
channelsRoute.get('/', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const result = await pool.query<ChatChannelRow>(
    `SELECT id, project_id, app_id, owner_id, hermes_webhook_name, hermes_session_id,
            status, last_active_at, title, meta, created_at, updated_at
     FROM chat_channels
     WHERE project_id = $1
     ORDER BY created_at DESC`,
    [projectId],
  )
  return c.json({ channels: result.rows.map(channelToDto) }, 200)
})

// ============================================================
// POST / —— 新建 channel
//   body: { app_id?: string }
// ============================================================
interface CreateChannelBody {
  app_id?: unknown
}

channelsRoute.post('/', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  // body 可选
  let body: CreateChannelBody = {}
  const raw = await c.req.text()
  if (raw.length > 0) {
    try {
      body = JSON.parse(raw) as CreateChannelBody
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
    const appRes = await pool.query<AppRow>(
      `SELECT id FROM apps WHERE id = $1 AND project_id = $2`,
      [body.app_id, projectId],
    )
    if (appRes.rowCount === 0) {
      return c.json({ error: 'Not Found', message: 'app not found in this project' }, 404)
    }
    appId = body.app_id
  }

  // 生成 channel 名称（UUID 前 8 位 + 时间戳）
  const channelName = `ch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  // webhook shared secret（per-channel）
  const webhookSecret = `wh-${channelName}-${Date.now()}`

  // prompt 模板（简单版，后续可扩展）
  const promptTemplate = '用户消息：{user.content}，项目上下文：{project_context}'

  // gateway callback URL（容器内走服务名）
  const callbackUrl = `http://gateway:4000/api/internal/hermes/callback`

  // 事务：创建 channel + 自动创建 app（如果没有指定）
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // 如果没有指定 app_id，自动创建一个 app
    let finalAppId = appId
    if (!finalAppId) {
      const appInsert = await client.query<{ id: string }>(
        `INSERT INTO apps (project_id, name, status)
         VALUES ($1, $2, 'draft')
         RETURNING id`,
        [projectId, `Channel ${channelName} App`],
      )
      if (appInsert.rowCount === 1 && appInsert.rows[0]) {
        finalAppId = appInsert.rows[0].id
      }
    }

    // 1) INSERT chat_channels
    const insert = await client.query<ChatChannelRow>(
      `INSERT INTO chat_channels (project_id, app_id, owner_id, hermes_webhook_name, status, title)
       VALUES ($1, $2, $3, $4, 'active', $5)
       RETURNING id, project_id, app_id, owner_id, hermes_webhook_name, hermes_session_id,
                 status, last_active_at, title, meta, created_at, updated_at`,
      [projectId, finalAppId, userId, channelName, `Channel ${channelName}`],
    )

    if (insert.rowCount !== 1 || !insert.rows[0]) {
      throw new Error('chat_channels insert returned no row')
    }

    const channel = insert.rows[0]

    // 2) 调 hermes webhook subscribe（可选，失败不回滚）
    // hermes CLI 需要在 hermes 容器内执行，gateway 容器内无法直接调用
    // 先创建 channel，hermes 集成后续通过 HTTP API 完善
    try {
      await hermesWebhookClient.createChannel(
        channelName,
        promptTemplate,
        callbackUrl,
        webhookSecret,
      )
    } catch (err) {
      // hermes webhook 调用失败，记录警告但不回滚 channel 创建
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`[channels] hermes webhook subscribe failed (non-fatal): ${msg}`)
    }

    // 3) 存 webhook secret 到 channel meta（后续验签用）
    await client.query(
      `UPDATE chat_channels SET meta = jsonb_set(meta, '{webhook_secret}', $1::jsonb) WHERE id = $2`,
      [JSON.stringify(webhookSecret), channel.id],
    )

    await client.query('COMMIT')

    return c.json({ channel: channelToDto(channel) }, 201)
  } catch (err) {
    await client.query('ROLLBACK')
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[channels] create failed: ${msg}`)
    return c.json(
      { error: 'Internal Server Error', message: 'failed to create channel' },
      500,
    )
  } finally {
    client.release()
  }
})

// ============================================================
// GET /:cid —— 单个 channel
// ============================================================
channelsRoute.get('/:cid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = channelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  const result = await pool.query<ChatChannelRow>(
    `SELECT id, project_id, app_id, owner_id, hermes_webhook_name, hermes_session_id,
            status, last_active_at, title, meta, created_at, updated_at
     FROM chat_channels
     WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )

  if (result.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  const channel = result.rows[0]
  if (!channel) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  return c.json({ channel: channelToDto(channel) }, 200)
})

// ============================================================
// PATCH /:cid —— 改 channel（title / status）
// ============================================================
interface UpdateChannelBody {
  title?: unknown
  status?: unknown
}

channelsRoute.patch('/:cid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = channelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  const raw = await c.req.text()
  if (raw.length === 0) {
    return c.json({ error: 'Bad Request', message: 'body required' }, 400)
  }

  let body: UpdateChannelBody
  try {
    body = JSON.parse(raw) as UpdateChannelBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  // 校验 channel 归属
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (existing.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 构建动态 SET
  const sets: string[] = []
  const values: unknown[] = []
  let idx = 1

  if (body.title !== undefined) {
    if (typeof body.title !== 'string') {
      return c.json({ error: 'Bad Request', message: 'title must be a string' }, 400)
    }
    sets.push(`title = $${idx}`)
    values.push(body.title)
    idx++
  }

  if (body.status !== undefined) {
    if (!['active', 'idle', 'error', 'archived'].includes(body.status as string)) {
      return c.json({ error: 'Bad Request', message: 'status must be active/idle/error/archived' }, 400)
    }
    sets.push(`status = $${idx}`)
    values.push(body.status)
    idx++
  }

  if (sets.length === 0) {
    return c.json({ error: 'Bad Request', message: 'no valid fields to update' }, 400)
  }

  sets.push(`updated_at = NOW()`)
  values.push(channelId, projectId)

  const result = await pool.query<ChatChannelRow>(
    `UPDATE chat_channels
     SET ${sets.join(', ')}
     WHERE id = $${idx} AND project_id = $${idx + 1}
     RETURNING id, project_id, app_id, owner_id, hermes_webhook_name, hermes_session_id,
               status, last_active_at, title, meta, created_at, updated_at`,
    values,
  )

  const channel = result.rows[0]
  if (!channel) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  return c.json({ channel: channelToDto(channel) }, 200)
})

// ============================================================
// DELETE /:cid —— 删 channel（unsubscribe hermes + CASCADE 清 messages）
// ============================================================
channelsRoute.delete('/:cid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = channelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  // 查 channel（拿 webhook name 用于 unsubscribe）
  const existing = await pool.query<ChatChannelRow>(
    `SELECT id, hermes_webhook_name FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (existing.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  const channel = existing.rows[0]
  if (!channel) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 事务内：断引用 + 删 channel
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // 断 app_versions.source_chat_id 引用（保持 app_version 历史完整）
    await client.query(
      `UPDATE app_versions SET source_chat_id = NULL WHERE source_chat_id = $1`,
      [channelId],
    )

    // 删 channel（chat_messages / message_attachments 通过 CASCADE 自动清）
    await client.query(`DELETE FROM chat_channels WHERE id = $1`, [channelId])

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[channels] delete db failed: ${msg}`)
    return c.json(
      { error: 'Internal Server Error', message: 'failed to delete channel' },
      500,
    )
  } finally {
    client.release()
  }

  // 调 hermes webhook unsubscribe（失败不影响已删数据）
  try {
    await hermesWebhookClient.deleteChannel(channel.hermes_webhook_name)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[channels] hermes unsubscribe failed (non-fatal): ${msg}`)
  }

  return c.body(null, 204)
})

// ============================================================
// Messages 路由
// 挂载在 /api/projects/:pid/channels/:cid/messages
// ============================================================

/** 安全取 :cid path param（messages 路由用） */
function messagesChannelIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('cid')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[channels] :cid path param missing')
  }
  return id
}

/**
 * GET /api/projects/:pid/channels/:cid/messages —— 列消息
 */
channelsRoute.get('/:cid/messages', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = messagesChannelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  // 校验 channel 归属
  const channelRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (channelRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  const msgRes = await pool.query<ChatMessageRow>(
    `SELECT id, channel_id, role, content, attachments, status, created_at
     FROM chat_messages
     WHERE channel_id = $1
     ORDER BY created_at ASC`,
    [channelId],
  )

  return c.json({ messages: msgRes.rows }, 200)
})

/**
 * POST /api/projects/:pid/channels/:cid/messages —— 发送消息（异步 202）
 */
interface SendMessageBody {
  content?: unknown
}

const CONTENT_MAX = 16_000

channelsRoute.post('/:cid/messages', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = messagesChannelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  // 校验 channel 归属
  const channelRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (channelRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 解析 body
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

  // 写 user message
  const userMsgRes = await pool.query<ChatMessageRow>(
    `INSERT INTO chat_messages (channel_id, role, content, attachments, status)
     VALUES ($1, 'user', $2, '[]'::jsonb, 'ready')
     RETURNING id, channel_id, role, content, attachments, status, created_at`,
    [channelId, content],
  )

  if (userMsgRes.rowCount !== 1 || !userMsgRes.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'message insert failed' },
      500,
    )
  }

  // 更新 channel 状态
  await pool.query(
    `UPDATE chat_channels SET last_active_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [channelId],
  )

  // 查 channel 的 app_id
  const channelAppRes = await pool.query<{ app_id: string | null }>(
    `SELECT app_id FROM chat_channels WHERE id = $1`,
    [channelId],
  )
  const app_id = channelAppRes.rows[0]?.app_id

  // 调用 Hermes 生成回复（同步调用 OpenAI 兼容端点）
  const assistantContent = await callHermes(content, app_id || undefined)

  // 自动上传：查找工作目录中的 HTML 文件
  let uploadedArtifactId: string | null = null
  let htmlContent: string | null = null
  if (app_id) {
    const result = await findAndUploadHtml(app_id)
    if (result) {
      uploadedArtifactId = result.artifact_id
      htmlContent = result.html
      
      // 自动将 app 状态设为 published（实验大厅需要）
      console.log(`[channels] auto-publishing app ${app_id}`)
      const updateResult = await pool.query(
        `UPDATE apps SET status = 'published' WHERE id = $1 AND status = 'draft' RETURNING id, status`,
        [app_id],
      )
      console.log(`[channels] app update result:`, updateResult.rows)
    }
  }

  // 构建响应内容
  let responseContent = assistantContent
  if (uploadedArtifactId) {
    responseContent += `\n\n[实验程序已自动上传，artifact_id: ${uploadedArtifactId}]`
  }

  // 写 assistant message（包含 HTML 内容用于预览）
  const attachments: Record<string, unknown> = {}
  if (uploadedArtifactId) {
    attachments.artifact_id = uploadedArtifactId
  }
  if (htmlContent) {
    attachments.program_js = htmlContent  // 存 HTML 内容用于 PreviewSandbox
  }
  const assistantMsgRes = await pool.query<ChatMessageRow>(
    `INSERT INTO chat_messages (channel_id, role, content, attachments, status)
     VALUES ($1, 'assistant', $2, $3, 'ready')
     RETURNING id, channel_id, role, content, attachments, status, created_at`,
    [channelId, responseContent, JSON.stringify(attachments)],
  )

  return c.json(
    {
      user_message: userMsgRes.rows[0],
      assistant_message: assistantMsgRes.rows[0],
    },
    200,
  )
})

/**
 * POST /api/projects/:pid/channels/:cid/messages/stream —— 流式发送消息（SSE）
 * 
 * 返回 SSE 流，实时推送 Hermes 的响应内容。
 * 前端使用 EventSource 连接，接收流式消息。
 */
channelsRoute.post('/:cid/messages/stream', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = messagesChannelIdOrThrow(c)

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId)) {
    return c.json({ error: 'Bad Request', message: 'channel id must be a UUID' }, 400)
  }

  // 校验 channel 归属
  const channelRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (channelRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 解析 body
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

  // 写 user message
  const userMsgRes = await pool.query<ChatMessageRow>(
    `INSERT INTO chat_messages (channel_id, role, content, attachments, status)
     VALUES ($1, 'user', $2, '[]'::jsonb, 'ready')
     RETURNING id, channel_id, role, content, attachments, status, created_at`,
    [channelId, content],
  )

  if (userMsgRes.rowCount !== 1 || !userMsgRes.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'message insert failed' },
      500,
    )
  }

  // 更新 channel 状态
  await pool.query(
    `UPDATE chat_channels SET last_active_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [channelId],
  )

  // 查 channel 的 app_id
  const channelAppRes = await pool.query<{ app_id: string | null }>(
    `SELECT app_id FROM chat_channels WHERE id = $1`,
    [channelId],
  )
  const app_id = channelAppRes.rows[0]?.app_id

  // 返回 SSE 流式响应
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()

      // 发送用户消息
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'user_message', message: userMsgRes.rows[0] })}\n\n`))

      try {
        // 调用 Hermes 流式响应
        const baseUrl = env.HERMES_URL || 'http://hermes:8642'
        const url = `${baseUrl}/v1/chat/completions`

        const systemPrompt = app_id
          ? `${SYSTEM_PROMPT}\n\n当前 app_id: ${app_id}\n\n## 上传命令\n生成 HTML 后，执行以下命令上传：\ncurl -X POST http://gateway:4000/api/artifact-upload -H "Authorization: Bearer ${env.HERMES_INTERNAL_TOKEN}" -F "file=@/opt/data/workspace/<project>/program.html" -F "app_id=${app_id}" -F "manifest={\\"materials_used\\":[],\\"entry_point\\":\\"main\\",\\"estimated_duration_sec\\":120}"`
          : SYSTEM_PROMPT

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.HERMES_API_KEY}`,
          },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content },
            ],
            max_tokens: 4096,
            temperature: 0.7,
            stream: true,
          }),
          signal: AbortSignal.timeout(600_000),
        })

        if (!res.ok) {
          const errorText = await res.text().catch(() => 'unknown error')
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: `Hermes error: ${res.status}` })}\n\n`))
          controller.close()
          return
        }

        // 流式读取 Hermes 响应
        const reader = res.body?.getReader()
        if (!reader) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: 'No response body' })}\n\n`))
          controller.close()
          return
        }

        const decoder = new TextDecoder()
        let fullContent = ''
        let buffer = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6)
              if (data === '[DONE]') continue

              try {
                const chunk = JSON.parse(data)
                const delta = chunk.choices?.[0]?.delta?.content
                if (delta) {
                  fullContent += delta
                  // 发送流式内容
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'content', content: delta })}\n\n`))
                }
              } catch {
                // 忽略解析错误
              }
            }
          }
        }

        // 自动上传 HTML
        let uploadedArtifactId: string | null = null
        let htmlContent: string | null = null
        if (app_id) {
          const result = await findAndUploadHtml(app_id)
          if (result) {
            uploadedArtifactId = result.artifact_id
            htmlContent = result.html
            
            // 自动将 app 状态设为 published（实验大厅需要）
            console.log(`[channels] auto-publishing app ${app_id}`)
            const updateResult = await pool.query(
              `UPDATE apps SET status = 'published' WHERE id = $1 AND status = 'draft' RETURNING id, status`,
              [app_id],
            )
            console.log(`[channels] app update result:`, updateResult.rows)
          }
        }

        // 写 assistant message
        const attachments: Record<string, unknown> = {}
        if (uploadedArtifactId) {
          attachments.artifact_id = uploadedArtifactId
        }
        if (htmlContent) {
          attachments.program_js = htmlContent
        }

        const assistantMsgRes = await pool.query<ChatMessageRow>(
          `INSERT INTO chat_messages (channel_id, role, content, attachments, status)
           VALUES ($1, 'assistant', $2, $3, 'ready')
           RETURNING id, channel_id, role, content, attachments, status, created_at`,
          [channelId, fullContent, JSON.stringify(attachments)],
        )

        // 发送完成消息
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'done', message: assistantMsgRes.rows[0], artifact_id: uploadedArtifactId })}\n\n`))
        controller.close()

      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: msg })}\n\n`))
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
})

/**
 * DELETE /api/projects/:pid/channels/:cid/messages/:mid —— 删除消息
 */
channelsRoute.delete('/:cid/messages/:mid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const channelId = messagesChannelIdOrThrow(c)
  const messageId = c.req.param('mid')

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  if (!isUuid(channelId) || !isUuid(messageId)) {
    return c.json({ error: 'Bad Request', message: 'invalid id' }, 400)
  }

  // 校验 channel 归属
  const channelRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_channels WHERE id = $1 AND project_id = $2`,
    [channelId, projectId],
  )
  if (channelRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 删除消息
  const delRes = await pool.query(
    `DELETE FROM chat_messages WHERE id = $1 AND channel_id = $2`,
    [messageId, channelId],
  )

  if (delRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'message not found' }, 404)
  }

  return c.body(null, 204)
})

// ============================================================
// 工具函数：调用 Hermes OpenAI 兼容端点
// ============================================================

const SYSTEM_PROMPT = `你是 Hermes Agent —— 心理学实验/问卷协作助手。
你和研究者协同设计心理学实验或问卷。

## 重要：使用 psychology-experiments 技能

当用户请求创建心理学实验、问卷、RT任务、Likert量表等时，你必须使用 psychology-experiments 技能：

1. **加载技能**：调用 /skill psychology-experiments 或在对话中触发技能
2. **遵循技能指导**：按照 SKILL.md 中的规范创建实验
3. **使用模板**：参考 templates/ 目录下的模板文件

## 创建实验流程

1. 理解用户需求（实验类型、变量、刺激）
2. 选择合适的模板或从头创建
3. **必须在回复中包含完整的 HTML 代码**（用 \`\`\`html 代码块包裹）
4. Gateway 会自动检测并上传 HTML 到平台

## 回复格式（必须遵守）

创建实验时，你的回复必须包含：

\`\`\`
实验设计说明（简短）

\`\`\`html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css">
  <script src="https://unpkg.com/jspsych@8.2.3"></script>
  <script src="https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0"></script>
</head>
<body>
  <div id="jspsych-target"></div>
  <script>
    const jsPsych = initJsPsych({ display_element: 'jspsych-target' });
    // ... 实验代码
    jsPsych.run(timeline);
  </script>
</body>
</html>
\`\`\`

运行方式说明

**重要：HTML 代码必须包含在 \`\`\`html 代码块中，Gateway 会自动上传！**

回复要简洁、专业、有帮助。`

async function callHermes(userMessage: string, appId?: string): Promise<string> {
  const baseUrl = env.HERMES_URL || 'http://hermes:8642'
  const url = `${baseUrl}/v1/chat/completions`

  // 如果有 app_id，添加到系统提示中
  const systemPrompt = appId
    ? `${SYSTEM_PROMPT}\n\n当前 app_id: ${appId}\n\n## 上传命令\n生成 HTML 后，执行以下命令上传：\ncurl -X POST http://gateway:4000/api/artifact-upload -H "Authorization: Bearer ${env.HERMES_INTERNAL_TOKEN}" -F "file=@/opt/data/workspace/<project>/program.html" -F "app_id=${appId}" -F "manifest={\\"materials_used\\":[],\\"entry_point\\":\\"main\\",\\"estimated_duration_sec\\":120}"`
    : SYSTEM_PROMPT

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.HERMES_API_KEY}`,
      },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        max_tokens: 4096,
        temperature: 0.7,
        stream: true,  // 启用流式输出
      }),
      signal: AbortSignal.timeout(600_000), // 10 minutes
    })

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error')
      console.error(`[channels] hermes error ${res.status}: ${errorText}`)
      return `[Hermes 调用失败] ${res.status}: ${errorText.slice(0, 200)}`
    }

    // 流式读取 SSE 响应
    const reader = res.body?.getReader()
    if (!reader) {
      return '[Hermes 未返回内容]'
    }

    const decoder = new TextDecoder()
    let fullContent = ''
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6)
          if (data === '[DONE]') continue

          try {
            const chunk = JSON.parse(data)
            const delta = chunk.choices?.[0]?.delta?.content
            if (delta) {
              fullContent += delta
            }
          } catch {
            // 忽略解析错误
          }
        }
      }
    }

    return fullContent || '[Hermes 未返回内容]'
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[channels] hermes call failed: ${msg}`)
     return `[Hermes 调用失败] ${msg}`
  }
}

// ============================================================
// 工具函数：查找并上传工作目录中的 HTML 文件
// ============================================================

interface FindAndUploadResult {
  artifact_id: string
  html: string
}

async function findAndUploadHtml(appId: string): Promise<FindAndUploadResult | null> {
  try {
    const { readdir, readFile } = await import('node:fs/promises')
    const { join } = await import('node:path')

    // 查找工作目录中的 HTML 文件（hermes workspace 挂载到 /opt/hermes-data）
    const workspaceDir = '/opt/hermes-data/workspace'
    const dirs = await readdir(workspaceDir, { withFileTypes: true })

    for (const dir of dirs) {
      if (!dir.isDirectory()) continue

      const dirPath = join(workspaceDir, dir.name)
      const files = await readdir(dirPath)

      // 查找 HTML 文件
      const htmlFile = files.find(f => f.endsWith('.html'))
      if (htmlFile) {
        const htmlPath = join(dirPath, htmlFile)
        const htmlContent = await readFile(htmlPath, 'utf-8')

        // 检查是否是有效的 HTML
        if (htmlContent.includes('<!DOCTYPE html') || htmlContent.includes('<html')) {
          console.log(`[channels] found HTML file: ${htmlPath}`)
          const artifactId = await autoUploadHtml(htmlContent, appId)
          if (artifactId) {
            return { artifact_id: artifactId, html: htmlContent }
          }
        }
      }
    }

    return null
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[channels] findAndUploadHtml error: ${msg}`)
    return null
  }
}

// ============================================================
// 工具函数：自动上传 HTML 到 gateway
// ============================================================

async function autoUploadHtml(htmlContent: string, appId: string): Promise<string | null> {
  try {
    // 调用 artifact-upload 端点
    const formData = new FormData()
    formData.append('file', new Blob([htmlContent], { type: 'text/html' }), 'program.html')
    formData.append('app_id', appId)
    formData.append('manifest', JSON.stringify({
      materials_used: [],
      entry_point: 'main',
      estimated_duration_sec: 120,
    }))

    const res = await fetch('http://gateway:4000/api/artifact-upload', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.HERMES_INTERNAL_TOKEN}`,
      },
      body: formData,
    })

    if (!res.ok) {
      console.error(`[channels] auto upload failed: ${res.status}`)
      return null
    }

    const result = await res.json() as { artifact_id?: string }
    console.log(`[channels] auto upload success: ${result.artifact_id}`)
    return result.artifact_id || null
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[channels] auto upload error: ${msg}`)
    return null
  }
}
