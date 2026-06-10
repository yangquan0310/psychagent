/**
 * 内部端点路由组 —— /api/internal/*
 *
 * v0.3.4 PR2：占位 + requireInternal 中间件
 * v0.3.4 PR4：补 POST /api/internal/hermes/upload 真实 handler
 *
 * 安全：路由组 **整组** requireInternal（不是每条路由单独挂），
 *       防止后人加新路由时漏挂中间件
 *
 * 暴露的端点（v0.3.4 计划）：
 * - GET  /api/internal/ping    —— 内部健康检查（PR2 占位，PR5 e2e 验证 token 是否生效）
 * - POST /api/internal/hermes/upload  —— hermes 上传产物（PR4 实现）
 */

import { Hono } from 'hono'

import { requireInternal } from '../../middleware/internalAuth.js'

export const internalRoute = new Hono()

// 整组挂中间件（不是单条路由）—— 防漏挂
internalRoute.use('*', requireInternal)

/**
 * GET /api/internal/ping —— 内部健康检查
 * 用途：hermes / 监控 / e2e 脚本验证内部鉴权是否配置正确
 * 行为：返 { pong: true, ts }
 * token 匹配 → 200，不匹配 → 401（中间件层处理）
 */
internalRoute.get('/ping', (c) =>
  c.json({ pong: true, ts: new Date().toISOString() }, 200),
)
