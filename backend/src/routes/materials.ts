/**
 * 路由：project materials CRUD（受 requireUser 保护）
 * 挂载点：/api/projects/:id/materials
 *
 * 契约（v0.3.0+ → v0.3.2 BYTEA 改造）：
 * - GET    /                                  -> 200 { materials: Material[] }
 * - POST   /                                  -> 201 { material: Material }
 *   multipart/form-data: file (required) + name (required) + kind (required)
 *   - kind in {'text','image','audio','video','json'}
 *   - text/json: file 字节 -> materials.data BYTEA + content_type + size_bytes
 *   - image/audio/video: 同样 data BYTEA + content_type + size_bytes
 *   - **v0.3.2-pre-beta B4 修复**：所有 kind 都走 BYTEA（不再落盘到 UPLOAD_DIR）
 * - GET    /:mid                              -> 200 { material: Material, content?: string }
 *   - text/json: text 走 content TEXT（从 data 解码）；其他不带 content
 * - GET    /:mid/file                         -> 200 <binary stream> + Content-Type
 *   - 任何 kind 都有效
 * - DELETE /:mid                              -> 204
 *
 * 鉴权：
 * - 必须 requireUser 通过
 * - 跨 project 访问：projects 不存在 OR 当前 user 不是 owner -> 一律 404（防枚举）
 *
 * 安全约束（AGENTS.md）：
 * - **不**再写 host 磁盘（v0.3.2 data-in-db 架构定型；见 ARCHITECTURE.md §2.1）
 * - file size / mime type 在 server 端校验，不信 client
 * - 删除走 ON DELETE CASCADE（projects.ts 删 project 时带走 materials）
 */

import { Hono } from 'hono'
import multer from 'multer'

import { pool } from '../db.js'
import { env } from '../env.js'
import { requireUser, getUser } from '../middleware/auth.js'
import { multerSingle, getMulter, type MulterFile } from '../middleware/multer-bridge.js'
import type { MaterialRow, ProjectRow } from '../db.js'

export const materialsRoute = new Hono()

// 全部受保护
materialsRoute.use('*', requireUser)

const VALID_KINDS = ['text', 'image', 'audio', 'video', 'json'] as const
type ValidKind = (typeof VALID_KINDS)[number]

const NAME_MAX = 200

// ---------- 通用：UUID 校验 ----------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

// ============================================================
// 工具：校验当前 user 对 project 的 owner 关系
//   返回 null = 通过；返回 Response = 失败 404，防枚举
// ============================================================
async function assertProjectOwner(
  projectId: string,
  userId: string,
): Promise<null | Response> {
  if (!isUuid(projectId)) {
    return c4xx(400, 'Bad Request', 'project id must be a UUID')
  }
  const r = await pool.query<{ owner_id: string }>(
    `SELECT owner_id FROM projects WHERE id = $1`,
    [projectId],
  )
  if (r.rowCount === 0) {
    return c4xx(404, 'Not Found', 'project not found')
  }
  if (r.rows[0]?.owner_id !== userId) {
    return c4xx(404, 'Not Found', 'project not found')
  }
  return null
}

function c4xx(status: number, error: string, message: string): Response {
  return new Response(JSON.stringify({ error, message }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

// ============================================================
// 工具：mimetype 与 kind 校验
// ============================================================
function isMimeAllowedForKind(kind: ValidKind, mime: string): boolean {
  if (kind === 'text') {
    return (
      mime === 'text/plain' ||
      mime === 'text/markdown' ||
      mime === 'text/html' ||
      mime === 'text/csv' ||
      mime.startsWith('text/')
    )
  }
  if (kind === 'image') return mime.startsWith('image/')
  if (kind === 'audio') return mime.startsWith('audio/')
  if (kind === 'video') return mime.startsWith('video/')
  if (kind === 'json') {
    return mime === 'application/json' || mime === 'text/json' || mime === ''
  }
  return false
}

// ============================================================
// 工具：multer memoryStorage —— 缓冲留在内存，不落盘
//   v0.3.2-pre-beta B4 改造：data BYTEA 走 DB，dev/prod 都不再依赖 host 磁盘
//   multer memoryStorage 默认 1MB 单文件上限，靠 limits.fileSize 调上限
// ============================================================
const memoryStorage = multer.memoryStorage()

// ============================================================
// 工具：row -> API DTO
// ============================================================
function toDto(row: MaterialRow): {
  id: string
  project_id: string
  kind: ValidKind
  name: string
  has_content: boolean
  has_file: boolean
  meta: Record<string, unknown>
  created_at: string
} {
  return {
    id: row.id,
    project_id: row.project_id,
    kind: row.kind as ValidKind,
    name: row.name,
    // v0.3.2+：materials.content 仍兼容老数据（v0.3.1- 用 file_path），新数据走 data BYTEA
    // 是否有"内容"用 data 是否非 null 判
    has_content: row.data !== null || row.content !== null,
    has_file: row.data !== null || row.file_path !== null,
    meta: row.meta,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  }
}

// 安全取 path param
function projectIdOrThrow(c: import('hono').Context): string {
  const id = c.req.param('id')
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[materials] :id path param missing')
  }
  return id
}

function midOrThrow(c: import('hono').Context, name: string): string {
  const v = c.req.param(name)
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`[materials] :${name} path param missing`)
  }
  return v
}

