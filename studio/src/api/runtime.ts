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
// - HTTP 客户端统一复用 lib/apiClient（fetch + ApiError + token 持久化），
//   本文件只写 endpoint 形态与类型，不再重复实现 fetch / 错误处理 / token 存储
// - Bearer JWT 存 localStorage（researcher 自己的登录态，不是被试数据；AGENTS.md
//   "不把被试数据存储到浏览器" 红线针对的是 PII / 作答内容，token 是 auth 凭据）
// - 所有路径走相对 /api/*，由 vite dev proxy / nginx 反代到 gateway
// - 错误统一抛 ApiError，UI 层捕获

import {
  ApiError,
  apiFetch,
  getToken,
  setToken as persistToken,
} from '@/lib/apiClient'

// re-export 给 IframeSandbox / ParticipantView / HomeView 等老 import 路径继续可用
export { ApiError }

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

//—— Token 存储（re-export 别名，保持老 import 路径兼容）——
//
// 真实实现统一在 lib/apiClient（与 api/auth.ts / api/projects.ts 等共用）。
// 这里只留 alias 给老 view（HomeView / ParticipantView）继续用 runtime 的路径读 token。

export const loadToken = getToken

export function saveToken(token: string): void {
  persistToken(token)
}

export function clearToken(): void {
  persistToken(null)
}

//—— 内部工具 ——

interface AuthedFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  /** 强制要求登录态；缺省 true。仅公开端点（login / register）传 false */
  requireAuth?: boolean
}

/**
 * 走 lib/apiFetch，但在无 token 时主动抛 ApiError（401）。
 * 与 apiFetch 的区别：apiFetch 只在 server 返回 401 时清 token；本函数在请求前
 * 就拦截"客户端已确认无 token"的场景，让 UI 可以立刻跳转 /login，不必等
 * server round-trip。
 */
async function authedFetch<T>(path: string, options: AuthedFetchOptions = {}): Promise<T> {
  const requireAuth = options.requireAuth !== false
  const method = options.method ?? 'GET'
  if (requireAuth && !getToken()) {
    throw new ApiError(
      `需要登录：${method} ${path}（未找到 auth token）`,
      401,
      path,
      null,
    )
  }
  return apiFetch<T>(path, {
    method,
    body: options.body,
    // apiFetch 默认会读 token 注入 Authorization；这里显式覆盖让语义清晰
    anonymous: !requireAuth,
  })
}

//—— Auth API ——

export function register(body: RegisterRequest): Promise<AuthResponse> {
  return authedFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body,
    requireAuth: false,
  })
}

export function login(body: LoginRequest): Promise<AuthResponse> {
  return authedFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body,
    requireAuth: false,
  })
}

export function me(): Promise<{ user: UserPublic }> {
  return authedFetch<{ user: UserPublic }>('/api/auth/me')
}

//—— Runs API ——

export function listRuns(projectId: string): Promise<{ runs: Run[] }> {
  return authedFetch<{ runs: Run[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs`,
  )
}

export function createRun(projectId: string, appVersionId: string): Promise<{ run: Run }> {
  return authedFetch<{ run: Run }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs`,
    { method: 'POST', body: { app_version_id: appVersionId } },
  )
}

export function getRun(projectId: string, runId: string): Promise<{ run: Run }> {
  return authedFetch<{ run: Run }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}`,
  )
}

export function patchRunStatus(
  projectId: string,
  runId: string,
  status: Run['status'],
): Promise<{ run: Run }> {
  return authedFetch<{ run: Run }>(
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
  return authedFetch<{ event: RunEvent }>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/events`,
    { method: 'POST', body: { kind, payload: payload ?? {} } },
  )
}

export function listRunEvents(
  projectId: string,
  runId: string,
): Promise<{ events: RunEvent[] }> {
  return authedFetch<{ events: RunEvent[] }>(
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
  return authedFetch<{ data: RunData }>(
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
  return authedFetch<{ data: RunData | RunData[] }>(path)
}