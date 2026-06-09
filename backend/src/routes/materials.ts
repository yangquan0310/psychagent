/**
 * 路由：project materials CRUD（受 requireUser 保护）
 * 挂载点：/api/projects/:id/materials
 *
 * 契约（v0.3.0+）：
 * - GET    /                                  -> 200 { materials: Material[] }
 * - POST   /                                  -> 201 { material: Material }
 *   multipart/form-data: file (required) + name (required) + kind (required)
 *   - kind in {'text','image','audio','video','json'}
 *   - text/json: file content -> materials.content（不落盘）
 *   - image/audio/video: file 落盘到 env.UPLOAD_DIR，存 file_path
 * - GET    /:mid                              -> 200 { material: Material, content?: string }
 *   - text/json: content 直接返回
 *   - image/audio/video: content 字段不返回（用 /:mid/file 拿原始字节）
 * - GET    /:mid/file                         -> 200 <binary stream> + Content-Type
 *   - 只对 image/audio/video 有效
 * - DELETE /:mid                              -> 204
 *
 * 鉴权：
 * - 必须 requireUser 通过
 * - 跨 project 访问：projects 不存在 OR 当前 user 不是 owner -> 一律 404（防枚举）
 *
 * 安全约束（AGENTS.md）：
 * - 上传目录不暴露 git 路径（dev 走命名卷 materials-uploads，prod 走 PVC）
 * - file size / mime type 在 server 端校验，不信 client
 * - 删除走 ON DELETE CASCADE（projects.ts 删 project 时带走 materials）
 *   —— 单 material 删除只删自己行 + 关联磁盘文件
 */

import { Hono } from 'hono'
import { createReadStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import multer from 'multer'
import { Readable } from 'node:stream'

import { pool } from '../db.js'
import { env } from '../env.js'
import { requireUser, getUser } from '../middleware/auth.js'
import { multerSingle, getMulter } from '../middleware/multer-bridge.js'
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
// 工具：磁盘存储 —— 文件名 = `<uuid>.<ext>`
//   UUID 在 multer 保存前生成（用 randomUUID）
//   扩展名取原文件名最后一段 .xxx
// ============================================================
function buildDiskStorage(): multer.StorageEngine {
  return multer.diskStorage({
    destination: async (_req, _file, cb) => {
      try {
        await mkdir(env.UPLOAD_DIR, { recursive: true })
        cb(null, env.UPLOAD_DIR)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        cb(new Error(`[materials] cannot ensure upload dir: ${msg}`), env.UPLOAD_DIR)
      }
    },
    filename: (_req, file, cb) => {
      const id = randomUUID()
      const original = file.originalname ?? ''
      const dotIdx = original.lastIndexOf('.')
      const ext = dotIdx > 0 ? original.slice(dotIdx) : ''
      cb(null, `${id}${ext}`)
    },
  })
}

// 缓存一个 storage 实例（diskStorage 每次构造都重设 destination，但 multer 内部不会重复 mkdir）
const diskStorage = buildDiskStorage()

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
    has_content: row.content !== null,
    has_file: row.file_path !== null,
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

function safeUnlink(target: string): Promise<void> {
  return rm(target, { force: true }).catch(() => {
    /* ignore */
  })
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
    `SELECT id, project_id, kind, name, content, file_path, meta, created_at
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
// ============================================================
materialsRoute.post(
  '/',
  multerSingle('file', diskStorage, { maxBytes: env.UPLOAD_MAX_BYTES }),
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
      await safeUnlink(file.path)
      return c.json({ error: 'Bad Request', message: 'name is required' }, 400)
    }
    if (nameRaw.length > NAME_MAX) {
      await safeUnlink(file.path)
      return c.json(
        { error: 'Bad Request', message: `name too long (max ${NAME_MAX})` },
        400,
      )
    }
    if (!VALID_KINDS.includes(kindRaw as ValidKind)) {
      await safeUnlink(file.path)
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
      await safeUnlink(file.path)
      return c.json(
        {
          error: 'Bad Request',
          message: `mimetype '${file.mimetype}' is not allowed for kind '${kind}'`,
        },
        400,
      )
    }

    // ---------- 3) 决定存储策略 ----------
    // text / json: 把 buffer 存到 content 列，删除磁盘文件
    // image / audio / video: 保留 file_path
    let contentToStore: string | null = null
    let filePathToStore: string | null = null

    if (kind === 'text' || kind === 'json') {
      try {
        const buf = await readFileToBuffer(file.path)
        // text: utf-8 字符串；json: 校验后存
        if (kind === 'text') {
          contentToStore = buf.toString('utf-8')
          await safeUnlink(file.path)
        } else {
          const json = JSON.parse(buf.toString('utf-8')) as unknown
          contentToStore = JSON.stringify(json)
          await safeUnlink(file.path)
        }
      } catch (err) {
        await safeUnlink(file.path)
        const msg = err instanceof Error ? err.message : String(err)
        return c.json(
          { error: 'Bad Request', message: `cannot parse ${kind} content: ${truncate(msg, 200)}` },
          400,
        )
      }
    } else {
      // image / audio / video：保留磁盘文件
      filePathToStore = file.path
    }

    // ---------- 4) 插 DB ----------
    try {
      const result = await pool.query<MaterialRow>(
        `INSERT INTO materials (project_id, kind, name, content, file_path, meta)
         VALUES ($1, $2, $3, $4, $5, '{}'::jsonb)
         RETURNING id, project_id, kind, name, content, file_path, meta, created_at`,
        [projectId, kind, nameRaw, contentToStore, filePathToStore],
      )
      if (result.rowCount !== 1 || !result.rows[0]) {
        await safeUnlink(filePathToStore ?? file.path)
        return c.json(
          { error: 'Internal Server Error', message: 'material insert returned no row' },
          500,
        )
      }
      return c.json({ material: toDto(result.rows[0]) }, 201)
    } catch (err) {
      await safeUnlink(filePathToStore ?? file.path)
      throw err
    }
  },
)

// ============================================================
// GET /:mid — 取单个 material（text/json 带 content）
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
    `SELECT id, project_id, kind, name, content, file_path, meta, created_at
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
  if (m.kind === 'text' || m.kind === 'json') {
    resp['content'] = m.content ?? ''
  }
  return c.json(resp, 200)
})

