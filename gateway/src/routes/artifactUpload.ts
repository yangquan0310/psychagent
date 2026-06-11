/**
 *路由：artifact-upload（v0.3.x+）
 *
 *契约：
 * - POST /api/artifact-upload →201 { artifact_id, version, app_id, program_hash, program_size_bytes, created }
 *
 *用途：让 Hermes Agent 作为 service-to-service 调用方，把生成的 HTML 程序主动上传到 gateway。
 *取代旧的"截断法"——Hermes 不再把整个 HTML塞 chat message content（被截到8KB残缺），
 *而是把完整 HTML 通过 multipart 上传，由 gateway写 app_versions.program_html。
 *
 *鉴权：必须 requireHermes 通过（Bearer HERMES_API_KEY，跟 hermes 容器的 API_SERVER_KEY 同值）。
 *不是 user JWT —— Hermes Agent 不是用户。
 *
 * 与 POST /api/apps/:id/publish 的区别：
 * - publish走 requireUser（人类研究者手动 publish）
 * - artifact-upload走 requireHermes（Hermes Agent 自动 publish）
 * -两者都调同一个 publishVersion() service（去重、校验、落盘逻辑完全一致）
 *
 * Body：multipart/form-data
 * - file:完整 HTML文档（必填）
 * - app_id: UUID（必填）
 * - manifest: JSON字符串（必填）
 * - source_chat_id: UUID（选填，反向关联 chat session）
 * - program_assets: JSON字符串（选填）
 *
 *详细协议：docs/artifact-upload-protocol.md（这是 Hermes训练侧的契约源）
 */

import { Hono } from 'hono'
import multer from 'multer'

import { pool } from '../db.js'
import { env } from '../env.js'
import { requireHermes, getHermes } from '../middleware/authHermes.js'
import { multerSingle, getMulter } from '../middleware/multer-bridge.js'
import { publishVersion } from '../services/appVersionService.js'
import { validateProgramHtml } from '../services/programHtmlValidator.js'
import type { AppRow } from '../db.js'

export const artifactRoute = new Hono()

// 注意：requireHermes 只应用到 POST /artifact-upload，不是所有路由
// 否则会拦截 /api/apps/:id 等其他路由

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
  return UUID_RE.test(s)
}

// multer memoryStorage —— 文件 bytes留内存，不落盘
// app_versions 用 TEXT/BYTEA存（v0.3.2架构定型），不写文件系统
const memoryStorage = multer.memoryStorage()

/** 上限1MB ——跟 services/appVersionService.ts:26 MAX_PROGRAM_HTML_BYTES 对齐 */
const MAX_HTML_BYTES =1_000_000

// ============================================================
// POST /api/artifact-upload —— Hermes 上传 HTML 程序
// ============================================================
// POST /api/artifact-upload —— Hermes 上传 HTML 程序
// ============================================================
interface ArtifactUploadResponse {
 artifact_id: string
 version: number
 app_id: string
 program_hash: string | null
 program_size_bytes: number | null
 created: boolean
}

