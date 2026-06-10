/**
 * 共享 HTTP 客户端 —— 所有 API 走同一份 fetch 逻辑
 *
 * 设计要点：
 * - 基础地址 = VITE_API_BASE_URL，缺省走同源 /api（容器内经 vite/nginx 反代到 gateway:4000）
 * - 401 自动清掉 token + 跳 /login（由调用方监听 error 决定跳转）
 * - 失败统一抛 ApiError，UI 侧只需 try/catch
 * - 序列化 JSON；非 2xx 响应把 body 透传到 ApiError
 *
 * 安全约束（AGENTS.md）：
 * - 不直连 hermes（统一经 gateway /api/projects/:id/chat/...）
 * - 不打印 body 到控制台（避免泄露被试 PII）
 */

const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL &&
    import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '')) ||
  ''

/** localStorage key for JWT —— researcher 自有 token，存到 localStorage 符合 AGENTS.md */
const TOKEN_KEY = 'psych.auth.token'

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    /* localStorage 不可用时静默忽略 —— SSR/无痕模式 */
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly url: string
  readonly body: unknown

  constructor(message: string, status: number, url: string, body: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.url = url
    this.body = body
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  /** 显式跳过 Authorization header（仅公开端点用） */
  anonymous?: boolean
  /** 额外 headers */
  headers?: Record<string, string>
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = `${BASE_URL}${path}`
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers ?? {}),
  }
  // FormData 由浏览器自己设 Content-Type（带 boundary）；其他 body 走 JSON
  const isFormData = options.body instanceof FormData
  if (options.body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json'
  }
  if (!options.anonymous) {
    const token = getToken()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined
        ? undefined
        : isFormData
          ? (options.body as FormData)
          : JSON.stringify(options.body),
    })
  } catch (err) {
    throw new ApiError(
      `网络请求失败：${(err as Error).message || '未知错误'}`,
      0,
      url,
      null,
    )
  }

  // 204 No Content
  if (res.status === 204) {
    return undefined as T
  }

  let parsed: unknown = null
  const text = await res.text()
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }

  if (!res.ok) {
    // 401 顺手清掉 token（researcher token 失效）
    if (res.status === 401) {
      setToken(null)
    }
    throw new ApiError(
      `请求失败 ${res.status} ${res.statusText}：${path}`,
      res.status,
      url,
      parsed,
    )
  }

  return parsed as T
}
