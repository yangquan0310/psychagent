/**
 * 路由：projects CRUD（受 requireUser 保护）
 * - GET    /api/projects              列出当前 user 的项目
 * - POST   /api/projects              新建（owner_id = 当前 user.id）
 * - GET    /api/projects/:id          单个（鉴权：owner_id === ctx.id）
 * - PATCH  /api/projects/:id          修改（鉴权：owner_id）
 * - DELETE /api/projects/:id          硬删除（ON DELETE CASCADE 带走 materials/chat_sessions/runs）
 *
 * 业务约束：
 * - name 必填 + trim 后非空
 * - description 可选
 * - consent_text 可选（v0.3.1+：知情同意书正文，前端 ExperimentView 展示）
 * - status 可选（'draft' | 'published' | 'archived'），PATCH 时校验
 * - 删除是硬删除（不返回内容），materials 走 ON DELETE CASCADE
 */

import { Hono } from 'hono'

import { pool } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import type { ProjectRow } from '../db.js'

export const projectsRoute = new Hono()

// 全部受保护
projectsRoute.use('*', requireUser)

const VALID_STATUS = ['draft', 'published', 'archived'] as const
type ValidStatus = (typeof VALID_STATUS)[number]

const NAME_MAX = 200
const DESCRIPTION_MAX = 2000
/**
 * v0.3.1+：知情同意书正文上限
 *  - 比 description (2000) 高一档：同意书通常 1000~5000 字符
 *  - 不存被试勾选状态（勾选走前端 session 状态，不入库，避免把 PII 落库）
 */
const CONSENT_TEXT_MAX = 20_000

// ---------- 通用：UUID 校验 ----------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

// ============================================================
// GET / —— 列出当前 user 的 project
// ============================================================
projectsRoute.get('/', async (c) => {
  const ctx = getUser(c)
  const result = await pool.query<ProjectRow>(
    `SELECT id, owner_id, name, description, status, consent_text, created_at, updated_at
     FROM projects
     WHERE owner_id = $1
     ORDER BY created_at DESC`,
    [ctx.id],
  )
  return c.json({ projects: result.rows }, 200)
})

// ============================================================
// POST / —— 新建
// ============================================================
interface CreateBody {
  name?: unknown
  description?: unknown
  consent_text?: unknown
  status?: unknown
}

projectsRoute.post('/', async (c) => {
  const ctx = getUser(c)

  // ---------- 1) 解析 + 校验 body ----------
  let body: CreateBody
  try {
    body = (await c.req.json()) as CreateBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  if (typeof body.name !== 'string') {
    return c.json({ error: 'Bad Request', message: 'name is required' }, 400)
  }
  const name = body.name.trim()
  if (name.length === 0) {
    return c.json({ error: 'Bad Request', message: 'name must not be empty' }, 400)
  }
  if (name.length > NAME_MAX) {
    return c.json({ error: 'Bad Request', message: `name too long (max ${NAME_MAX})` }, 400)
  }

  let description: string | null = null
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      return c.json(
        { error: 'Bad Request', message: 'description must be a string or null' },
        400,
      )
    }
    if (body.description.length > DESCRIPTION_MAX) {
      return c.json(
        { error: 'Bad Request', message: `description too long (max ${DESCRIPTION_MAX})` },
        400,
      )
    }
    description = body.description
  }

  // v0.3.1+：知情同意书（v0.3.1 阶段前端表单必填，但后端不强制，
  //   允许老 API 不传 consent_text 创建项目，前端用 PATCH 补填）
  let consentText: string | null = null
  if (body.consent_text !== undefined && body.consent_text !== null) {
    if (typeof body.consent_text !== 'string') {
      return c.json(
        { error: 'Bad Request', message: 'consent_text must be a string or null' },
        400,
      )
    }
    if (body.consent_text.length > CONSENT_TEXT_MAX) {
      return c.json(
        { error: 'Bad Request', message: `consent_text too long (max ${CONSENT_TEXT_MAX})` },
        400,
      )
    }
    consentText = body.consent_text
  }

  let status: ValidStatus = 'draft'
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !VALID_STATUS.includes(body.status as ValidStatus)) {
      return c.json(
        { error: 'Bad Request', message: `status must be one of: ${VALID_STATUS.join(', ')}` },
        400,
      )
    }
    status = body.status as ValidStatus
  }

  // ---------- 2) 插 project 行（owner_id = ctx.id） ----------
  const result = await pool.query<ProjectRow>(
    `INSERT INTO projects (owner_id, name, description, consent_text, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, owner_id, name, description, status, consent_text, created_at, updated_at`,
    [ctx.id, name, description, consentText, status],
  )
  if (result.rowCount !== 1 || !result.rows[0]) {
    return c.json(
      { error: 'Internal Server Error', message: 'project insert returned no row' },
      500,
    )
  }
  return c.json({ project: result.rows[0] }, 201)
})