// ============================================================
// GET /:mid/file — 取原始字节（image/audio/video）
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
    `SELECT id, project_id, kind, name, content, file_path, meta, created_at
     FROM materials
     WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  const m = result.rows[0]
  if (!m) {
    return c.json({ error: 'Not Found', message: 'material not found' }, 404)
  }
  if (!m.file_path) {
    return c.json(
      { error: 'Bad Request', message: 'this material has no file (text/json use /:mid)' },
      400,
    )
  }

  // 安全：file_path 必须在 env.UPLOAD_DIR 下（防 path traversal 残留）
  const absPath = path.resolve(m.file_path)
  const upDir = path.resolve(env.UPLOAD_DIR)
  if (!absPath.startsWith(upDir + path.sep)) {
    return c.json(
      { error: 'Internal Server Error', message: 'file_path is outside UPLOAD_DIR' },
      500,
    )
  }

  let fileStat
  try {
    fileStat = await stat(absPath)
  } catch {
    return c.json({ error: 'Not Found', message: 'file not on disk' }, 404)
  }

  // 根据扩展名推 Content-Type
  const ext = path.extname(absPath).toLowerCase()
  const mimeByExt: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  }
  const contentType = mimeByExt[ext] ?? 'application/octet-stream'

  // 构建 ReadableStream（Node -> Web ReadableStream）
  const nodeStream = createReadStream(absPath)
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream

  return new Response(webStream, {
    status: 200,
    headers: {
      'content-type': contentType,
      'content-length': String(fileStat.size),
      'cache-control': 'private, max-age=60',
    },
  })
})

// ============================================================
// DELETE /:mid — 删一个 material（行 + 磁盘文件）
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

  // 先取 file_path
  const r = await pool.query<{ file_path: string | null }>(
    `SELECT file_path FROM materials WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  const filePath = r.rows[0]?.file_path ?? null

  // 删行（DB CASCADE 不动，materials 顶层无子表）
  const del = await pool.query(
    `DELETE FROM materials WHERE id = $1 AND project_id = $2`,
    [mid, projectId],
  )
  if (del.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'material not found' }, 404)
  }

  // 删磁盘文件
  if (filePath) {
    await safeUnlink(filePath)
  }

  return c.body(null, 204)
})

// ============================================================
// 工具
// ============================================================
import { readFile } from 'node:fs/promises'

async function readFileToBuffer(p: string): Promise<Buffer> {
  return readFile(p)
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`
}