function userIdOrThrow(c: import('hono').Context): string {
  const u = getUser(c)
  const id: string = u.id
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('[materials] user id missing or empty in context')
  }
  return id
}

// ============================================================
// GET / — 列出当前 project 下的 materials
// ============================================================
materialsRoute.get('/', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const blocked = await assertProjectOwner(projectId, userId)
  if (blocked) return blocked

  const result = await pool.query<MaterialRow>(
    `SELECT id, project_id, kind, name, content, file_path, content_type, data, size_bytes, meta, created_at
     FROM materials
     WHERE project_id = $1
     ORDER BY created_at DESC`,
    [projectId],
  )
  return c.json({ materials: result.rows.map(toDto) }, 200)
})

// ============================================================
// POST / — 上传一个 material
//   multipart/form-data: file (required) + name (required) + kind (required)
//   v0.3.2-pre-beta B4 修复：data BYTEA 存 DB，image/audio/video 不再落盘
// ============================================================
materialsRoute.post(
  '/',
  multerSingle('file', memoryStorage, { maxBytes: env.UPLOAD_MAX_BYTES }),
  async (c) => {
    const userId = userIdOrThrow(c)
    const projectId = projectIdOrThrow(c)
    const blocked = await assertProjectOwner(projectId, userId)
    if (blocked) return blocked

    // ---------- 1) 解析 multer 结果 ----------
    const { file, body } = getMulter(c)
    if (!file) {
      return c.json(
        { error: 'Bad Request', message: 'multipart field "file" is required' },
        400,
      )
    }

    // ---------- 2) 校验 form 字段 ----------
    const nameRaw = typeof body?.['name'] === 'string' ? body['name'].trim() : ''
    const kindRaw = typeof body?.['kind'] === 'string' ? body['kind'].trim() : ''

    if (!nameRaw) {
      return c.json({ error: 'Bad Request', message: 'name is required' }, 400)
    }
    if (nameRaw.length > NAME_MAX) {
      return c.json(
        { error: 'Bad Request', message: `name too long (max ${NAME_MAX})` },
        400,
      )
    }
    if (!VALID_KINDS.includes(kindRaw as ValidKind)) {
      return c.json(
        {
          error: 'Bad Request',
          message: `kind must be one of: ${VALID_KINDS.join(', ')}`,
        },
        400,
      )
    }
    const kind = kindRaw as ValidKind

    if (!isMimeAllowedForKind(kind, file.mimetype)) {
      return c.json(
        {
          error: 'Bad Request',
          message: `mimetype '${file.mimetype}' is not allowed for kind '${kind}'`,
        },
        400,
      )
    }

    // ---------- 3) 准备 BYTEA payload ----------
    // memoryStorage 把文件 bytes 放到 file.buffer
    const buf = file.buffer
    if (!buf || buf.length === 0) {
      return c.json({ error: 'Bad Request', message: 'file is empty' }, 400)
    }

    // text / json：先校验可解码，失败 400
    if (kind === 'text') {
      try {
        // 仅校验 UTF-8 合法；不限制内容（utf-8 字符串）
        buf.toString('utf-8')
      } catch {
        return c.json(
          { error: 'Bad Request', message: 'text file is not valid UTF-8' },
          400,
        )
      }
    } else if (kind === 'json') {
      try {
        JSON.parse(buf.toString('utf-8'))
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return c.json(
          { error: 'Bad Request', message: `cannot parse json: ${truncate(msg, 200)}` },
          400,
        )
      }
    }

    // ---------- 4) 插 DB（data BYTEA + content_type + size_bytes） ----------
    try {
      const result = await pool.query<MaterialRow>(
        `INSERT INTO materials (project_id, kind, name, content, file_path, content_type, data, size_bytes, meta)
         VALUES ($1, $2, $3, NULL, NULL, $4, $5, $6, '{}'::jsonb)
         RETURNING id, project_id, kind, name, content, file_path, content_type, data, size_bytes, meta, created_at`,
        [projectId, kind, nameRaw, file.mimetype || null, buf, buf.length],
      )
      if (result.rowCount !== 1 || !result.rows[0]) {
        return c.json(
          { error: 'Internal Server Error', message: 'material insert returned no row' },
          500,
        )
      }
      return c.json({ material: toDto(result.rows[0]) }, 201)
    } catch (err) {
      throw err
    }
  },
)

