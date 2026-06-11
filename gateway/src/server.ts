/**
 *心理学实验/问卷 — gateway API入口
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
 * GET    /api/lobby/projects    实验大厅：列所有 status='published' 的项目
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
 * 端点鉴权清单（v0.3.2-pre-beta m6 明确标注）：
 * **公开**（不需要 Bearer JWT）：
 * - GET  /health
 * - GET  /api/v1/info
 * - POST /api/auth/register
 * - POST /api/auth/login
 *
 * **受保护**（必须 Bearer JWT 通过 requireUser 中间件）：
 * - GET  /api/auth/me
 * - GET/POST/PATCH/DELETE /api/projects[/:id]
 * - GET  /api/lobby/projects[/:id]
 * - GET/POST/PATCH/DELETE /api/projects/:id/runs[/:rid[/...]]
 * - GET/POST/PATCH/DELETE /api/projects/:id/materials[/:mid[/file]]
 * - GET/POST/PATCH/DELETE /api/projects/:id/chat/...
 * - GET/POST/PATCH/DELETE /api/apps/:id[/publish]  (appsRoute)
 * - GET/POST/PATCH/DELETE /api/app-versions[/:id[/...]]  (appVersionsRoute)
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
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { env } from './env.js'

// gateway 版本号 —— 从 package.json 读（v0.3.2-pre-beta 修复集 m1）
// 路径解析：import.meta.url → /workspace/gateway/dist/server.js → /workspace/gateway/package.json
// tsx watch 跑源码时：/workspace/gateway/src/server.ts → /workspace/gateway/package.json
const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgPath = resolve(__dirname, '..', 'package.json')
let GATEWAY_VERSION = '0.0.0'
try {
 const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string }
 GATEWAY_VERSION = pkg.version ?? GATEWAY_VERSION
} catch {
 // 走默认版本（容器内 build 后 / src 跑都能 fallback）
}
import { pool, pingDatabase } from './db.js'
import { pingHermes } from './services/hermes.js'
import { authRoute } from './routes/auth.js'
import { projectsRoute } from './routes/projects.js'
import { materialsRoute } from './routes/materials.js'
import { chatRoute } from './routes/chat.js'
import { channelsRoute } from './routes/channels.js'
import { runsRoute } from './routes/runs.js'
import { lobbyRoute } from './routes/lobby.js'
import { appsRoute } from './routes/apps.js'
import { appVersionsRoute } from './routes/appVersions.js'
import { artifactRoute } from './routes/artifactUpload.js'

const app = new Hono()

// ---------- 全局中间件 ----------

// CORS —— origin 从 env.CORS_ORIGIN 读（逗号分隔），dev 默认 5173，prod 必须显式注入
const corsOrigins = env.CORS_ORIGIN
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0)
app.use('*', cors({
  origin: corsOrigins,
  credentials: false,
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  // v0.3.2-pre-beta m5 修复：preflight 缓存 24h，减少跨域请求的 OPTIONS 往返
  maxAge: 86400,
}))

// 请求日志（不打印 body，避免泄露被试作答）
app.use('*', async (c, next) => {
  const start = Date.now()
  console.log(`[gateway] incoming request: ${c.req.method} ${c.req.path}`)
  await next()
  const ms = Date.now() - start
  console.log(`[${c.req.method}] ${c.req.path} → ${c.res.status} (${ms}ms)`)
})

// ----------路由挂载 ----------

// 统一 user鉴权（v0.3.0+；替换之前的 adminAuth）
app.route('/api/auth', authRoute)

// 业务：projects CRUD（v0.3.0+；受 requireUser 保护）
app.route('/api/projects', projectsRoute)

// 业务：实验大厅 —— 跨用户列已发布项目（v0.3.1+）
app.route('/api/lobby', lobbyRoute)

// 业务：materials CRUD（v0.3.0+；嵌套在 /api/projects/:id/materials）
// 注意：Hono 嵌套挂载 — chatRoute/materialsRoute/runsRoute 都在 '/api/projects/:id/...' 下
app.route('/api/projects/:id/materials', materialsRoute)
app.route('/api/projects/:id/chat', chatRoute)
app.route('/api/projects/:pid/channels', channelsRoute)
app.route('/api/projects/:id/runs', runsRoute)

// v0.3.x+: artifact-upload（Hermes主动上传 HTML程序的入口）
//鉴权：requireHermes（Bearer HERMES_INTERNAL_TOKEN），不接 user JWT
//详细协议：docs/artifact-upload-protocol.md
//必须在 appsRoute 之前挂载，否则会被 appsRoute 的 requireUser 拦截
app.route('/api', artifactRoute)

// v0.3.2+：apps + app_versions（数据全部进 postgres）
// appsRoute 同时挂 '/api/projects/:pid/apps' 和 '/api/apps/:id/...' 两套路径（路由内分别处理）
app.route('/api', appsRoute)
app.route('/api/app-versions', appVersionsRoute)
// v0.3.4：内部端点（hermes → gateway 上传产物用）
// requireInternal → X-Internal-Token → env.HERMES_INTERNAL_TOKEN 一致
import { internalRoute } from './routes/internal/index.js'
app.route('/api/internal', internalRoute)

// ---------- 健康检查（含 DB + Hermes状态） ----------

app.get('/health', async (c) => {
  const dbOk = await pingDatabase()
  const hermesOk = await pingHermes()
  return c.json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'gateway',
    version: GATEWAY_VERSION,
    env: env.NODE_ENV,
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
    name: 'experiment-app-gateway',
    description: '心理学实验/问卷业务 API gateway（v0.3.0+：统一 user鉴权 + projects/materials/chat 等）',
    version: GATEWAY_VERSION,
    endpoints: {
      health: 'GET /health',
      info: 'GET /api/v1/info',
      auth: 'POST /api/auth/register, POST /api/auth/login, GET /api/auth/me',
      projects:
 'GET /api/projects, POST /api/projects, GET /api/projects/:id, PATCH /api/projects/:id, DELETE /api/projects/:id',
      lobby: 'GET /api/lobby/projects',
      materials:
 'GET /api/projects/:id/materials, POST /api/projects/:id/materials (multipart), GET /api/projects/:id/materials/:mid, GET /api/projects/:id/materials/:mid/file, DELETE /api/projects/:id/materials/:mid',
      chat:
 'GET /api/projects/:id/chat/sessions, POST /api/projects/:id/chat/sessions, GET /api/projects/:id/chat/sessions/:sid/messages, GET /api/projects/:id/chat/sessions/:sid/messages/:mid (v0.3.4 新增 · 单条轮询), POST /api/projects/:id/chat/sessions/:sid/messages (v0.3.4 异步化 · 立即返 pending)',
      channels:
 'GET /api/projects/:pid/channels, POST /api/projects/:pid/channels, GET /api/projects/:pid/channels/:cid, PATCH /api/projects/:pid/channels/:cid, DELETE /api/projects/:pid/channels/:cid',
      runs:
 'POST /api/projects/:id/runs, GET /api/projects/:id/runs, GET /api/projects/:id/runs/:rid, PATCH /api/projects/:id/runs/:rid, DELETE /api/projects/:id/runs/:rid, POST/GET /api/projects/:id/runs/:rid/events, PUT/GET /api/projects/:id/runs/:rid/data[/:key]',
      apps:
 'POST /api/projects/:pid/apps, GET /api/projects/:pid/apps, GET /api/apps/:id, PATCH /api/apps/:id, POST /api/apps/:id/publish',
      app_versions:
 'GET /api/app-versions/:id, GET /api/app-versions/:id/program',
 // v0.3.4+：Hermes 主动上传 artifact 的入站端点（鉴权：Bearer HERMES_INTERNAL_TOKEN）
      artifact_upload:
 'POST /api/artifact-upload (multipart, hermes鉴权)',
 // v0.3.4+：内部端点（hermes 回调 / admin 用，鉴权：X-Internal-Token）
      internal:
 'POST /api/internal/* (hermes 内部端点)',
    },
    upstream: {
      hermes: env.HERMES_URL,
      database: env.DATABASE_URL.replace(/:[^:@]+@/, ':***@'),
    },
  }),
)

// ----------错误兜底 ----------

app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404))

app.onError((err, c) => {
  console.error('[gateway] unhandled error:', err)
  return c.json({ error: 'Internal Server Error', message: err.message }, 500)
})

// ----------启动 ----------

const port = env.PORT
const hostname = env.HOST

serve(
  {
    fetch: app.fetch,
    port,
    hostname,
  },
  async (info) => {
    console.log(`[gateway] listening on http://${hostname}:${info.port}`)
    console.log(`[gateway] hermes: ${env.HERMES_URL}`)

 //启动自检：DB / Hermes 连不连得上 ——失败只警告，不阻塞启动
 const dbOk = await pingDatabase()
 console.log(`[gateway] db ping: ${dbOk ? 'ok' : 'FAIL'}`)

 const hermesOk = await pingHermes()
 console.log(`[gateway] hermes ping: ${hermesOk ? 'ok' : 'FAIL'}`)
 },
)

//进程退出时关 pool
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
 process.on(sig, () => {
 console.log(`[gateway] received ${sig}, closing pool...`)
 void pool.end().finally(() => process.exit(0))
 })
}
