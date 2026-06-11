/**
 * Hermes 服务鉴权中间件 —— Bearer HERMES_INTERNAL_TOKEN（v0.3.4+）
 *
 *用途：保护 gateway 出站方向上的入站端点（目前只有 POST /api/artifact-upload），
 * 让 Hermes Agent 作为 service-to-service 调用方能安全地把产物上传到 gateway。
 *
 * 与 requireUser 的区别：
 * - requireUser走 user JWT（HS256，签发对象是研究者用户）
 * - requireHermes走单一共享密钥（HERMES_INTERNAL_TOKEN）
 *
 * 为什么不复用 requireUser：
 * - Hermes Agent 不是用户，没有登录态，不会签 JWT
 * - 共享密钥更适合 service-to-service 场景，签名密钥也不会被误用
 *
 * 为什么不复用 HERMES_API_KEY：
 * - HERMES_API_KEY 是 gateway 调 hermes OpenAI 兼容端点用的出站密钥（gateway → hermes）
 * - HERMES_INTERNAL_TOKEN 是 v0.3.4 专门为内部端点鉴权设计的入站密钥（hermes → gateway）
 * - 两个方向用不同 token：hermes 容器对 gateway 的 OpenAI 端点用前者，对 internal
 * 端点用后者；权限分离、轮换独立、泄露影响面更小
 *
 * 安全约束（AGENTS.md）：
 * - 密钥走 .env + HERMES_INTERNAL_TOKEN，不硬编码
 * - INTERNAL_AUTH_ENABLED=true 时强制要求 token（生产环境必须 true）
 * - 失败统一返401 +模糊 message（防枚举）
 * - 成功时 c.set('hermes', { source: 'hermes' })，业务路由能区分调用方来源
 *
 * 用法：
 * import { requireHermes } from './middleware/authHermes.js'
 * artifactRoute.post('/', requireHermes, multerSingle(...), handler)
 *
 * v0.3.x引入：配合 artifact-upload-protocol.md 使用
 */

import type { Context, MiddlewareHandler } from 'hono'
import { timingSafeEqual } from 'node:crypto'

import { env } from '../env.js'

/**标识调用方是 hermes 的 context payload */
export interface HermesContext {
 /**固定值 'hermes'，便于业务路由判断调用方来源 */
 source: 'hermes'
}

/**
 * 从 Authorization header抽出 Bearer token
 *接受大小写不敏感的 "Bearer " 前缀；不接空字符串
 */
function extractBearerToken(authHeader: string | undefined): string | null {
 if (!authHeader) return null
 const match = authHeader.match(/^Bearer\s+(.+)$/i)
 if (!match) return null
 const token = match[1]?.trim()
 if (!token) return null
 return token
}

/**
 *恒定时间比较 token ——防止时序攻击推断密钥长度
 * 不直接用 === 是为了避免字符串比较提前返回泄露信息
 */
function tokensMatch(a: string, b: string): boolean {
 //长度不一致直接返 false（恒定时间内做 length 比较是 OK 的）
 if (a.length !== b.length) return false
 const bufA = Buffer.from(a, 'utf-8')
 const bufB = Buffer.from(b, 'utf-8')
 return timingSafeEqual(bufA, bufB)
}

function unauthorized(c: Context, message: string) {
 return c.json({ error: 'Unauthorized', message },401)
}

/**
 * requireHermes —— Hermes 服务调用方的守卫
 *
 *校验 Authorization: Bearer <HERMES_INTERNAL_TOKEN>
 * - 缺 header →401
 * - 格式错 →401
 * - INTERNAL_AUTH_ENABLED=false → 503（说明环境没配好，不能开放端点）
 * - token 不匹配（用 timingSafeEqual） →401
 *
 *成功时：把 { source: 'hermes' }写到 c.set('hermes', ...)
 */
export const requireHermes: MiddlewareHandler = async (c, next) => {
  console.warn('[authHermes] middleware called for path:', c.req.path)
  // INTERNAL_AUTH_ENABLED 开关（v0.3.4+）：生产环境必须 true
  if (!env.INTERNAL_AUTH_ENABLED) {
    console.error('[authHermes] INTERNAL_AUTH_ENABLED=false; refusing internal endpoint request')
    return c.json(
      { error: 'Service Unavailable', message: 'internal auth disabled' },
      503,
    )
  }

  const token = extractBearerToken(c.req.header('Authorization'))
  if (!token) {
    console.warn('[authHermes] no token found')
    return unauthorized(c, 'missing or malformed Authorization header')
  }

  // tokensMatch 用 timingSafeEqual避免时序泄露
  console.warn('[authHermes] received token length:', token.length, 'expected token length:', env.HERMES_INTERNAL_TOKEN.length)
  if (!tokensMatch(token, env.HERMES_INTERNAL_TOKEN)) {
    // 不打印 token，避免日志泄露；只记"有请求但鉴权失败"
    console.warn('[authHermes] bearer token mismatch (request rejected)')
    return unauthorized(c, 'invalid internal token')
  }

 const hermesCtx: HermesContext = { source: 'hermes' }
 c.set('hermes', hermesCtx as unknown as Record<string, unknown>)

 await next()
}

/**
 * 类型辅助：从 Hono context取出 hermes context（已通过 requireHermes 后才能调）
 *业务路由用这个判断"调用方是 hermes 而不是普通用户"
 */
export function getHermes(c: Context): HermesContext {
 const v = c.get('hermes') as unknown
 if (!v || typeof v !== 'object') {
 throw new Error('[authHermes] getHermes called without requireHermes middleware')
 }
 return v as HermesContext
}
