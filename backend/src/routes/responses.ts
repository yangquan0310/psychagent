/**
 *路由：responses —— demo 的核心闭环
 *
 * POST /api/v1/responses
 * body: { anonymous_id, experiment_id, content }
 *行为：
 *1)校验 body
 *2) upsert subject（按 anonymous_id）
 *3)读 experiment.prompt_template + hermes_skill
 *4) 把 {response}替换成 content
 *5)调 Hermes（dual-endpoint fallback）拿 AI 回复
 *6)落 responses 行（status=ai-responded / failed）+ ai_calls审计
 *7) 返回 { response_id, ai_reply, status, model, latency_ms }
 *状态码：200/400/404/502
 *
 * GET /api/v1/responses/:id
 * 返回 response完整记录
 *
 * GET /api/v1/responses?subject_id=...&limit=20
 * 被试历史（仅调试用）
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import type { ExperimentRow, ResponseRow, SubjectRow } from '../db.js'
import { chatCompletion, excerpt, HermesError, DEMO_FALLBACK_REPLY } from '../hermes.js'

export const responsesRoute = new Hono()

// ----------通用：UUID校验 ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
 return UUID_RE.test(s)
}
function isUuidInput(value: unknown): value is string {
 return typeof value === 'string' && isUuid(value)
}

// ---------- POST /api/v1/responses ----------

interface PostBody {
 anonymous_id?: unknown
 experiment_id?: unknown
 content?: unknown
}

const MAX_TOKENS =300
const ANONYMOUS_ID_MAX =128
const CONTENT_MAX =5000

responsesRoute.post('/', async (c) => {
 // ----------1)解析 +校验 ----------
 let body: PostBody
 try {
 body = (await c.req.json()) as PostBody
 } catch {
 return c.json({ error: 'Bad Request', message: 'body must be valid JSON' },400)
 }

 const anonIdRaw =
 typeof body.anonymous_id === 'string' ? body.anonymous_id.trim() : ''
 if (!anonIdRaw) {
 return c.json({ error: 'Bad Request', message: 'anonymous_id is required' },400)
 }
 if (anonIdRaw.length > ANONYMOUS_ID_MAX) {
 return c.json({ error: 'Bad Request', message: 'anonymous_id too long' },400)
 }
 if (!isUuidInput(body.experiment_id)) {
 return c.json({ error: 'Bad Request', message: 'experiment_id must be a UUID' },400)
 }
 if (typeof body.content !== 'string' || body.content.length ===0) {
 return c.json({ error: 'Bad Request', message: 'content must be non-empty string' },400)
 }
 if (body.content.length > CONTENT_MAX) {
 return c.json({ error: 'Bad Request', message: `content too long (max ${CONTENT_MAX})` },400)
 }

 const anonId = anonIdRaw
 const experimentId = body.experiment_id
 const content = body.content

 // ----------2) upsert subject ----------
 const subRes = await pool.query<SubjectRow>(
 `INSERT INTO subject_data.subjects (anonymous_id)
 VALUES ($1)
 ON CONFLICT (anonymous_id) DO UPDATE
 SET anonymous_id = EXCLUDED.anonymous_id
 RETURNING id, anonymous_id, created_at`,
 [anonId],
 )
 if (subRes.rowCount !==1) {
 return c.json({ error: 'Internal Server Error', message: 'subject upsert failed' },500)
 }
 const subjectId = subRes.rows[0]!.id

 // ----------3)读 experiment ----------
 const expRes = await pool.query<ExperimentRow>(
 `SELECT id, name, prompt_template, hermes_skill, is_active
 FROM subject_data.experiments
 WHERE id = $1`,
 [experimentId],
 )
 const exp = expRes.rows[0]
 if (!exp || !exp.is_active) {
 return c.json({ error: 'Not Found', message: 'experiment not found or inactive' },404)
 }

 // ----------4)插 responses 行（pending） ----------
 const insertRes = await pool.query<ResponseRow>(
 `INSERT INTO subject_data.responses (experiment_id, subject_id, content, status)
 VALUES ($1, $2, $3, 'pending')
 RETURNING id, experiment_id, subject_id, content, status, ai_reply, created_at, updated_at`,
 [experimentId, subjectId, content],
 )
 if (insertRes.rowCount !==1) {
 return c.json({ error: 'Internal Server Error', message: 'response insert failed' },500)
 }
 const responseRow = insertRes.rows[0]!

 // ----------5)构造 prompt ----------
 const prompt = exp.prompt_template.replace(/\{response\}/g, content)

 // ----------6)调 Hermes ----------
 const startedAt = Date.now()
 let aiText: string
 let model: string | null
 try {
 const result = await chatCompletion(
 [
 { role: 'system', content: prompt },
 { role: 'user', content },
 ],
 { model: 'any', maxTokens: MAX_TOKENS },
 )
 aiText = result.text
 model = result.model
 } catch (err) {
 const durationMs = Date.now() - startedAt
 if (err instanceof HermesError) {
 console.error('[responses] hermes error:', err.message, 'endpoint=', err.endpoint)
 } else {
 console.error('[responses] hermes unexpected error:', String(err))
 }
 // 用占位反馈回退 —— 不抛502，让前端能展示
 aiText = DEMO_FALLBACK_REPLY
 model = null

 //落库：status=failed + ai_calls error留底
 try {
 await pool.query(
 `UPDATE subject_data.responses
 SET status = 'failed', ai_reply = $1, updated_at = NOW()
 WHERE id = $2`,
 [aiText, responseRow.id],
 )
 await pool.query(
 `INSERT INTO subject_data.ai_calls
 (response_id, model, prompt_excerpt, output_excerpt, latency_ms, error)
 VALUES ($1, $2, $3, $4, $5, $6)`,
 [
 responseRow.id,
 null,
 excerpt(prompt),
 excerpt(aiText),
 durationMs,
 err instanceof Error ? err.message : String(err),
 ],
 )
 } catch (logErr) {
 console.error('[responses] failed to log fallback state:', String(logErr))
 }

 return c.json({
 response_id: responseRow.id,
 ai_reply: aiText,
 status: 'failed',
 model: null,
 latency_ms: durationMs,
 },200)
 }

 const durationMs = Date.now() - startedAt

 // ----------7)落 responses + ai_calls ----------
 try {
 await pool.query(
 `UPDATE subject_data.responses
 SET status = 'ai-responded', ai_reply = $1, updated_at = NOW()
 WHERE id = $2`,
 [aiText, responseRow.id],
 )
 await pool.query(
 `INSERT INTO subject_data.ai_calls
 (response_id, model, prompt_excerpt, output_excerpt, latency_ms, error)
 VALUES ($1, $2, $3, $4, $5, $6)`,
 [
 responseRow.id,
 model,
 excerpt(prompt),
 excerpt(aiText),
 durationMs,
 null,
 ],
 )
 } catch (err) {
 console.error('[responses] failed to update response/ai_calls:', String(err))
 }

 return c.json({
 response_id: responseRow.id,
 ai_reply: aiText,
 status: 'ai-responded',
 model,
 latency_ms: durationMs,
 })
})

// ---------- GET /api/v1/responses/:id ----------

responsesRoute.get('/:id', async (c) => {
 const id = c.req.param('id')
 if (!isUuid(id)) {
 return c.json({ error: 'Bad Request', message: 'id must be a UUID' },400)
 }
 const result = await pool.query<ResponseRow>(
 `SELECT id, experiment_id, subject_id, content, status, ai_reply, created_at, updated_at
 FROM subject_data.responses
 WHERE id = $1`,
 [id],
 )
 const row = result.rows[0]
 if (!row) return c.json({ error: 'response not found' },404)
 return c.json({ response: row })
})

// ---------- GET /api/v1/responses?subject_id=... ----------

responsesRoute.get('/', async (c) => {
 const subjectId = c.req.query('subject_id')
 const limit = Math.min(Number(c.req.query('limit') ?? '20'),100)
 if (!subjectId) {
 return c.json({ error: 'subject_id query param required' },400)
 }
 if (!isUuid(subjectId)) {
 return c.json({ error: 'Bad Request', message: 'subject_id must be a UUID' },400)
 }
 const result = await pool.query<ResponseRow>(
 `SELECT id, experiment_id, subject_id, content, status, ai_reply, created_at, updated_at
 FROM subject_data.responses
 WHERE subject_id = $1
 ORDER BY created_at DESC
 LIMIT $2`,
 [subjectId, limit],
 )
 return c.json({ responses: result.rows })
})