// ============================================================
// GET /:mid — 取单个 material
//   - text: 返 material + content TEXT（从 BYTEA 解码）
//   - json: 返 material + content（JSON.parse 后的对象）—— 不行就返 raw 字符串
//   - 其他: 返 material（不带 content）
// ============================================================
materialsRoute.get('/:mid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const mid = midOrThrow(c, 'mid')

  const blocked = await assertProjectOwner(projectId, userId)
  if (blocked) return blocked

  if (!isUuid(mid)) {
    return c.json({ error: 'Bad Request', message: 'mid must be a UUID' }, 400)
  }

  const result = await pool.query<MaterialRow>(
    `SELECT id, project_id, kind, name, content, file_path, content_type, data, size_bytes, meta, created_at
     FROM materials
     WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  const m = result.rows[0]
  if (!m) {
    return c.json({ error: 'Not Found', message: 'material not found' }, 404)
  }
  const dto = toDto(m)
  const resp: Record<string, unknown> = { material: dto }
  if (m.kind === 'text') {
    if (m.data) {
      resp['content'] = m.data.toString('utf-8')
    } else if (m.content !== null) {
      resp['content'] = m.content
    }
  } else if (m.kind === 'json') {
    if (m.data) {
      try {
        resp['content'] = JSON.parse(m.data.toString('utf-8')) as unknown
      } catch {
        resp['content'] = m.data.toString('utf-8')
      }
    } else if (m.content !== null) {
      try {
        resp['content'] = JSON.parse(m.content) as unknown
      } catch {
        resp['content'] = m.content
      }
    }
  }
  return c.json(resp, 200)
})

// ============================================================
// GET /:mid/file — 取原始字节
//   v0.3.2-pre-beta B4 修复：直接从 data BYTEA 读，不再走磁盘
// ============================================================
materialsRoute.get('/:mid/file', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const mid = midOrThrow(c, 'mid')

  const blocked = await assertProjectOwner(projectId, userId)
  if (blocked) return blocked

  if (!isUuid(mid)) {
    return c.json({ error: 'Bad Request', message: 'mid must be a UUID' }, 400)
  }

  const result = await pool.query<MaterialRow>(
    `SELECT id, project_id, kind, name, content, file_path, content_type, data, size_bytes, meta, created_at
     FROM materials
     WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  const m = result.rows[0]
  if (!m) {
    return c.json({ error: 'Not Found', message: 'material not found' }, 404)
  }

  // 优先走 BYTEA；老数据（v0.3.1- 用 file_path）兜底
  if (m.data) {
    const contentType = m.content_type ?? 'application/octet-stream'
    // Buffer 转 ArrayBuffer 喂给 Response（TS BodyInit 类型收 ArrayBuffer）
    const ab = new ArrayBuffer(m.data.byteLength)
    new Uint8Array(ab).set(m.data)
    return new Response(ab, {
      status: 200,
      headers: {
        'content-type': contentType,
        'content-length': String(m.data.length),
        'cache-control': 'private, max-age=60',
      },
    })
  }
  if (m.file_path) {
    // 兼容老数据（v0.3.1- 落盘）；m.data 为 null 但 file_path 还在
    // 不读取磁盘（dev 容器可能没这文件了），返 410 Gone 提示
    return c.json(
      {
        error: 'Gone',
        message: 'this material uses legacy file storage (v0.3.1-); re-upload to migrate to BYTEA',
      },
      410,
    )
  }
  return c.json(
    { error: 'Bad Request', message: 'this material has no binary content' },
    400,
  )
})

// ============================================================
// DELETE /:mid — 删一个 material（行）
// ============================================================
materialsRoute.delete('/:mid', async (c) => {
  const userId = userIdOrThrow(c)
  const projectId = projectIdOrThrow(c)
  const mid = midOrThrow(c, 'mid')

  const blocked = await assertProjectOwner(projectId, userId)
  if (blocked) return blocked

  if (!isUuid(mid)) {
    return c.json({ error: 'Bad Request', message: 'mid must be a UUID' }, 400)
  }

  const del = await pool.query(
    `DELETE FROM materials WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  if (del.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'material not found' }, 404)
  }

  return c.body(null, 204)
})

// ============================================================
// 工具
// ============================================================
function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`
}
