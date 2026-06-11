/**
 * 路由：project chat（v0.3.4+ 兼容层）
 * 挂载点：/api/projects/:id/chat
 *
 * v0.3.4 Channel 架构变更：
 * - GET /sessions —— 仍支持查 v0.3.x 历史（只读）
 * - POST /sessions —— 410 Gone（使用 /api/projects/:pid/channels）
 * - DELETE /sessions/:sid —— 仍支持删 v0.3.x session
 * - GET /sessions/:sid/messages —— 仍支持查 v0.3.x 历史（只读）
 * - GET /sessions/:sid/messages/:mid —— 仍支持查 v0.3.x 单条消息
 * - POST /sessions/:sid/messages —— 410 Gone（使用 /api/channels/:cid/messages）
 *
 * 鉴权：必须 requireUser 通过；非 project owner 一律 404（防枚举）
 *
 * 安全约束（AGENTS.md）：
 * - 所有 LLM 调用走 hermes（通过 webhook platform）
 * - 不绕过 hermes 直连 ollama
 */

import { Hono } from 'hono'

import { pool } from '../db.js'
import type { ChatSessionRow, ChatMessageRow, ProjectRow } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'

export const chatRoute = new Hono()

// 全部受保护
chatRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

/** 安全地从 Hono context 拿已认证 user id */
function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  const id: string = u.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[chat] user id missing or empty in context')
  }
  return id
}

/** 安全取 :id path param */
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
    channel_id: row.channel_id,
    role: row.role,
    content: row.content,
    attachments: row.attachments ?? [],
    status: row.status,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

// ============================================================
// GET /sessions —— 列出当前 project 下的 chat sessions（只读兼容）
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
// POST /sessions —— 410 Gone（v0.3.4+ 使用 /api/projects/:pid/channels）
// ============================================================
chatRoute.post('/sessions', (c) => {
  return c.json(
    {
      error: 'Gone',
      message: 'use /api/projects/:pid/channels (v0.3.4+)',
    },
    410,
  )
})

// ============================================================
// DELETE /sessions/:sid —— 删 session（级联清 messages）
// ============================================================
chatRoute.delete('/sessions/:sid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const sid = sidOrThrow(c)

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

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // 断 app_versions.source_chat_id 引用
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
// GET /sessions/:sid/messages —— 列消息（只读兼容 v0.3.x 历史）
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

  const sessRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }

  const msgRes = await pool.query<ChatMessageRow>(
    `SELECT id, channel_id, role, content, attachments, status, created_at
     FROM chat_messages
     WHERE channel_id = $1
     ORDER BY created_at ASC`,
    [sid],
  )
  return c.json({ messages: msgRes.rows.map(messageToDto) }, 200)
})

// ============================================================
// GET /sessions/:sid/messages/:mid —— 单条 message（只读兼容 v0.3.x）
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

  const sessRes = await pool.query<{ id: string }>(
    `SELECT id FROM chat_sessions WHERE id = $1 AND project_id = $2`,
    [sid, projectId],
  )
  if (sessRes.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'chat session not found' }, 404)
  }

  const msgRes = await pool.query<ChatMessageRow>(
    `SELECT id, channel_id, role, content, attachments, status, created_at
     FROM chat_messages
     WHERE id = $1 AND channel_id = $2`,
    [mid, sid],
  )
  if (msgRes.rowCount === 0 || !msgRes.rows[0]) {
    return c.json({ error: 'Not Found', message: 'chat message not found' }, 404)
  }

  return c.json({ message: messageToDto(msgRes.rows[0]) }, 200)
})

// ============================================================
// POST /sessions/:sid/messages —— 410 Gone（v0.3.4+ 使用 /api/channels/:cid/messages）
// ============================================================
chatRoute.post('/sessions/:sid/messages', (c) => {
  return c.json(
    {
      error: 'Gone',
      message: 'use /api/channels/:cid/messages (v0.3.4+)',
    },
    410,
  )
})
