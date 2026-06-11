/**
 * Hermes client — Health check + utility functions
 *
 * v0.3.4+：sendChat / CHAT_SYSTEM_PROMPT 已移除（旧同步路径）
 * 新的 LLM 调用走 Hermes webhook platform（见 services/hermesWebhook.ts）
 *
 * 本文件保留：
 * - pingHermes：健康检查（server.ts /health 端点用）
 * - fetchWithTimeout：通用超时 fetch
 * - safeReadText / truncate：工具函数
 */

import { env } from '../env.js'

const DEFAULT_HERMES_URL = 'http://hermes:8642'

// ---------- Error types ----------

export class HermesChatError extends Error {
  readonly endpoint: string
  readonly status: number | null
  readonly raw?: unknown

  constructor(
    message: string,
    endpoint: string,
    status: number | null = null,
    raw?: unknown,
  ) {
    super(message)
    this.name = 'HermesChatError'
    this.endpoint = endpoint
    this.status = status
    this.raw = raw
  }
}

// ---------- Public types ----------

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatCallResult {
  text: string
  model: string | null
  latencyMs: number
  promptTokens: number
}

// ---------- Internal: fetch with timeout ----------

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// ---------- Public API: ping hermes (health check) ----------

/**
 * Hermes container 是否在跑。
 * 不强制 200 —— 只要连得上且不是 5xx 就算 up。
 * 三档候选：`/health` → `/v1/models` → base URL，命中任一即返回 true。
 * 用在 server.ts 的 `/health` 端点与启动自检。
 */
export async function pingHermes(): Promise<boolean> {
  const baseUrl = env.HERMES_URL ?? DEFAULT_HERMES_URL
  const candidates = [`${baseUrl}/health`, `${baseUrl}/v1/models`, baseUrl]
  for (const candidate of candidates) {
    try {
      const res = await fetchWithTimeout(candidate, { method: 'GET' }, 5_000)
      if (res.status < 500) return true
    } catch {
      // 继续试下一个候选
    }
  }
  return false
}

// ---------- Utils ----------

export async function safeReadText(res: Response): Promise<string> {
  try {
    return await res.text()
  } catch {
    return ''
  }
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}…`
}
