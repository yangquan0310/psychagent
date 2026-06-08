/**
 *路由：experiments
 * - GET /api/v1/experiments ——列出实验
 * query:
 * ?is_active=true|false过滤激活状态
 * ?name=xxx 按 name精确查
 * - GET /api/v1/experiments/:id —— 单个实验详情
 */

import { Hono } from 'hono'
import { pool } from '../db.js'
import type { ExperimentRow } from '../db.js'

export const experimentsRoute = new Hono()

experimentsRoute.get('/', async (c) => {
 const activeRaw = c.req.query('is_active')
 const name = c.req.query('name')

 let isActive: boolean | null = null
 if (activeRaw !== undefined) {
 if (activeRaw === 'true') isActive = true
 else if (activeRaw === 'false') isActive = false
 else {
 return c.json(
 { error: 'Bad Request', message: "is_active must be 'true' or 'false'" },
400,
 )
 }
 }

 const where: string[] = []
 const params: unknown[] = []

 if (isActive !== null) {
 params.push(isActive)
 where.push(`is_active = $${params.length}`)
 }
 if (name !== undefined && name.length >0) {
 params.push(name)
 where.push(`name = $${params.length}`)
 }

 const whereSql = where.length >0 ? `WHERE ${where.join(' AND ')}` : ''

 const sql = `
 SELECT id, name, description, kind, prompt_template, hermes_skill,
 is_active, created_at, updated_at
 FROM subject_data.experiments
 ${whereSql}
 ORDER BY created_at DESC
 `

 const result = await pool.query<ExperimentRow>(sql, params)
 return c.json({ experiments: result.rows })
})

experimentsRoute.get('/:id', async (c) => {
 const id = c.req.param('id')
 if (!isUuid(id)) {
 return c.json({ error: 'Bad Request', message: 'id must be a UUID' },400)
 }
 const result = await pool.query<ExperimentRow>(
 `SELECT id, name, description, kind, prompt_template, hermes_skill,
 is_active, created_at, updated_at
 FROM subject_data.experiments
 WHERE id = $1 AND is_active = TRUE`,
 [id],
 )
 const exp = result.rows[0]
 if (!exp) return c.json({ error: 'experiment not found' },404)
 return c.json({ experiment: exp })
})

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(s: string): boolean {
 return UUID_RE.test(s)
}
