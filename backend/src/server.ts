/**
 *心理学实验/问卷 — 后端 API入口
 *
 * v0.2.0 demo路由：
 * GET /health 健康检查（含 DB 连通性）
 * GET /api/v1/info 服务元信息 + 上游状态
 * GET /api/v1/experiments 列实验
 * GET /api/v1/experiments/:id 单个实验
 * POST /api/v1/subjects UPSERT 被试（anonymous_id）
 * GET /api/v1/subjects/:id 取被试
 * POST /api/v1/responses落库 +调 Hermes（demo核心）
 * GET /api/v1/responses/:id 取 response
 * GET /api/v1/responses?subject_id=... 被试历史
 *
 * v0.3.0+统一 user鉴权（HS256 JWT）：
 * POST /api/auth/register 注册
 * POST /api/auth/login登录
 * GET  /api/auth/me 取当前 user（Bearer JWT）
 *
 * v0.3.0+业务路由：
 * GET    /api/projects          列当前 user 的 project
 * POST   /api/projects          新建（owner_id = ctx.id）
 * GET    /api/projects/:id      单个（鉴权：owner）
 * PATCH  /api/projects/:id      修改（鉴权：owner）
 * DELETE /api/projects/:id      硬删除（ON DELETE CASCADE）
 *
 * POST   /api/projects/:id/runs                       创建 run
 * GET    /api/projects/:id/runs                       列 run
 * GET    /api/projects/:id/runs/:rid                  单个
 * PATCH  /api/projects/:id/runs/:rid                  改 status
 * DELETE /api/projects/:id/runs/:rid                  硬删除
 * POST   /api/projects/:id/runs/:rid/events           追加 run_event
 * GET    /api/projects/:id/runs/:rid/events           列 run_events
 * PUT    /api/projects/:id/runs/:rid/data/:key        upsert run_data
 * GET    /api/projects/:id/runs/:rid/data             列 run_data
 * GET    /api/projects/:id/runs/:rid/data/:key       单个 run_data
 *
 * 安全约束（AGENTS.md）：
 * - 所有 LLM 调用必须经 Hermes Gateway（不绕过）
 * - DB凭据走 .env，日志里不打印
 * - PII 不入库
 * - dev 期端口4000，绑0.0.0.0
 */

import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'

import { pool, pingDatabase } from './db.js'
import { pingHermes } from './hermes.js'
import { subjectsRoute } from './routes/subjects.js'
import { experimentsRoute } from './routes/experiments.js'
import { responsesRoute } from './routes/responses.js'
import { authRoute } from './routes/auth.js'
import { projectsRoute } from './routes/projects.js'
import { materialsRoute } from './routes/materials.js'
import { chatRoute } from './routes/chat.js'
import { runsRoute } from './routes/runs.js'

const app = new Hono()

// ---------- 全局中间件 ----------

// CORS —— dev 期 Vite 在5173，backend 在4000，必须开放
app.use('*', cors({
 origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
 credentials: false,
 allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
 allowHeaders: ['Content-Type', 'Authorization'],
}))

// 请求日志（不打印 body，避免泄露被试作答）
app.use('*', async (c, next) => {
 const start = Date.now()
 await next()
 const ms = Date.now() - start
 console.log(`[${c.req.method}] ${c.req.path} → ${c.res.status} (${ms}ms)`)
})

// ----------路由挂载 ----------

app.route('/api/v1/subjects', subjectsRoute)
app.route('/api/v1/experiments', experimentsRoute)
app.route('/api/v1/responses', responsesRoute)

// 统一 user鉴权（v0.3.0+；替换之前的 adminAuth）
app.route('/api/auth', authRoute)

// 业务：projects CRUD（v0.3.0+；受 requireUser 保护）
app.route('/api/projects', projectsRoute)

// 业务：materials CRUD（v0.3.0+；嵌套在 /api/projects/:id/materials）
// 注意：Hono 嵌套挂载 — chatRoute/materialsRoute/runsRoute 都在 '/api/projects/:id/...' 下
app.route('/api/projects/:id/materials', materialsRoute)
app.route('/api/projects/:id/chat', chatRoute)
app.route('/api/projects/:id/runs', runsRoute)

