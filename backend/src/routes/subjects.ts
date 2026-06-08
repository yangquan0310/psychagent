/**
 *路由：subjects
 * - POST /api/v1/subjects —— 按 anonymous_id upsert 被试
 * body: { anonymous_id: string }
 * 返回: { id, anonymous_id, created_at }，状态码200(命中) /201(新建)
 * - GET /api/v1/subjects/:id —— 取被试
 * - GET /api/v1/subjects?limit=20 ——列出最近被试（仅调试）
 *
 *伦理：只存 anonymous_id，不存 PII（前端 localStorage 里同步）
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import type { SubjectRow } from '../db.js'

export const subjectsRoute = new Hono()

const ANONYMOUS_ID_MAX =128

interface UpsertSubjectBody {
 anonymous_id?: unknown
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
 return UUID_RE.test(s)
}

subjectsRoute.post('/', async (c) => {
 let body: UpsertSubjectBody
 try {
 body = (await c.req.json()) as UpsertSubjectBody
 } catch {
 return c.json({ error: 'Bad Request', message: 'body must be valid JSON' },400)
 }

 const anonId = typeof body.anonymous_id === 'string' ? body.anonymous_id.trim() : ''
 if (anonId.length ===0) {
 return c.json({ error: 'Bad Request', message: 'anonymous_id is required' },400)
 }
 if (anonId.length > ANONYMOUS_ID_MAX) {
 return c.json(
 { error: 'Bad Request', message: `anonymous_id must be <= ${ANONYMOUS_ID_MAX} chars` },
400,
 )
 }

 // upsert —— 用 xmax =0区分 INSERT vs UPDATE
 const result = await pool.query<SubjectRow & { was_insert: boolean }>(
 `
 INSERT INTO subject_data.subjects (anonymous_id)
 VALUES ($1)
 ON CONFLICT (anonymous_id) DO UPDATE
 SET anonymous_id = EXCLUDED.anonymous_id
 RETURNING id, anonymous_id, created_at, (xmax =0) AS was_insert
 `,
 [anonId],
 )

 if (result.rowCount !==1) {
 return c.json({ error: 'Internal Server Error', message: 'upsert returned no row' },500)
 }

 const row = result.rows[0]!
 return c.json(
 {
 id: row.id,
 anonymous_id: row.anonymous_id,
 created_at: row.created_at,
 },
 row.was_insert ?201 :200,
 )
})

subjectsRoute.get('/:id', async (c) => {
 const id = c.req.param('id')
 if (!isUuid(id)) {
 return c.json({ error: 'Bad Request', message: 'id must be a UUID' },400)
 }
 const result = await pool.query<SubjectRow>(
 `SELECT id, anonymous_id, created_at
 FROM subject_data.subjects
 WHERE id = $1`,
 [id],
 )
 const row = result.rows[0]
 if (!row) return c.json({ error: 'subject not found' },404)
 return c.json({ subject: row })
})

// 仅调试用 ——列出最近被试
subjectsRoute.get('/', async (c) => {
 const limit = Math.min(Number(c.req.query('limit') ?? '20'),100)
 const result = await pool.query<SubjectRow>(
 `SELECT id, anonymous_id, created_at
 FROM subject_data.subjects
 ORDER BY created_at DESC
 LIMIT $1`,
 [limit],
 )
 return c.json({ subjects: result.rows })
})
