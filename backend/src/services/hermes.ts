/**
 * Hermes client — Chat subsystem specific.
 *
 * Difference from src/hermes.ts (v0.2.0 demo generic chatCompletion):
 * - This wraps the experiment-program-generation workflow: system prompt + project context + send/receive + retry
 * - Wider end-to-end timeout (120s) to allow real inference
 * - Failures don't fall back to demo placeholder — throw HermesChatError so the route layer decides
 *
 * Calls hermes via container service name (AGENTS.md): http://hermes:8642
 * Prefers OpenAI-compatible endpoint (/v1/chat/completions), no direct ollama
 */

import { env } from '../env.js'

const DEFAULT_HERMES_URL = 'http://hermes:8642'
const REQUEST_TIMEOUT_MS = 120_000 // 120s for real inference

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
  /** End-to-end latency of a single call (ms), excluding retries */
  latencyMs: number
  /** Rough prompt tokens estimate (chars/4) */
  promptTokens: number
}

// ---------- System prompt (experiment-program-generation specific) ----------
//
// Locks output format so manifestExtractor can parse reliably.
// Key points:
// 1. Strict ===PROGRAM=== ... ===END=== / ===MANIFEST=== ... ===END=== two blocks
// 2. manifest must be valid JSON
// 3. program.js is single-file jsPsych-style: HTML head + body + script
// 4. Entry point must be defined (matches programValidator.hasTopLevelDefinition)

export const CHAT_SYSTEM_PROMPT = `你是 Hermes Agent —— 心理学实验/问卷协作助手。你和研究者协同设计一个单页 HTML 应用（jsPsych v8.x 风格），把它的源代码输出到 \`===PROGRAM===\` 块，把运行期元信息输出成 \`===MANIFEST===\` 块。

# 严格输出格式（不要输出 markdown 代码块标记）

===PROGRAM===
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>实验标题</title>
  <script src="https://unpkg.com/jspsych@8.2.3"></script>
  <script src="https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0"></script>
  <script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.1.0"></script>
  <link href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css" rel="stylesheet">
  <style>/* 自定义样式 */</style>
</head>
<body></body>
<script>
// 以 'function main(runtime, material) { ... }' 形式导出入口
function main(r, material) {
  const jsPsych = initJsPsych({
    on_finish: () => {
      const csv = jsPsych.data.get().csv();
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'data.csv';
      a.click();
    }
  });
  const timeline = [];
  jsPsych.run(timeline);
}
</script>
</html>
===END===
===MANIFEST===
{
  "materials_used": ["<material_id_1>", "<material_id_2>"],
  "entry_point": "main",
  "estimated_duration_sec": 120
}
===END===

# 关键约束

- 严格遵守两个 ===END=== 分隔符，不要把解释文字混在块里
- manifest 必须是合法 JSON（双引号、无尾逗号、字段名固定）
- program.js 必须是可独立运行的 HTML 文件
- 入口点用 \`function main(r, material)\` 形式（programValidator 用 \`new Function('r', 'material', program)\` 编译）
- materials_used 列出引用的素材 ID；如果不用素材，列空数组 []
- estimated_duration_sec 是预估全程秒数

# 解释

两个 ===END=== 块之外，你可以加 1-2 段简短中文解释，说明：
- 这次设计的关键决策（刺激类型、流程、变量）
- 还需要研究者补充什么（题目文本、被试筛选标准等）
- 任何你认为有风险的地方

# 不要做

- 不要在 program 块里用 \\\`\\\`\\\` 或 markdown 标记
- 不要把 manifest 写成 YAML
- 不要省略 ===END=== 分隔符
- 不要在 program 块里使用服务端代码（Node.js、fs、process）
- 不要尝试 fetch 外部 API（被试数据隐私）
`

// ---------- Internal: fetch with timeout ----------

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

// ---------- Internal: call OpenAI-compatible endpoint ----------

