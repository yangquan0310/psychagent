/**
 * ops — 运维管理 API 入口
 *
 * v0.3.4 最小框架：
 * GET  /          元信息（name / version / status / endpoints）
 * GET  /health    健康检查
 *
 * 业务路由（运维管理）后续补：
 * - GET    /api/admin/users          列出所有用户
 * - GET    /api/admin/projects       列出所有项目
 * - GET    /api/admin/audit-log      审计日志
 * - POST   /api/admin/backup         触发数据备份
 * - GET    /api/admin/system-status  系统状态（postgres / ollama / hermes）
 *
 * 安全约束（AGENTS.md）：
 * - 走 ops 路由必须**显式 admin 鉴权**（区别于 gateway 的 user 鉴权）
 * - DB 凭据走 .env，日志不打印
 * - 不打印 PII
 * - dev 期端口 5000，绑 0.0.0.0
 */

import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { cors } from 'hono/cors'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { config } from './config.js'

// ops 版本号 —— 从 package.json 读
// 路径解析：import.meta.url → /workspace/ops/dist/server.js → /workspace/ops/package.json
// tsx watch 跑源码时：/workspace/ops/src/server.ts → /workspace/ops/package.json
const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgPath = resolve(__dirname, '..', 'package.json')
let OPS_VERSION = '0.0.0'
try {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string }
  OPS_VERSION = pkg.version ?? OPS_VERSION
} catch {
  // 走默认版本（容器内 build 后 / src 跑都能 fallback）
}

const app = new Hono()

// ---------- 全局中间件 ----------

// CORS —— origin 从 config.CORS_ORIGIN 读（逗号分隔），dev 默认 5180 + 5173，prod 必须显式注入
const corsOrigins = config.CORS_ORIGIN
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0)
app.use('*', cors({
  origin: corsOrigins,
  credentials: false,
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}))

// 请求日志
app.use('*', async (c, next) => {
  const start = Date.now()
  await next()
  const ms = Date.now() - start
  console.log(`[ops] [${c.req.method}] ${c.req.path} → ${c.res.status} (${ms}ms)`)
})

// ---------- 路由 ----------

app.get('/', (c) =>
  c.json({
    name: 'experiment-app-ops',
    description: '心理学实验/问卷 — 运维管理 API（v0.3.4 最小框架：脚手架 + /health，业务路由后续补）',
    version: OPS_VERSION,
    status: 'placeholder',
    endpoints: {
      root: 'GET /',
      health: 'GET /health',
    },
  }),
)

app.get('/health', (c) =>
  c.json({
    status: 'ok',
    service: 'ops',
    version: OPS_VERSION,
    env: config.NODE_ENV,
    timestamp: new Date().toISOString(),
  }),
)

// ---------- 错误兜底 ----------

app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404))

app.onError((err, c) => {
  console.error('[ops] unhandled error:', err)
  return c.json({ error: 'Internal Server Error', message: err.message }, 500)
})

// ---------- 启动 ----------

serve(
  {
    fetch: app.fetch,
    port: config.PORT,
    hostname: config.HOST,
  },
  (info) => {
    console.log(`[ops] listening on http://${info.address}:${info.port}`)
  },
)

// 进程退出
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    console.log(`[ops] received ${sig}, exiting...`)
    process.exit(0)
  })
}