// ---------- 健康检查（含 DB + Hermes状态） ----------

app.get('/health', async (c) => {
 const dbOk = await pingDatabase()
 const hermesOk = await pingHermes()
 return c.json({
 status: dbOk ? 'ok' : 'degraded',
 service: 'backend',
 version: '0.3.0',
 env: process.env.NODE_ENV ?? 'development',
 timestamp: new Date().toISOString(),
 dependencies: {
 database: dbOk ? 'ok' : 'FAIL',
 hermes: hermesOk ? 'ok' : 'FAIL',
 },
 })
})

// ---------- 元信息 ----------

app.get('/api/v1/info', (c) =>
 c.json({
 name: 'experiment-app-backend',
 description: '心理学实验/问卷业务 API（v0.3.0+：统一 user鉴权 + projects/materials/chat 等）',
 version: '0.3.0',
 endpoints: {
 health: 'GET /health',
 info: 'GET /api/v1/info',
 auth: 'POST /api/auth/register, POST /api/auth/login, GET /api/auth/me',
 projects:
 'GET /api/projects, POST /api/projects, GET /api/projects/:id, PATCH /api/projects/:id, DELETE /api/projects/:id',
 materials:
 'GET /api/projects/:id/materials, POST /api/projects/:id/materials (multipart), GET /api/projects/:id/materials/:mid, GET /api/projects/:id/materials/:mid/file, DELETE /api/projects/:id/materials/:mid',
  chat:
  'GET /api/projects/:id/chat/sessions, POST /api/projects/:id/chat/sessions, GET /api/projects/:id/chat/sessions/:sid/messages, POST /api/projects/:id/chat/sessions/:sid/messages (调 hermes)',
  runs:
  'POST /api/projects/:id/runs, GET /api/projects/:id/runs, GET /api/projects/:id/runs/:rid, PATCH /api/projects/:id/runs/:rid, DELETE /api/projects/:id/runs/:rid, POST/GET /api/projects/:id/runs/:rid/events, PUT/GET /api/projects/:id/runs/:rid/data[/:key]',
 experiments: 'GET /api/v1/experiments, GET /api/v1/experiments/:id',
 subjects: 'POST /api/v1/subjects, GET /api/v1/subjects/:id',
 responses:
 'POST /api/v1/responses (核心), GET /api/v1/responses/:id, GET /api/v1/responses?subject_id=...',
 },
 upstream: {
 hermes: process.env.HERMES_URL ?? 'http://hermes:8642',
 database: process.env.DATABASE_URL?.replace(/:[^:@]+@/, ':***@') ?? 'not configured',
 },
 }),
)

// ----------错误兜底 ----------

app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path },404))

app.onError((err, c) => {
 console.error('[backend] unhandled error:', err)
 return c.json({ error: 'Internal Server Error', message: err.message },500)
})

// ----------启动 ----------

const port = Number(process.env.PORT ??4000)
const hostname = process.env.HOST ?? '0.0.0.0'

serve(
 {
 fetch: app.fetch,
 port,
 hostname,
 },
 async (info) => {
 console.log(`[backend] listening on http://${hostname}:${info.port}`)
 console.log(`[backend] hermes: ${process.env.HERMES_URL ?? 'http://hermes:8642'}`)

 //启动自检：DB / Hermes 连不连得上 ——失败只警告，不阻塞启动
 const dbOk = await pingDatabase()
 console.log(`[backend] db ping: ${dbOk ? 'ok' : 'FAIL'}`)

 const hermesOk = await pingHermes()
 console.log(`[backend] hermes ping: ${hermesOk ? 'ok' : 'FAIL'}`)
 },
)

//进程退出时关 pool
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
 process.on(sig, () => {
 console.log(`[backend] received ${sig}, closing pool...`)
 void pool.end().finally(() => process.exit(0))
 })
}