async function callOpenAICompatible(
  baseUrl: string,
  model: string,
  messages: ChatMessage[],
): Promise<ChatCallResult> {
  const url = `${baseUrl}/v1/chat/completions`
  const promptText = messages.map((m) => `${m.role}:${m.content}`).join('\n')
  const promptTokens = Math.ceil(promptText.length / 4) // rough estimate

  // 未指定 model 时不传这个字段 —— 让 hermes 走自己的默认，避免
  // 发送 "model": "any" 这种非法值导致上游 401。
  const body: Record<string, unknown> = {
    messages,
    // Generous max_tokens — a full HTML+jsPsych program can be 2000+ tokens
    max_tokens: 4096,
    temperature: 0.4,
  }
  if (model) body.model = model

  const t0 = Date.now()
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      // ⚠️ fix/chat-core-flow: 之前漏带 Authorization header，hermes 网关一律 401。
      // 跟 .env HERMES_API_KEY + hermes 的 API_SERVER_KEY 对齐。
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.HERMES_API_KEY}`,
      },
      body: JSON.stringify(body),
    },
    REQUEST_TIMEOUT_MS,
  )
  const latencyMs = Date.now() - t0

  if (!res.ok) {
    const body = await safeReadText(res)
    throw new HermesChatError(
      `hermes OpenAI endpoint returned ${res.status}: ${truncate(body, 200)}`,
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
    throw new HermesChatError(
      'hermes OpenAI response missing choices[0].message.content',
      url,
      res.status,
      json,
    )
  }

  return {
    text,
    model: json.model ?? (model || null),
    latencyMs,
    promptTokens,
  }
}

// ---------- Public API: send a chat (with system prompt) ----------

export interface ChatOptions {
  /** Model id — passed through to hermes; if not specified, hermes uses its default */
  model?: string
  /** Business context: injected at the end of the system prompt so hermes knows project state */
  projectContext?: {
    projectName: string
    projectDescription?: string | null
    appName?: string | null
    materials?: Array<{ id: string; kind: string; name: string }>
  }
}

export interface ChatWithMeta {
  text: string
  model: string | null
  latencyMs: number
  promptTokens: number
  /** Actual base URL used (for debug logs) */
  endpoint: string
}

/**
 * Send a chat (user message + auto system prompt + optional project context).
 * Single call: failures throw HermesChatError. Caller decides whether to retry / ask hermes to self-heal.
 */
export async function sendChat(
  userMessage: string,
  options: ChatOptions = {},
): Promise<ChatWithMeta> {
  if (typeof userMessage !== 'string' || userMessage.trim().length === 0) {
    throw new HermesChatError('userMessage must be a non-empty string', 'n/a')
  }

  const baseUrl = env.HERMES_URL ?? DEFAULT_HERMES_URL
  // hermes 自己有默认模型；这里不要硬塞 "any"（会被 OpenAI 协议当作非法 model 名）。
  // 未指定 model 时干脆不传这个字段，让 hermes 走自己的默认。
  const model = options.model ?? process.env.HERMES_MODEL ?? ''

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(options.projectContext) },
    { role: 'user', content: userMessage.trim() },
  ]

  const result = await callOpenAICompatible(baseUrl, model, messages)
  return { ...result, endpoint: `${baseUrl}/v1/chat/completions` }
}

// ---------- Internal: build system prompt with project context ----------

function buildSystemPrompt(
  ctx: ChatOptions['projectContext'],
): string {
  let prompt = CHAT_SYSTEM_PROMPT
  if (!ctx) return prompt

  // Append project context at the end of the system prompt
  const lines: string[] = ['', '# 当前项目上下文', '']
  lines.push(`项目名：${ctx.projectName}`)
  if (ctx.projectDescription) {
    lines.push(`项目描述：${ctx.projectDescription}`)
  }
  if (ctx.appName) {
    lines.push(`当前 app：${ctx.appName}`)
  }
  if (ctx.materials && ctx.materials.length > 0) {
    lines.push(`可用素材（${ctx.materials.length} 个）：`)
    for (const m of ctx.materials) {
      lines.push(`  - [${m.kind}] ${m.name} (id=${m.id})`)
    }
  } else {
    lines.push('可用素材：无')
  }

  return prompt + '\n' + lines.join('\n')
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
