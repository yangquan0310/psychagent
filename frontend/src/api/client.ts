// 统一 fetch 客户端 —— Bearer token + JSON + 错误抛出
//所有页面级 API 函数都通过此 client 调 backend
import { getToken } from '../stores/auth'

const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL &&
    import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '')) ||
  ''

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

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  /** body —— 自动 JSON.stringify；传 FormData/Blob 时不 stringify */
  body?: unknown
  /** 是否带 Bearer token（默认 true） */
  auth?: boolean
  /** 不期望响应体（如 204）—— 显式置 true 跳过解析 */
  expectEmpty?: boolean
  /** 超时（ms）—— 默认 30s */
  timeoutMs?: number
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { body, auth = true, expectEmpty, timeoutMs = 30_000, headers, ...rest } = opts
  const url = `${BASE_URL}${path}`

  const isFormData = body instanceof FormData
  const finalHeaders: Record<string, string> = { ...(headers as Record<string, string> | undefined) }
  if (!isFormData && body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json'
  }
  if (auth) {
    const token = getToken()
    if (token) finalHeaders['Authorization'] = `Bearer ${token}`
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let res: Response
  try {
    res = await fetch(url, {
      ...rest,
      headers: finalHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    throw new ApiError(
      `网络请求失败：${(err as Error).message || '未知错误'}`,
      0,
      url,
      null,
    )
  }
  clearTimeout(timer)

  if (expectEmpty) {
    if (!res.ok) {
      throw await toError(res, url)
    }
    return undefined as unknown as T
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
    throw toErrorFromParsed(res, url, parsed)
  }

  return parsed as T
}

async function toError(res: Response, url: string): Promise<ApiError> {
  const text = await res.text()
  let parsed: unknown = text
  try { parsed = text ? JSON.parse(text) : null } catch { /* keep text */ }
  return toErrorFromParsed(res, url, parsed)
}

function toErrorFromParsed(res: Response, url: string, parsed: unknown): ApiError {
  const message =
    (parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message: unknown }).message === 'string')
      ? (parsed as { message: string }).message
      : `请求失败 ${res.status} ${res.statusText}`
  return new ApiError(message, res.status, url, parsed)
}