artifactRoute.post(
  '/artifact-upload',
  requireHermes,  // 只在这个路由应用 requireHermes
  multerSingle('file', memoryStorage, { maxBytes: MAX_HTML_BYTES }),
  async (c) => {
  // ----------0)鉴权已通过（requireHermes middleware） ----------
  //留个 sanity check ——防止中间件顺序被搞错
  getHermes(c)

 // ----------1)解析 multer 结果 ----------
 const { file, body } = getMulter(c)
 if (!file) {
 return c.json(
 { error: 'Bad Request', message: 'multipart field "file" is required' },
400,
 )
 }

 // ----------2)校验 form字段 ----------
 const appIdRaw = typeof body?.['app_id'] === 'string' ? body['app_id'].trim() : ''
 const manifestRaw = typeof body?.['manifest'] === 'string' ? body['manifest'].trim() : ''
 const sourceChatIdRaw = typeof body?.['source_chat_id'] === 'string'
 ? body['source_chat_id'].trim()
 : null
 const programAssetsRaw = typeof body?.['program_assets'] === 'string'
 ? body['program_assets'].trim()
 : null

 // app_id必填 + UUID
 if (!appIdRaw) {
 return c.json({ error: 'Bad Request', message: 'app_id is required' },400)
 }
 if (!isUuid(appIdRaw)) {
 return c.json({ error: 'Bad Request', message: 'app_id must be a UUID' },400)
 }

 // manifest必填 + JSON object
 if (!manifestRaw) {
 return c.json({ error: 'Bad Request', message: 'manifest is required' },400)
 }
 let manifest: Record<string, unknown>
 try {
 const parsed = JSON.parse(manifestRaw) as unknown
 if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
 return c.json(
 { error: 'Bad Request', message: 'manifest must be a JSON object' },
400,
 )
 }
 manifest = parsed as Record<string, unknown>
 } catch (err) {
 const msg = err instanceof Error ? err.message : String(err)
 return c.json(
 { error: 'Bad Request', message: `manifest is not valid JSON: ${msg}` },
400,
 )
 }

 // source_chat_id选填 ——给了必须是 UUID
 let sourceChatId: string | null = null
 if (sourceChatIdRaw) {
 if (!isUuid(sourceChatIdRaw)) {
 return c.json(
 { error: 'Bad Request', message: 'source_chat_id must be a UUID' },
400,
 )
 }
 sourceChatId = sourceChatIdRaw
 }

 // program_assets选填 ——给了必须是 JSON object
 let programAssets: Record<string, unknown> | null = null
 if (programAssetsRaw) {
 try {
 const parsed = JSON.parse(programAssetsRaw) as unknown
 if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
 return c.json(
 { error: 'Bad Request', message: 'program_assets must be a JSON object' },
400,
 )
 }
 programAssets = parsed as Record<string, unknown>
 } catch (err) {
 const msg = err instanceof Error ? err.message : String(err)
 return c.json(
 { error: 'Bad Request', message: `program_assets is not valid JSON: ${msg}` },
400,
 )
 }
 }

 // ----------3)准备 program_html ----------
 const buf = file.buffer
 if (!buf || buf.length ===0) {
 return c.json({ error: 'Bad Request', message: 'file is empty' },400)
 }
 const programHtml = buf.toString('utf-8')

 // 上限再次校验（multer兜底 + 这里兜底，防止 race）
 if (Buffer.byteLength(programHtml, 'utf-8') > MAX_HTML_BYTES) {
 return c.json(
 {
 error: 'Bad Request',
 message: `program_html too large: ${Buffer.byteLength(programHtml)} > ${MAX_HTML_BYTES}`,
 },
413,
 )
 }

 //最小可运行性预校验 —— 先一步报，比 publishVersion抛400友好
 const validation = validateProgramHtml(programHtml)
 if (!validation.ok) {
 return c.json(
 {
 error: 'Bad Request',
 message: `program_html not runnable: ${validation.reason} — ${validation.details}`,
 reason: validation.reason,
 },
400,
 )
 }

 // ----------4)校验 app_id 在 DB 里存在 ----------
 const appRes = await pool.query<AppRow>(
 `SELECT id, project_id, name, current_version_id, status, created_at
 FROM apps WHERE id = $1`,
 [appIdRaw],
 )
 if (appRes.rowCount ===0 || !appRes.rows[0]) {
 return c.json(
 { error: 'Not Found', message: 'app not found' },
404,
 )
 }
 const app = appRes.rows[0]

 // 如果给了 source_chat_id，校验它属于这个 app所在的 project
 if (sourceChatId) {
 const sessRes = await pool.query<{ project_id: string }>(
 `SELECT project_id FROM chat_sessions WHERE id = $1`,
 [sourceChatId],
 )
 if (sessRes.rowCount ===0 || sessRes.rows[0]?.project_id !== app.project_id) {
 return c.json(
 {
 error: 'Bad Request',
 message: 'source_chat_id does not belong to this app\'s project',
 },
400,
 )
 }
 }

 // ----------5)调 publishVersion()落盘 ----------
 //走 service 层享受去重 + 版本自增 + current_version_id 更新 +事务原子性
 try {
 const result = await publishVersion({
 appId: app.id,
 programHtml,
 programJs: null, // v0.3.2+走 programHtml路径
 manifest,
 sourceChatId,
 programAssets,
 })

 const resp: ArtifactUploadResponse = {
 artifact_id: result.version.id,
 version: result.version.version,
 app_id: result.version.app_id,
 program_hash: result.version.program_hash,
 program_size_bytes: result.version.program_size_bytes,
 created: result.created,
 }
 return c.json(resp, result.created ?201 :200)
 } catch (err) {
 const msg = err instanceof Error ? err.message : String(err)
 console.error('[artifact-upload] publishVersion failed:', msg)
 // publishVersion抛出的"too large" / "not runnable"已经是友好错误，直接转400
 if (msg.includes('too large') || msg.includes('not runnable')) {
 return c.json({ error: 'Bad Request', message: msg },400)
 }
 return c.json({ error: 'Internal Server Error', message: 'artifact upload failed' },500)
 }
 },
)
