/**
 * Hermes Agent客户端
 *
 *容器内 base URL：http://hermes:8642
 *端点策略（dual-endpoint fallback）：
 *1. POST /v1/chat/completions (OpenAI兼容，优先)
 *2. POST /api/chat (Nous Research 原生，回退)
 * 超时：60s（fetch + AbortController）
 *
 * 不引第三方 LLM SDK：直接用 fetch + AbortController。
 */

const DEFAULT_HERMES_URL = 'http://hermes:8642'
const REQUEST_TIMEOUT_MS =60_000

// ----------错误类型 ----------

export class HermesError extends Error {
 readonly endpoint: string
 readonly status: number | null
 readonly cause?: unknown

 constructor(message: string, endpoint: string, status: number | null = null, cause?: unknown) {
 super(message)
 this.name = 'HermesError'
 this.endpoint = endpoint
 this.status = status
 this.cause = cause
 }
}

// ---------- 配置 ----------

function getHermesUrl(): string {
 return process.env.HERMES_URL ?? DEFAULT_HERMES_URL
}

// ---------- fetch辅助（带超时） ----------

async function fetchWithTimeout(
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

// ---------- 类型定义（不引 SDK，简化结构） ----------

export interface ChatMessage {
 role: 'system' | 'user' | 'assistant'
 content: string
}

export interface ChatCompletionResult {
 text: string
 model: string | null
 raw: unknown
}

// ----------内部：OpenAI兼容端点 ----------

async function tryOpenAIEndpoint(
 baseUrl: string,
 model: string,
 messages: ChatMessage[],
 maxTokens: number,
): Promise<ChatCompletionResult> {
 const url = `${baseUrl}/v1/chat/completions`
 const res = await fetchWithTimeout(
 url,
 {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
 },
 REQUEST_TIMEOUT_MS,
 )

 if (!res.ok) {
 const body = await safeReadText(res)
 throw new HermesError(
 `hermes OpenAI endpoint returned ${res.status}: ${truncate(body,200)}`,
 url,
 res.status,
 )
 }

 const json = (await res.json()) as {
 choices?: Array<{ message?: { content?: string } }>
 model?: string
 }

 const text = json.choices?.[0]?.message?.content
 if (typeof text !== 'string') {
 throw new HermesError('hermes OpenAI response missing choices[0].message.content', url, res.status)
 }
 return { text, model: json.model ?? model, raw: json }
}

// ----------内部：Nous Research 原生端点 ----------

async function tryNousEndpoint(
 baseUrl: string,
 model: string,
 messages: ChatMessage[],
 maxTokens: number,
): Promise<ChatCompletionResult> {
 const url = `${baseUrl}/api/chat`
 //兼容多数 Nous风格代理：messages数组 + 可选 model
 const res = await fetchWithTimeout(
 url,
 {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
 },
 REQUEST_TIMEOUT_MS,
 )

 if (!res.ok) {
 const body = await safeReadText(res)
 throw new HermesError(
 `hermes Nous endpoint returned ${res.status}: ${truncate(body,200)}`,
 url,
 res.status,
 )
 }

 const json = (await res.json()) as {
 // OpenAI兼容回退（如果代理也实现了同样形状）
 choices?: Array<{ message?: { content?: string } }>
 //经典 Ollama风格
 message?: { content?: string }
 response?: string
 model?: string
 }

 let text: string | undefined
 if (json.choices?.[0]?.message?.content) {
 text = json.choices[0].message.content
 } else if (json.message?.content) {
 text = json.message.content
 } else if (typeof json.response === 'string') {
 text = json.response
 }

 if (typeof text !== 'string') {
 throw new HermesError('hermes Nous response missing message content', url, res.status)
 }
 return { text, model: json.model ?? model, raw: json }
}

// ----------公开 API：调 Hermes拿回复（带 dual-endpoint fallback） ----------

/**
 *调 Hermes拿 AI 回复文本。
 *优先 OpenAI兼容端点，失败回退 Nous 原生端点。
 *全部失败抛 HermesError。
 */
export async function chatCompletion(
 messages: ChatMessage[],
 options: { model?: string; maxTokens?: number } = {},
): Promise<ChatCompletionResult> {
 const baseUrl = getHermesUrl()
 const model = options.model ?? 'any'
 const maxTokens = options.maxTokens ??300

 //1)优先 OpenAI兼容端点
 try {
 return await tryOpenAIEndpoint(baseUrl, model, messages, maxTokens)
 } catch (err) {
 if (err instanceof HermesError) {
 console.warn('[hermes] OpenAI endpoint failed, falling back to Nous:', err.message)
 } else {
 console.warn('[hermes] OpenAI endpoint threw, falling back to Nous:', String(err))
 }
 }

 //2) 回退到 Nous 原生端点
 return await tryNousEndpoint(baseUrl, model, messages, maxTokens)
}

/**
 * Hermes容器是否在跑。
 * 不强制200 —— 只要连得上且不是5xx就算 up。
 */
export async function pingHermes(): Promise<boolean> {
 const url = getHermesUrl()
 // /health优先；没有就 /v1/models；都没有就用 base URL
 const candidates = [`${url}/health`, `${url}/v1/models`, url]
 for (const candidate of candidates) {
 try {
 const res = await fetchWithTimeout(candidate, { method: 'GET' },5_000)
 if (res.status <500) return true
 } catch {
 //继续试下一个
 }
 }
 return false
}

/**
 * demo 占位回复 —— 当 Hermes 调用失败时使用，让 demo端到端跑通
 */
export const DEMO_FALLBACK_REPLY =
 '（demo 占位反馈：Hermes 调用未成功，但闭环已走通。请检查 hermes容器日志。）'

// ----------工具 ----------

async function safeReadText(res: Response): Promise<string> {
 try {
 return await res.text()
 } catch {
 return ''
 }
}

function truncate(s: string, max: number): string {
 return s.length <= max ? s : `${s.slice(0, max)}…`
}

/**
 *截断长文本（审计库只存摘要）
 */
export function excerpt(s: string, max =500): string {
 if (s.length <= max) return s
 return s.slice(0, max) + `…[truncated ${s.length - max} chars]`
}
