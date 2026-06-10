/**
 * 路由：user 鉴权（公开 + 受保护）
 * - POST /api/auth/register —— 注册新用户
 *   body: { email, password, display_name? }
 *   resp 201: { user: {id, email, display_name}, token }
 * - POST /api/auth/login  —— 登录
 *   body: { email, password }
 *   resp 200: { user, token }
 * - GET  /api/auth/me     —— 取当前用户
 *   header: Authorization: Bearer <token>
 *   resp 200: { user }
 *
 * 安全约束（AGENTS.md）：
 * - 登录失败统一返回 401 + 模糊 message，不区分 "用户不存在" vs "密码错"（防枚举）
 * - 不记明文密码到日志
 * - email 唯一约束（DB 有 UNIQUE INDEX），重复 email → 409
 * - 密码至少 8 字符，bcrypt hash 存储
 * - JWT 用 HS256，载荷含 sub（user id） + email
 */

import { Hono } from 'hono'
import { SignJWT } from 'jose'
import bcrypt from 'bcryptjs'

import { pool } from '../db.js'
import { env } from '../env.js'
import { requireUser, getUser } from '../middleware/auth.js'
import type { UserRow } from '../db.js'

export const authRoute = new Hono()

const EMAIL_MAX = 254          // RFC 5321 实际上限
const PASSWORD_MIN = 8
const PASSWORD_MAX = 256
const DISPLAY_NAME_MAX = 64
const BCRYPT_ROUNDS = 10
const GENERIC_AUTH_FAIL = 'invalid email or password'

// 基础 email 形态校验（不求 RFC 完美，过分严格反而误伤真实地址）
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ============================================================
// POST /register
// ============================================================
interface RegisterBody {
  email?: unknown
  password?: unknown
  display_name?: unknown
}

