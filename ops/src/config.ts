/**
 * ops 配置文件 —— 从环境变量读
 * v0.3.4 最小框架：仅 PORT / HOST / NODE_ENV / CORS_ORIGIN，业务配置后续补
 */

export interface OpsConfig {
  PORT: number
  HOST: string
  NODE_ENV: 'development' | 'production' | 'test'
  /** 允许的跨域 origin 列表（逗号分隔） */
  CORS_ORIGIN: string
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export const config: OpsConfig = {
  PORT: parsePort(process.env.PORT, 5000),
  HOST: process.env.HOST ?? '0.0.0.0',
  NODE_ENV: (process.env.NODE_ENV as OpsConfig['NODE_ENV']) ?? 'development',
  // dev 期默认允许 console (5180) + studio (5173) 跨域；prod 必须显式注入
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5180,http://localhost:5173',
}
