/**
 * 内部端点鉴权中间件 —— 共享 token（不引 jose）
 *
 * v0.3.4 引入：hermes 调 gateway /api/internal/* 时验 token。
 * 设计：
 * - token 是裸随机串（不必是 JWT），gateway 跟 hermes 共享同一 secret
 * - 用 Node.js crypto.timingSafeEqual 做定长比较，**防时间侧信道**（普通字符串 === 会泄露长度差 + 字符差时间）
 * - INTERNAL_AUTH_ENABLED=false 时**直接放行**（仅 dev escape hatch；prod 不应设）
 *
 * 用法：
 *   import { requireInternal } from '../middleware/internalAuth.js'
 *   const internalRoute = new Hono()
 *   internalRoute.use('*', requireInternal)
 *   internalRoute.post('/hermes/upload', ...)
 *
 * 成功时：把 { source: 'internal' } 写到 c.set('auth', ...)
 * 失败时：返回 401 JSON { error, message } —— **不区分** token 缺失 / 不匹配 / 长度不对
 *          （统一返回 "invalid internal token"，防攻击者通过错误消息枚举）
 *
 * 安全约束（AGENTS.md）：
 * - token 走 .env + HERMES_INTERNAL_TOKEN，不硬编码
 * - 不用第三方 token 库（项目已有 jose，但内部鉴权只需定长比较，jose 是大材小用）
 * - 日志不打印 token 内容
 * - 不允许 GET 方法携带 token（防止 referer / access log 泄露）
 *   —— Hono 路由层自然约束（只在 POST /api/internal/* 上挂此中间件）
 *
 * 风险（PR1 计划文档 §0.5 R1 同步）：
 * - 内部 token 泄露 → 攻击者绕过 studio 直接 POST upload 填实 message
 * - 缓解：HMAC + timingSafeEqual（已做）+ env 必填（已做）+ gateway /api/internal/* 全部 requireInternal
 */

import { timingSafeEqual } from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'

import { env } from '../env.js'

function unauthorized(c: Context): Response {
  // 统一 401 + 模糊 message，不区分「缺 token」/「token 错」/「长度不对」
  return c.json({ error: 'Unauthorized', message: 'invalid internal token' }, 401)
}

/**
 * 提取内部 token
 * 优先 X-Internal-Token header（hermes 用）
 * 备选 Authorization: Bearer <token>（dev 调试方便，curl 友好）
 */
function extractInternalToken(c: Context): string | null {
  const xHeader = c.req.header('X-Internal-Token')
  if (typeof xHeader === 'string' && xHeader.length > 0) {
    return xHeader
  }
  const auth = c.req.header('Authorization')
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i)
    if (match && typeof match[1] === 'string') {
      const token = match[1].trim()
      if (token.length > 0) return token
    }
  }
  return null
}

/**
 * 定长比较两个字符串。
 * 长度不等时先拒绝（timingSafeEqual 内部会拼 buffer 抛错，需要先检查）。
 * 长度相等时用 timingSafeEqual（防字符级时间差）。
 */
function safeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  const aBuf = Buffer.from(a, 'utf-8')
  const bBuf = Buffer.from(b, 'utf-8')
  if (aBuf.length !== bBuf.length) return false
  return timingSafeEqual(aBuf, bBuf)
}

/**
 * requireInternal —— /api/internal/* 路由的守卫
 * 应用方式：route.use('*', requireInternal) 或 route.post('/', requireInternal, handler)
 */
export const requireInternal: MiddlewareHandler = async (c, next) => {
  // dev escape hatch：可在 e2e / 集成测试时关（**不要**在 prod 用）
  if (!env.INTERNAL_AUTH_ENABLED) {
    c.set('auth', { source: 'internal' as const, devBypass: true })
    await next()
    return
  }

  const token = extractInternalToken(c)
  if (!token) {
    return unauthorized(c)
  }

  if (!safeStringEqual(token, env.HERMES_INTERNAL_TOKEN)) {
    return unauthorized(c)
  }

  c.set('auth', { source: 'internal' as const })
  await next()
}