authRoute.post('/register', async (c) => {
  // ---------- 1) 解析 + 校验 body ----------
  let body: RegisterBody
  try {
    body = (await c.req.json()) as RegisterBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  const emailRaw = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const passwordRaw = typeof body.password === 'string' ? body.password : ''
  const displayNameRaw =
    typeof body.display_name === 'string' ? body.display_name.trim() : null

  if (!emailRaw) {
    return c.json({ error: 'Bad Request', message: 'email is required' }, 400)
  }
  if (emailRaw.length > EMAIL_MAX) {
    return c.json({ error: 'Bad Request', message: `email must be <= ${EMAIL_MAX} chars` }, 400)
  }
  if (!EMAIL_RE.test(emailRaw)) {
    return c.json({ error: 'Bad Request', message: 'email is not a valid address' }, 400)
  }
  if (!passwordRaw) {
    return c.json({ error: 'Bad Request', message: 'password is required' }, 400)
  }
  if (passwordRaw.length < PASSWORD_MIN) {
    return c.json(
      { error: 'Bad Request', message: `password must be >= ${PASSWORD_MIN} chars` },
      400,
    )
  }
  if (passwordRaw.length > PASSWORD_MAX) {
    return c.json(
      { error: 'Bad Request', message: `password must be <= ${PASSWORD_MAX} chars` },
      400,
    )
  }
  if (displayNameRaw !== null && displayNameRaw.length > DISPLAY_NAME_MAX) {
    return c.json(
      { error: 'Bad Request', message: `display_name must be <= ${DISPLAY_NAME_MAX} chars` },
      400,
    )
  }

  // ---------- 2) 哈希密码 ----------
  const passwordHash = await bcrypt.hash(passwordRaw, BCRYPT_ROUNDS)

  // ---------- 3) 插 user 行（email UNIQUE 约束） ----------
  let row: UserRow
  try {
    const result = await pool.query<UserRow>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3)
       RETURNING id, email, password_hash, display_name, created_at`,
      [emailRaw, passwordHash, displayNameRaw],
    )
    if (result.rowCount !== 1 || !result.rows[0]) {
      return c.json(
        { error: 'Internal Server Error', message: 'user insert returned no row' },
        500,
      )
    }
    row = result.rows[0]
  } catch (err) {
    if (isUniqueViolation(err)) {
      // v0.3.2-pre-beta M3 修复：邮箱重复返 401 + 模糊 message（防枚举）
      // 对齐 login：登录 / 注册两条路径在"用户存在 / 不存在"语义上完全不可区分
      // 加 50-200ms 随机延迟（防御性时序枚举）—— bcrypt(10) 自带 60-100ms 成本，足以平滑时序
      await new Promise((r) => setTimeout(r, 50 + Math.floor(Math.random() * 150)))
      return c.json(
        { error: 'Unauthorized', message: GENERIC_AUTH_FAIL },
        401,
      )
    }
    throw err
  }

  // ---------- 4) 签发 JWT ----------
  const token = await signUserToken(row)

  return c.json(
    {
      user: publicUser(row),
      token,
    },
    201,
  )
})

// ============================================================
// POST /login
// ============================================================
interface LoginBody {
  email?: unknown
  password?: unknown
}

authRoute.post('/login', async (c) => {
  // ---------- 1) 解析 + 校验 body ----------
  let body: LoginBody
  try {
    body = (await c.req.json()) as LoginBody
  } catch {
    return c.json({ error: 'Bad Request', message: 'body must be valid JSON' }, 400)
  }

  const emailRaw = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const passwordRaw = typeof body.password === 'string' ? body.password : ''

  if (!emailRaw) {
    return c.json({ error: 'Bad Request', message: 'email is required' }, 400)
  }
  if (!passwordRaw) {
    return c.json({ error: 'Bad Request', message: 'password is required' }, 400)
  }
  if (passwordRaw.length > PASSWORD_MAX) {
    return c.json(
      { error: 'Bad Request', message: `password must be <= ${PASSWORD_MAX} chars` },
      400,
    )
  }

  // ---------- 2) 查账号 ----------
  const result = await pool.query<UserRow>(
    `SELECT id, email, password_hash, display_name, created_at
     FROM users
     WHERE email = $1`,
    [emailRaw],
  )
  const user = result.rows[0]

  // 不论 "用户不存在" 还是 "密码错" 都用同一条 401 消息 —— 防账号枚举
  if (!user) {
    return c.json({ error: 'Unauthorized', message: GENERIC_AUTH_FAIL }, 401)
  }

  // ---------- 3) bcrypt 校验 ----------
  const passOk = await bcrypt.compare(passwordRaw, user.password_hash)
  if (!passOk) {
    return c.json({ error: 'Unauthorized', message: GENERIC_AUTH_FAIL }, 401)
  }

  // ---------- 4) 签发 JWT ----------
  const token = await signUserToken(user)

  return c.json(
    {
      user: publicUser(user),
      token,
    },
    200,
  )
})

// ============================================================
// GET /me（受 requireUser 保护）
// ============================================================
authRoute.get('/me', requireUser, async (c) => {
  const ctx = getUser(c)
  const result = await pool.query<UserRow>(
    `SELECT id, email, password_hash, display_name, created_at
     FROM users
     WHERE id = $1`,
    [ctx.id],
  )
  const user = result.rows[0]
  if (!user) {
    return c.json({ error: 'Unauthorized', message: 'user no longer exists' }, 401)
  }
  return c.json({ user: publicUser(user) }, 200)
})

// ============================================================
// helpers
// ============================================================

/** 公开给前端的 user shape —— 不含 password_hash */
function publicUser(row: UserRow): {
  id: string
  email: string
  display_name: string | null
  created_at: Date
} {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    created_at: row.created_at,
  }
}

/** 签发一个 user JWT */
async function signUserToken(user: UserRow): Promise<string> {
  const ttlSeconds = env.JWT_TTL_SECONDS
  const secret = new TextEncoder().encode(env.JWT_SECRET)
  return await new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(secret)
}

/** pg UNIQUE 约束错误码 23505 检测 */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  )
}
