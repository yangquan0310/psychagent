/**
 * 路由：app versions（v0.3.2+）
 *
 * 契约：
 *   - GET /api/app-versions/:id/program     → 200 { program_html, manifest, ... } | text/html
 *     返回 program_html 字符串 + 元数据
 *     用于 sandbox iframe 渲染（前端走 IframeSandbox / PreviewSandbox）
 *
 *   - GET /api/app-versions/:id             → 200 { version: AppVersionRow }
 *     返回 version 元数据（不含 program_html 体积大，按需走 /program 端点）
 *
 * 鉴权：
 *   - GET /program：项目 owner / 任意已登录用户（被试进入实验时拉程序）
 *   - GET /       ：项目 owner（管理视角）
 *
 * 数据源：app_versions 表（v0.3.2 起走 program_html TEXT，不再走文件系统）
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import { requireUser, getUser } from '../middleware/auth.js'
import type { AppVersionRow, AppRow, ProjectRow } from '../db.js'

export const appVersionsRoute = new Hono()

// 全部受保护
appVersionsRoute.use('*', requireUser)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  if (!u) throw new Error('unauthorized')
  return u.id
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

/** 校验当前用户对 app version 有读权限（v0.3.2+ 公开读 published）
 *
 * 规则：
 *   - owner 任何状态可读
 *   - 非 owner 仅当 app.status='published' AND project.status='published' 时可读
 *   - 都不满足 → 404（防泄漏：draft/archived 不暴露给非 owner）
 */
async function assertCanReadVersion(
  versionId: string,
  userId: string,
): Promise<{ ok: true; project: ProjectRow; app: AppRow; version: AppVersionRow } | { ok: false; status: number; message: string }> {
  if (!isUuid(versionId)) {
    return { ok: false, status: 400, message: 'version id must be a UUID' }
  }

  const vRes = await pool.query<AppVersionRow & { app_project_id: string; app_project_owner_id: string; app_status: string; project_status: string }>(
    `SELECT v.id, v.app_id, v.version, v.program_js, v.program_html, v.program_hash,
            v.program_size_bytes, v.program_assets, v.manifest, v.source_chat_id, v.created_at,
            a.project_id AS app_project_id, a.status AS app_status,
            p.owner_id AS app_project_owner_id, p.status AS project_status
     FROM app_versions v
     JOIN apps a ON a.id = v.app_id
     JOIN projects p ON p.id = a.project_id
     WHERE v.id = $1`,
    [versionId],
  )
  if (vRes.rowCount === 0 || !vRes.rows[0]) {
    return { ok: false, status: 404, message: 'app version not found' }
  }
  const v = vRes.rows[0]
  const isOwner = v.app_project_owner_id === userId
  const isPublished = v.app_status === 'published' && v.project_status === 'published'
  if (!isOwner && !isPublished) {
    // 防枚举：draft/archived 状态对非 owner 返 404
    return { ok: false, status: 404, message: 'app version not found' }
  }

  // 拼回 AppRow / ProjectRow 形状
  const appRes = await pool.query<AppRow>(
    `SELECT id, project_id, name, current_version_id, status, created_at FROM apps WHERE id = $1`,
    [v.app_id],
  )
  if (appRes.rowCount === 0 || !appRes.rows[0]) {
    return { ok: false, status: 404, message: 'app not found' }
  }

  const projRes = await pool.query<ProjectRow>(
    `SELECT id, owner_id, name, description, status, consent_text, created_at, updated_at
     FROM projects WHERE id = $1`,
    [v.app_project_id],
  )
  if (projRes.rowCount === 0 || !projRes.rows[0]) {
    return { ok: false, status: 404, message: 'project not found' }
  }

  // 剥离额外字段
  const { app_project_id: _pid, app_project_owner_id: _oid, app_status: _as, project_status: _ps, ...versionRow } = v

  return {
    ok: true,
    project: projRes.rows[0],
    app: appRes.rows[0],
    version: versionRow,
  }
}

// ============================================================
// GET /api/app-versions/:id —— 取 version 元数据（不含 program_html）
// ============================================================
appVersionsRoute.get('/:id', async (c) => {
  const userId = userIdOrThrow(c)
  const vid = c.req.param('id')

  const check = await assertCanReadVersion(vid, userId)
  if (!check.ok) return c.json({ error: check.status === 404 ? 'Not Found' : 'Bad Request', message: check.message }, check.status as 400 | 404)

  return c.json({ version: versionToDto(check.version) }, 200)
})

// ============================================================
// GET /api/app-versions/:id/program —— 取 program_html 完整内容
// ============================================================
appVersionsRoute.get('/:id/program', async (c) => {
  const userId = userIdOrThrow(c)
  const vid = c.req.param('id')

  const check = await assertCanReadVersion(vid, userId)
  if (!check.ok) return c.json({ error: check.status === 404 ? 'Not Found' : 'Bad Request', message: check.message }, check.status as 400 | 404)

  const html = check.version.program_html ?? check.version.program_js
  if (!html) {
    return c.json(
      { error: 'Not Found', message: 'app version has no program content' },
      404,
    )
  }

  // 返 JSON 形态（前端 sandbox 拿到后注入 srcdoc）
  // 不直接返 text/html —— 前端需要走 v3 inline 替换（jsPsych 本地化）
  return c.json(
    {
      version_id: check.version.id,
      app_id: check.version.app_id,
      program_html: html,
      program_hash: check.version.program_hash,
      program_size_bytes: check.version.program_size_bytes,
      program_assets: check.version.program_assets,
      manifest: check.version.manifest,
    },
    200,
  )
})
