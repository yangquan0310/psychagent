/**
 * 环境变量校验 —— 启动时 fast-fail，避免运行期才发现少配
 *
 * 规则（来自 AGENTS.md）：
 * - 所有凭据/URL 走 .env，不硬编码
 * - 服务间互访走服务名（http://hermes:8642），不用 localhost
 */

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback
  if (v === undefined || v === '') {
    throw new Error(`[env] missing required env var: ${name}`)
  }
  return v
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback
}

export const env = {
  PORT: Number(optional('PORT', '4000')),
  HOST: optional('HOST', '0.0.0.0'),
  NODE_ENV: optional('NODE_ENV', 'development'),

  // 容器内走服务名；dev 期同容器用 localhost 也行，但服务名是契约
  HERMES_URL: required('HERMES_URL', 'http://hermes:8642'),
  HERMES_TIMEOUT_MS: Number(optional('HERMES_TIMEOUT_MS', '60000')),
  // ⚠️ fix/chat-core-flow: gateway 调 hermes 必须带 Authorization header，
  // 否则 hermes 网关一律返回 401。强制必填，启动期就报错而不是运行时才发现。
  HERMES_API_KEY: required('HERMES_API_KEY'),

  // DB —— DATABASE_URL 必填，容器内由 compose.yaml 注入
  DATABASE_URL: required('DATABASE_URL'),

  // user JWT 签名密钥 —— 容器内由 compose.yaml 注入
  // 缺省值仅供 dev 启动不报错；生产环境必须在 .env 里设强随机串：
  //   openssl rand -hex 32
  JWT_SECRET: optional('JWT_SECRET', 'dev-only-insecure-user-jwt-secret-change-me'),
  JWT_TTL_SECONDS: Number(optional('JWT_TTL_SECONDS', '86400')),

  // 上传目录 —— 容器内走 /app/uploads（与 compose.yaml bind mount 保持一致）
  UPLOAD_DIR: optional('UPLOAD_DIR', '/app/uploads'),
  UPLOAD_MAX_BYTES: Number(optional('UPLOAD_MAX_BYTES', String(50 * 1024 * 1024))),

  // CORS 允许的 origin —— 逗号分隔；缺省 dev 期默认值（5173）；prod 必须显式注入
  // （prod studio 在 nginx:80 → 主机 8080，所以 prod 应注入 http://localhost:8080）
  CORS_ORIGIN: optional('CORS_ORIGIN', 'http://localhost:5173,http://127.0.0.1:5173'),

  // v0.3.4：内部端点鉴权 —— hermes 调 /api/internal/* 用
  // token 是裸随机串（不必是 JWT），gateway 跟 hermes 容器共享同一 secret
  // 用 Node.js crypto.timingSafeEqual 做定长比较，防时间侧信道
  // 必填：跟 HERMES_API_KEY 一样，启动期 fail-fast
  HERMES_INTERNAL_TOKEN: required('HERMES_INTERNAL_TOKEN'),
  // dev/prod 切换的 escape hatch：false 时 internalAuth 中间件直接放行（仅 dev）
  // 默认 true，PR5 e2e 测试时若需要可临时设 false（**不要**在 prod 用）
  INTERNAL_AUTH_ENABLED: optional('INTERNAL_AUTH_ENABLED', 'true') === 'true',

  // v0.3.4：chat 异步化 —— pending assistant message 多久没变就当超时
  // PR3 当前先 GET /messages/:mid 轮询时检查 created_at，超时返回 status='error' 视图层感知
  // PR4 才会真正改 DB status='error'；本 env 提前定好契约
  // 默认 5 分钟 = 300_000 ms
  CHAT_PENDING_TIMEOUT_MS: Number(optional('CHAT_PENDING_TIMEOUT_MS', '300000')),
}