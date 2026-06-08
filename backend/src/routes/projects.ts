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
    `SELECT id, owner_id, name, description, status, created_at, updated_at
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
    `INSERT INTO projects (owner_id, name, description, status)
     VALUES ($1, $2, $3, $4)
     RETURNING id, owner_id, name, description, status, created_at, updated_at`,
    [ctx.id, name, description, status],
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
    `SELECT id, owner_id, name, description, status, created_at, updated_at
     FROM projects
     WHERE id = $1`,
    [id],
  )
  const project = result.rows[0]
  if (!project) {
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }
  if (project.owner_id !== ctx.id) {
    return c.json({ error: 'Forbidden', message: 'not the owner of this project' }, 403)
  }
  return c.json({ project }, 200)
})

// ============================================================
// PATCH /:id —— 修改
// ============================================================
interface PatchBody {
  name?: unknown
  description?: unknown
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
     RETURNING id, owner_id, name, description, status, created_at, updated_at
  `

  const result = await pool.query<ProjectRow>(sql, params)
  if (result.rowCount === 0) {
    // 区分 404（不存在或非 owner）和 403（存在但非 owner）
    const check = await pool.query<{ owner_id: string }>(
      `SELECT owner_id FROM projects WHERE id = $1`,
      [id],
    )
    if (check.rowCount === 0) {
      return c.json({ error: 'Not Found', message: 'project not found' }, 404)
    }
    return c.json({ error: 'Forbidden', message: 'not the owner of this project' }, 403)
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

  // 先看是否存在 + 鉴权
  const check = await pool.query<{ owner_id: string }>(
    `SELECT owner_id FROM projects WHERE id = $1`,
    [id],
  )
  if (check.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'project not found' }, 404)
  }
  if (check.rows[0]?.owner_id !== ctx.id) {
    return c.json({ error: 'Forbidden', message: 'not the owner of this project' }, 403)
  }

  await pool.query(`DELETE FROM projects WHERE id = $1`, [id])
  return c.body(null, 204)
})
