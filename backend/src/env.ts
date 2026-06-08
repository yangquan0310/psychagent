/**
 * 环境变量校验 ——启动时 fast-fail，避免运行期才发现少配
 *
 *规则（来自 AGENTS.md）：
 * - 所有凭据/URL走 .env，不硬编码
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

 //容器内走服务名；dev 期同容器用 localhost 也行，但服务名是契约
 HERMES_URL: required('HERMES_URL', 'http://hermes:8642'),
 HERMES_TIMEOUT_MS: Number(optional('HERMES_TIMEOUT_MS', '60000')),

 // DB —— DATABASE_URL必填，容器内由 compose.yaml注入
 DATABASE_URL: required('DATABASE_URL'),
}