// ============================================================
// GET /:id —— 单个
// ============================================================
projectsRoute.get('/:id', async (c) => {
  const ctx = getUser(c)
  const id = c.req.param('id')
  if (!isUuid(id)) {
    return c.json({ error: 'Bad Request', message: 'id must be a UUID' }, 400)
  }

  const result = await pool.query<ProjectRow>(
    `SELECT id, owner_id, name, description, status, consent_text, created_at, updated_at
     FROM projects
     WHERE id = $1`,
    [id],
  )
  const project = result.rows[0]
  if (!project) {
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }
  // 非 owner 一律 404（防枚举 —— 与 materials/chat 路由一致）
  if (project.owner_id !== ctx.id) {
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }
  return c.json({ project }, 200)
})

// ============================================================
// PATCH /:id —— 修改
// ============================================================
interface PatchBody {
  name?: unknown
  description?: unknown
  consent_text?: unknown
  status?: unknown
}

projectsRoute.patch('/:id', async (c) => {
  const ctx = getUser(c)
  const id = c.req.param('id')
  if (!isUuid(id)) {
    return c.json({ error: 'Bad Request', message: 'id must be a UUID' }, 400)
  }

  let body: PatchBody
  try {
    body = (await c.req.json()) as PatchBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  // 动态拼 SET 子句
  const sets: string[] = []
  const params: unknown[] = []

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') {
      return c.json({ error: 'Bad Request', message: 'name must be a string' }, 400)
    }
    const trimmed = body.name.trim()
    if (trimmed.length === 0) {
      return c.json({ error: 'Bad Request', message: 'name must not be empty' }, 400)
    }
    if (trimmed.length > NAME_MAX) {
      return c.json({ error: 'Bad Request', message: `name too long (max ${NAME_MAX})` }, 400)
    }
    params.push(trimmed)
    sets.push(`name = $${params.length}`)
  }

  if (body.description !== undefined) {
    if (body.description === null) {
      params.push(null)
    } else if (typeof body.description === 'string') {
      if (body.description.length > DESCRIPTION_MAX) {
        return c.json(
          { error: 'Bad Request', message: `description too long (max ${DESCRIPTION_MAX})` },
          400,
        )
      }
      params.push(body.description)
    } else {
      return c.json(
        { error: 'Bad Request', message: 'description must be a string or null' },
        400,
      )
    }
    sets.push(`description = $${params.length}`)
  }

  // v0.3.1+：知情同意书（PATCH 接受 string 或 null —— 显式 null = 清空）
  if (body.consent_text !== undefined) {
    if (body.consent_text === null) {
      params.push(null)
    } else if (typeof body.consent_text === 'string') {
      if (body.consent_text.length > CONSENT_TEXT_MAX) {
        return c.json(
          { error: 'Bad Request', message: `consent_text too long (max ${CONSENT_TEXT_MAX})` },
          400,
        )
      }
      params.push(body.consent_text)
    } else {
      return c.json(
        { error: 'Bad Request', message: 'consent_text must be a string or null' },
        400,
      )
    }
    sets.push(`consent_text = $${params.length}`)
  }

  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !VALID_STATUS.includes(body.status as ValidStatus)) {
      return c.json(
        { error: 'Bad Request', message: `status must be one of: ${VALID_STATUS.join(', ')}` },
        400,
      )
    }
    params.push(body.status)
    sets.push(`status = $${params.length}`)
  }

  if (sets.length === 0) {
    return c.json(
      { error: 'Bad Request', message: 'no updatable fields provided' },
      400,
    )
  }

  // 加 owner_id 到 WHERE，确保鉴权
  params.push(id)
  params.push(ctx.id)
  const sql = `
    UPDATE projects
       SET ${sets.join(', ')}
     WHERE id = $${params.length - 1}
       AND owner_id = $${params.length}
     RETURNING id, owner_id, name, description, status, consent_text, created_at, updated_at
  `

  const result = await pool.query<ProjectRow>(sql, params)
  if (result.rowCount === 0) {
    // 非 owner 一律 404（防枚举 —— 与 GET /:id / materials / chat 保持一致）
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }
  return c.json({ project: result.rows[0] }, 200)
})

// ============================================================
// DELETE /:id —— 硬删除
// ============================================================
projectsRoute.delete('/:id', async (c) => {
  const ctx = getUser(c)
  const id = c.req.param('id')
  if (!isUuid(id)) {
    return c.json({ error: 'Bad Request', message: 'id must be a UUID' }, 400)
  }

  // 用 owner_id 做 WHERE 条件 —— 非 owner 等同于 0 行
  const del = await pool.query(
    `DELETE FROM projects WHERE id = $1 AND owner_id = $2`,
    [id, ctx.id],
  )
  if (del.rowCount === 0) {
    // 不存在 OR 非 owner 一律 404（防枚举）
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }

  return c.body(null, 204)
})
