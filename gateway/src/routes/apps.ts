/**
 * 路由：apps（v0.3.2+）
 *
 * 契约：
 *   - POST   /api/projects/:pid/apps              body: { name }      → 201 { app }
 *   - GET    /api/projects/:pid/apps              → 200 { apps: AppRow[] }
 *   - GET    /api/apps/:id                        → 200 { app, current_version }
 *   - PATCH  /api/apps/:id                        body: { name?, status? } → 200 { app }
 *   - POST   /api/apps/:id/publish                body: { program_js?, program_html?, manifest, source_chat_id?, program_assets? } → 201 { version, created }
 *
 * 鉴权：必须 requireUser 通过；非 project owner 一律 404（防枚举）
 *
 * v0.3.2 关键改动：
 *   - publish 走 services/appVersionService.ts 写 program_html TEXT（不再走文件系统）
 *   - 同 hash 去重，避免同一次 publish 写多个版本
 *   - 发布同时设 apps.current_version_id（DEFERRABLE 解决循环引用）
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import { publishVersion } from '../services/appVersionService.js'
import type { AppRow, AppVersionRow, ProjectRow } from '../db.js'

export const appsRoute = new Hono()

// 全部受保护
appsRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  if (!u) throw new Error('unauthorized')
  return u.id
}

function appToDto(row: AppRow) {
  return {
    id: row.id,
    project_id: row.project_id,
    name: row.name,
    current_version_id: row.current_version_id,
    status: row.status,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

function versionToDto(row: AppVersionRow) {
  return {
    id: row.id,
    app_id: row.app_id,
    version: row.version,
    program_hash: row.program_hash,
    program_size_bytes: row.program_size_bytes,
    program_assets: row.program_assets,
    manifest: row.manifest,
    source_chat_id: row.source_chat_id,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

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
    `SELECT id, owner_id, name, description, status, consent_text, created_at, updated_at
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
  if (r.rows[0].owner_id !== userId) {
    // 防枚举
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

async function assertAppInProject(
  appId: string,
  userId: string,
): Promise<{ ok: true; project: ProjectRow; app: AppRow } | { ok: false; response: Response }> {
  if (!isUuid(appId)) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Bad Request', message: 'app id must be a UUID' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  const r = await pool.query<AppRow & { owner_id: string }>(
    `SELECT a.id, a.project_id, a.name, a.current_version_id, a.status, a.created_at,
            p.owner_id
     FROM apps a
     JOIN projects p ON p.id = a.project_id
     WHERE a.id = $1`,
    [appId],
  )
  if (r.rowCount === 0 || !r.rows[0]) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Not Found', message: 'app not found' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  const a = r.rows[0]
  if (a.owner_id !== userId) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'Not Found', message: 'app not found' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    }
  }
  // 拆出 AppRow 形状
  const { owner_id: _oid, ...app } = a
  return { ok: true, project: { id: a.project_id, owner_id: a.owner_id } as ProjectRow, app }
}

// ============================================================
// POST /api/projects/:pid/apps —— 新建 app
// ============================================================
interface CreateAppBody {
  name?: unknown
}

const APP_NAME_MAX = 100

appsRoute.post('/projects/:pid/apps', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = c.req.param('pid')

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  let body: CreateAppBody
  try {
    body = (await c.req.json()) as CreateAppBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }
  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    return c.json({ error: 'Bad Request', message: 'name is required' }, 400)
  }
  const name = body.name.trim()
  if (name.length > APP_NAME_MAX) {
    return c.json(
      { error: 'Bad Request', message: `name too long (max ${APP_NAME_MAX})` },
      400,
    )
  }

  const r = await pool.query<AppRow>(
    `INSERT INTO apps (project_id, name, status)
     VALUES ($1, $2, 'draft')
     RETURNING id, project_id, name, current_version_id, status, created_at`,
    [projectId, name],
  )
  if (r.rowCount !== 1 || !r.rows[0]) {
    return c.json({ error: 'Internal Server Error', message: 'app insert returned no row' }, 500)
  }
  return c.json({ app: appToDto(r.rows[0]) }, 201)
})

// ============================================================
// GET /api/projects/:pid/apps —— 列出 project 下所有 apps
// ============================================================
appsRoute.get('/projects/:pid/apps', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = c.req.param('pid')

  const check = await assertProjectOwner(projectId, userId)
  if (!check.ok) return check.response

  const r = await pool.query<AppRow>(
    `SELECT id, project_id, name, current_version_id, status, created_at
     FROM apps WHERE project_id = $1 ORDER BY created_at DESC`,
    [projectId],
  )
  return c.json({ apps: r.rows.map(appToDto) }, 200)
})

// ============================================================
// GET /api/apps/:id —— 取 app + current_version
// ============================================================
appsRoute.get('/apps/:id', async (c) => {
  const userId = userIdOrThrow(c)
  const appId = c.req.param('id')

  const check = await assertAppInProject(appId, userId)
  if (!check.ok) return check.response

  let currentVersion: AppVersionRow | null = null
  if (check.app.current_version_id) {
    const vRes = await pool.query<AppVersionRow>(
      `SELECT id, app_id, version, program_js, program_html, program_hash,
              program_size_bytes, program_assets, manifest, source_chat_id, created_at
       FROM app_versions WHERE id = $1`,
      [check.app.current_version_id],
    )
    currentVersion = vRes.rows[0] ?? null
  }

  return c.json(
    {
      app: appToDto(check.app),
      current_version: currentVersion ? versionToDto(currentVersion) : null,
    },
    200,
  )
})

// ============================================================
// POST /api/apps/:id/publish —— 发布一个新版本
// ============================================================
interface PublishBody {
  program_js?: unknown
  program_html?: unknown
  manifest?: unknown
  source_chat_id?: unknown
  program_assets?: unknown
}

appsRoute.post('/apps/:id/publish', async (c) => {
  const userId = userIdOrThrow(c)
  const appId = c.req.param('id')

  const check = await assertAppInProject(appId, userId)
  if (!check.ok) return check.response

  let body: PublishBody
  try {
    body = (await c.req.json()) as PublishBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  // 校验
  if (body.manifest === null || typeof body.manifest !== 'object' || Array.isArray(body.manifest)) {
    return c.json({ error: 'Bad Request', message: 'manifest must be an object' }, 400)
  }
  const manifest = body.manifest as Record<string, unknown>
  const programJs = typeof body.program_js === 'string' ? body.program_js : null
  const programHtml = typeof body.program_html === 'string' ? body.program_html : null
  const sourceChatId = typeof body.source_chat_id === 'string' ? body.source_chat_id : null
  const programAssets = body.program_assets && typeof body.program_assets === 'object'
    ? (body.program_assets as Record<string, unknown>)
    : null

  if (!programJs && !programHtml) {
    return c.json(
      { error: 'Bad Request', message: 'program_js or program_html is required' },
      400,
    )
  }

  // 校验 source_chat_id（如果给了）必须 UUID 且属于这个 project
  if (sourceChatId) {
    if (!isUuid(sourceChatId)) {
      return c.json(
        { error: 'Bad Request', message: 'source_chat_id must be a UUID' },
        400,
      )
    }
    const sessRes = await pool.query<{ project_id: string }>(
      `SELECT project_id FROM chat_sessions WHERE id = $1`,
      [sourceChatId],
    )
    if (sessRes.rowCount === 0 || sessRes.rows[0]?.project_id !== check.app.project_id) {
      return c.json(
        { error: 'Bad Request', message: 'source_chat_id does not belong to this project' },
        400,
      )
    }
  }

  try {
    const result = await publishVersion({
      appId,
      programJs,
      programHtml,
      manifest,
      sourceChatId,
      programAssets,
    })
    return c.json(
      {
        version: versionToDto(result.version),
        created: result.created,
      },
      result.created ? 201 : 200,
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[apps/publish] failed:', msg)
    // 用户可修复的校验失败 → 400（带原因），让 hermes / 前端能针对性修复
    if (msg.includes('too large') || msg.includes('not runnable')) {
      return c.json({ error: 'Bad Request', message: msg }, 400)
    }
    return c.json({ error: 'Internal Server Error', message: 'publish failed' }, 500)
  }
})

// ============================================================
// PATCH /api/apps/:id —— 改 app 字段（name / status）
//   body: { name?, status? }
//   status 校验：'draft' | 'published' | 'archived'
// ============================================================
interface PatchAppBody {
  name?: unknown
  status?: unknown
}

const APP_VALID_STATUS = ['draft', 'published', 'archived'] as const

appsRoute.patch('/apps/:id', async (c) => {
  const userId = userIdOrThrow(c)
  const appId = c.req.param('id')

  const check = await assertAppInProject(appId, userId)
  if (!check.ok) return check.response

  let body: PatchAppBody
  try {
    body = (await c.req.json()) as PatchAppBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  const sets: string[] = []
  const params: unknown[] = []

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return c.json({ error: 'Bad Request', message: 'name must be non-empty string' }, 400)
    }
    const name = body.name.trim()
    if (name.length > 100) {
      return c.json({ error: 'Bad Request', message: 'name too long (max 100)' }, 400)
    }
    params.push(name)
    sets.push(`name = $${params.length}`)
  }

  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !APP_VALID_STATUS.includes(body.status as typeof APP_VALID_STATUS[number])) {
      return c.json(
        { error: 'Bad Request', message: `status must be one of: ${APP_VALID_STATUS.join(', ')}` },
        400,
      )
    }
    // 校验：要 published 必须有 current_version_id
    if (body.status === 'published' && !check.app.current_version_id) {
      return c.json(
        { error: 'Bad Request', message: 'cannot publish app without any version (call POST /publish first)' },
        400,
      )
    }
    params.push(body.status)
    sets.push(`status = $${params.length}`)
  }

  if (sets.length === 0) {
    return c.json({ error: 'Bad Request', message: 'no fields to update' }, 400)
  }

  params.push(appId)
  const r = await pool.query<AppRow>(
    `UPDATE apps SET ${sets.join(', ')} WHERE id = $${params.length}
     RETURNING id, project_id, name, current_version_id, status, created_at`,
    params,
  )
  if (r.rowCount !== 1 || !r.rows[0]) {
    return c.json({ error: 'Internal Server Error', message: 'app update returned no row' }, 500)
  }
  return c.json({ app: appToDto(r.rows[0]) }, 200)
})
