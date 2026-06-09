// 心理学实验前端 — Runtime API 封装（v0.3.0+）
//
// 覆盖后端契约：
// - POST /api/auth/register
// - POST /api/auth/login
// - GET  /api/auth/me
// - POST /api/projects/:id/runs
// - GET  /api/projects/:id/runs/:rid
// - PATCH /api/projects/:id/runs/:rid
// - POST /api/projects/:id/runs/:rid/events
// - GET  /api/projects/:id/runs/:rid/events
// - PUT  /api/projects/:id/runs/:rid/data/:key
// - GET  /api/projects/:id/runs/:rid/data
// - GET  /api/projects/:id/runs/:rid/data/:key
//
// 设计要点：
// - Bearer JWT 存 localStorage（这是研究者自己的登录态，不是被试数据；AGENTS.md
//   "不把被试数据存储到浏览器" 的红线针对的是 PII / 作答内容，token 是 auth 凭据）
// - 所有路径走相对 /api/*，由 vite dev proxy / nginx 反代到 backend
// - 错误统一抛 ApiError，UI 层捕获

//—— 类型 ——

/** POST /api/auth/register 的请求体 */
export interface RegisterRequest {
  email: string
  password: string
  display_name?: string
}

/** POST /api/auth/login 的请求体 */
export interface LoginRequest {
  email: string
  password: string
}

/** 公开的 user shape（无 password_hash） */
export interface UserPublic {
  id: string
  email: string
  display_name: string | null
  created_at: string
}

/** 登录/注册 响应 */
export interface AuthResponse {
  user: UserPublic
  token: string
}

/** run 行 DTO */
export interface Run {
  id: string
  project_id: string
  app_version_id: string
  participant_user_id: string
  status: 'active' | 'completed' | 'abandoned' | 'error'
  started_at: string
  ended_at: string | null
}

/** run_data 行 DTO */
export interface RunData {
  id: string
  run_id: string
  key: string
  value: unknown
  meta: Record<string, unknown>
  recorded_at: string
}

/** run_event 行 DTO */
export interface RunEvent {
  id: string
  run_id: string
  ts: string
  seq: number
  kind: string
  payload: Record<string, unknown>
}

//—— 错误类型 ——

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

//—— 基础地址 ——
// 优先用 VITE_API_BASE_URL；缺省走同源（dev 期 vite proxy 配 /api → backend:4000）

const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL &&
    import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '')) ||
  ''

//—— Token 存储 ——

const TOKEN_STORAGE_KEY = 'psych.auth.token'

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } catch {
    /* localStorage 不可用（隐私模式 / 磁盘满）—— 不阻断 UI */
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

//—— 内部工具 ——

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  token?: string | null
  /** 是否需要 token；缺省 true */
  requireAuth?: boolean
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET'
  const requireAuth = opts.requireAuth !== false
  const token = opts.token !== undefined ? opts.token : loadToken()

  if (requireAuth && !token) {
    throw new ApiError(
      `需要登录：${method} ${path}（未找到 auth token）`,
      401,
      path,
      null,
    )
  }

  const url = `${BASE_URL}${path}`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) headers['Authorization'] = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch (err) {
    throw new ApiError(
      `网络请求失败：${(err as Error).message || '未知错误'}`,
      0,
      url,
      null,
    )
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
 const message =
      typeof parsed === 'object' && parsed !== null && 'message' in parsed
        ? String((parsed as { message: unknown }).message)
        : `请求失败 ${res.status} ${res.statusText}`
    throw new ApiError(message, res.status, url, parsed)
  }

  return parsed as T
}

//—— Auth API ——

export function register(body: RegisterRequest): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/register', { method: 'POST', body, requireAuth: false })
}

export function login(body: LoginRequest): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/login', { method: 'POST', body, requireAuth: false })
}

export function me(): Promise<{ user: UserPublic }> {
  return request<{ user: UserPublic }>('/api/auth/me')
}

//—— Runs API ——

export function createRun(projectId: string, appVersionId: string): Promise<{ run: Run }> {
  return request<{ run: Run }>(`/api/projects/${encodeURIComponent(projectId)}/runs`, {
    method: 'POST',
    body: { app_version_id: appVersionId },
  })
}

export function getRun(projectId: string, runId: string): Promise<{ run: Run }> {
  return request<{ run: Run }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}`,
  )
}

export function patchRunStatus(
  projectId: string,
  runId: string,
  status: Run['status'],
): Promise<{ run: Run }> {
  return request<{ run: Run }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}`,
    { method: 'PATCH', body: { status } },
  )
}

//—— Run events ——

export function postRunEvent(
  projectId: string,
  runId: string,
  kind: string,
  payload?: Record<string, unknown>,
): Promise<{ event: RunEvent }> {
  return request<{ event: RunEvent }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/events`,
    { method: 'POST', body: { kind, payload: payload ?? {} } },
  )
}

export function listRunEvents(
  projectId: string,
  runId: string,
): Promise<{ events: RunEvent[] }> {
  return request<{ events: RunEvent[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/events`,
  )
}

//—— Run data ——

export function putRunData(
  projectId: string,
  runId: string,
  key: string,
  value: unknown,
  meta?: Record<string, unknown>,
): Promise<{ data: RunData }> {
  return request<{ data: RunData }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/data/${encodeURIComponent(key)}`,
    { method: 'PUT', body: { value, meta: meta ?? {} } },
  )
}

export function getRunData(
  projectId: string,
  runId: string,
  key?: string,
): Promise<{ data: RunData | RunData[] }> {
  const base = `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/data`
  const path = key ? `${base}/${encodeURIComponent(key)}` : base
  return request<{ data: RunData | RunData[] }>(path)
}
