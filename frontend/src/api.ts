//心理学实验前端 — 后端 API封装
//
//所有调用走相对路径 /api/v1/*，dev 期由 vite proxy 反代到 backend:4000，
//prod 期由 nginx.conf 反代（同源）。
//基础地址来自 VITE_API_BASE_URL；缺省走同源 /api/v1（避免在容器内硬编码 localhost）。
//
//API契约（backend v0.2.0-demo）：
// POST /api/v1/subjects { anonymous_id } -> { id, anonymous_id, created_at }
// GET /api/v1/experiments -> { experiments: [...] }
// POST /api/v1/responses { anonymous_id, experiment_id, content } -> { response_id, ai_reply, status, model, latency_ms }
// GET /api/v1/responses/:id -> { response: {...} }
// GET /api/v1/responses?subject_id=... -> { responses: [...] }

//—— 类型 ——

/** POST /api/v1/subjects 的请求体 */
export interface CreateSubjectRequest {
 anonymous_id: string
}

/** POST /api/v1/subjects 的响应 */
export interface Subject {
 id: string
 anonymous_id: string
 created_at: string
}

/** 单个 experiment 条目 */
export interface Experiment {
 id: string
 name: string
 description: string | null
 kind: 'open-ended' | 'likert' | 'multi-choice'
 prompt_template: string
 hermes_skill: string
 is_active: boolean
 created_at: string
 updated_at: string
}

/** GET /api/v1/experiments 的响应 */
export interface ListExperimentsResponse {
 experiments: Experiment[]
}

/** POST /api/v1/responses 的请求体 */
export interface CreateResponseRequest {
 anonymous_id: string
 experiment_id: string
 content: string
}

/** POST /api/v1/responses 的响应 */
export interface CreateResponseResponse {
 response_id: string
 ai_reply: string | null
 status: 'pending' | 'submitted' | 'ai-responded' | 'failed'
 model: string | null
 latency_ms: number | null
}

/** GET /api/v1/responses/:id 的响应 */
export interface ResponseDetail {
 id: string
 experiment_id: string
 subject_id: string
 content: string
 status: 'pending' | 'submitted' | 'ai-responded' | 'failed'
 ai_reply: string | null
 created_at: string
 updated_at: string
}

/** GET /api/v1/responses?subject_id=... 的响应 */
export interface ListResponsesResponse {
 responses: ResponseDetail[]
}

//——基础地址 ——

const BASE_URL =
 (import.meta.env.VITE_API_BASE_URL &&
 import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '')) ||
 ''

//——错误类型 ——

/**统一抛出 ApiError，便于 UI捕获并显示红色 banner */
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

//——内部工具 ——

async function request<T>(path: string, init?: RequestInit): Promise<T> {
 const url = `${BASE_URL}${path}`
 let res: Response
 try {
 res = await fetch(url, {
 ...init,
 headers: {
 'Content-Type': 'application/json',
 ...(init?.headers || {}),
 },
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
 throw new ApiError(
 `请求失败 ${res.status} ${res.statusText}：${path}`,
 res.status,
 url,
 parsed,
 )
 }

 return parsed as T
}

//—— API 函数 ——

/** upsert 被试 —— POST /api/v1/subjects */
export function createSubject(anonymousId: string): Promise<Subject> {
 const body: CreateSubjectRequest = { anonymous_id: anonymousId }
 return request<Subject>('/api/v1/subjects', {
 method: 'POST',
 body: JSON.stringify(body),
 })
}

/**拉取 active 实验列表 —— GET /api/v1/experiments */
export function listExperiments(): Promise<ListExperimentsResponse> {
 return request<ListExperimentsResponse>('/api/v1/experiments', {
 method: 'GET',
 })
}

/**提交作答 +触发 AI反馈 —— POST /api/v1/responses */
export function createResponse(
 payload: CreateResponseRequest,
): Promise<CreateResponseResponse> {
 return request<CreateResponseResponse>('/api/v1/responses', {
 method: 'POST',
 body: JSON.stringify(payload),
 })
}

/**拉取作答详情 —— GET /api/v1/responses/:id */
export function getResponse(id: string): Promise<ResponseDetail> {
 return request<ResponseDetail>(
 `/api/v1/responses/${encodeURIComponent(id)}`,
 { method: 'GET' },
 )
}

/**拉取被试历史 —— GET /api/v1/responses?subject_id=... */
export function listResponses(subjectId: string): Promise<ListResponsesResponse> {
 return request<ListResponsesResponse>(
 `/api/v1/responses?subject_id=${encodeURIComponent(subjectId)}`,
 { method: 'GET' },
 )
}
