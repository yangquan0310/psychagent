/**
 * 心理学实验/问卷 — 后端 API 入口
 *
 * 最小骨架（v0.1.0 起步）：
 *   - /health                  健康检查
 *   - /api/v1/info             服务元信息
 *   - 后续：/api/v1/experiments  /api/v1/responses  /api/v1/chat 等
 *
 * dev 期端口 4000，绑 0.0.0.0（容器内）
 * prod 期走 compose.prod.yaml + reverse proxy
 */

import { Hono } from 'hono'
import { serve } from '@hono/node-server'

const app = new Hono()

// ---------- 路由 ----------

app.get('/health', (c) =>
  c.json({
    status: 'ok',
    service: 'backend',
    version: '0.0.1',
    timestamp: new Date().toISOString(),
  }),
)

app.get('/api/v1/info', (c) =>
  c.json({
    name: 'experiment-app-backend',
    description: '心理学实验/问卷业务 API',
    endpoints: {
      health: 'GET /health',
      info: 'GET /api/v1/info',
      // TODO: experiments / responses / chat
    },
    upstream: {
      hermes: process.env.HERMES_URL ?? 'http://hermes:8642',
      ollama: process.env.OLLAMA_BASE_URL ?? 'http://ollama:11434',
      database: process.env.DATABASE_URL?.replace(/:[^:@]+@/, ':***@') ?? 'not configured',
    },
  }),
)

// 404
app.notFound((c) => c.json({ error: 'Not Found', path: c.req.path }, 404))

// 错误处理
app.onError((err, c) => {
  console.error('[backend] unhandled error:', err)
  return c.json({ error: 'Internal Server Error', message: err.message }, 500)
})

// ---------- 启动 ----------

const port = Number(process.env.PORT ?? 4000)

serve(
  {
    fetch: app.fetch,
    port,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(`[backend] listening on http://0.0.0.0:${info.port}`)
  },
)
