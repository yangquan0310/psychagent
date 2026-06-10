/**
 * 统一 user 鉴权中间件 —— Bearer JWT（HS256）
 *
 * 用法：
 *   import { requireUser } from '../middleware/auth.js'
 *   const projectsRoute = new Hono()
 *   projectsRoute.use('*', requireUser)
 *   projectsRoute.get('/', ...)
 *
 * 成功时：把 { id, email } 写到 c.set('user', ...)
 * 失败时：返回 401 JSON { error, message }
 *
 * 安全约束（AGENTS.md）：
 * - 密钥走 .env + JWT_SECRET，不硬编码
 * - 签发/校验都用 jose（标准库，HS256）
 * - token TTL 默认 24h（JWT_TTL_SECONDS 可覆盖）
 * - 注册 / 登录失败统一返回 401 + 模糊 message（防枚举）
 * - 不记明文密码到日志
 *
 * v0.3.0：替换之前的 admin 鉴权（adminAuth.ts 已删除）
 */

import type { Context, MiddlewareHandler } from 'hono'
import { jwtVerify } from 'jose'

import { env } from '../env.js'
import type { UserContext } from '../db.js'

// JWT 载荷子集（只信任我们自己签的字段）
interface UserJwtPayload {
  sub?: unknown
  email?: unknown
}

function unauthorized(c: Context, message: string) {
  return c.json({ error: 'Unauthorized', message }, 401)
}

/**
 * 从 Authorization header 抽出 Bearer token
 * 接受大小写不敏感的 "Bearer " 前缀；不接空字符串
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
 * requireUser —— 受保护路由的守卫
 * 应用方式：route.use('*', requireUser) 或 route.get('/', requireUser, handler)
 */
export const requireUser: MiddlewareHandler = async (c, next) => {
  const token = extractBearerToken(c.req.header('Authorization'))
  if (!token) {
    return unauthorized(c, 'missing or malformed Authorization header')
  }

  let payload: UserJwtPayload
  try {
    // jose 的密钥必须是 Uint8Array
    const secret = new TextEncoder().encode(env.JWT_SECRET)
    const result = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
    })
    payload = result.payload as UserJwtPayload
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[auth] jwt verify failed:', msg)
    return unauthorized(c, 'invalid or expired token')
  }

  if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') {
    return unauthorized(c, 'token payload missing sub/email')
  }

  const user: UserContext = {
    id: payload.sub,
    email: payload.email,
  }
  c.set('user', user)

  await next()
}

/**
 * 类型辅助：从 Hono context 取出已认证的 user（已通过 requireUser 后才能调）
 */
export function getUser(c: Context): UserContext {
  // 业务路由都已挂 requireUser，这里只是类型提示；runtime 强依赖中间件执行
  const u = c.get('user') as UserContext | undefined
  if (!u) {
    throw new Error('[auth] getUser called without requireUser middleware')
  }
  return u
}
