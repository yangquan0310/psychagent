/**
 * Chat API —— 研究者 ↔ Hermes 协同生成 program.js
 * 契约（gateway v0.3.0+）：
 *   GET    /api/projects/:id/chat/sessions
 *         → 200 { sessions: ChatSession[] }
 *   POST   /api/projects/:id/chat/sessions
 *         body: { app_id? }
 *         → 201 { session: ChatSession }
 *   DELETE /api/projects/:id/chat/sessions/:sid
 *         → 204（级联清 messages；引用此 session 的 app_versions.source_chat_id 置 NULL）
 *   GET    /api/projects/:id/chat/sessions/:sid/messages
 *         → 200 { messages: ChatMessage[] }
 *   POST   /api/projects/:id/chat/sessions/:sid/messages
 *         body: { content }
 *         → 200 {
 *             user_message, assistant_message,
 *             program_js?, manifest?, valid, error?, hermes_meta
 *           }
 */

import { apiFetch } from '@/lib/apiClient'

export interface ChatSession {
  id: string
  project_id: string
  app_id: string | null
  created_at: string
}

/** 解析后的 assistant attachments —— 后端 jsonb 列 */
export interface ChatAttachment {
  program_js: string | null
  manifest: ChatManifest | null
  valid: boolean
  validation_error: string | null
  hermes_meta: {
    latency_ms: number
    model: string | null
    prompt_tokens: number
  }
  explanation: string | null
}

export interface ChatManifest {
  materials_used: string[]
  entry_point: string
  estimated_duration_sec: number
}

export interface ChatMessage {
  id: string
  session_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  /** 后端 jsonb 字段，原始结构 */
  attachments: unknown
  created_at: string
}

export interface HermesMeta {
  latency_ms: number
  model: string | null
  prompt_tokens: number
}

export interface SendMessageResponse {
  user_message: ChatMessage
  assistant_message: ChatMessage
  program_js: string | null
  manifest: ChatManifest | null
  valid: boolean
  error: string | null
  hermes_meta: HermesMeta
}

function url(projectId: string, suffix: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/chat/${suffix}`
}

export function listChatSessions(projectId: string): Promise<{ sessions: ChatSession[] }> {
  return apiFetch(url(projectId, 'sessions'), { method: 'GET' })
}

export function createChatSession(
  projectId: string,
  appId?: string | null,
): Promise<{ session: ChatSession }> {
  return apiFetch(url(projectId, 'sessions'), {
    method: 'POST',
    body: appId ? { app_id: appId } : {},
  })
}

/**
 * 删除 chat session（级联清 messages）
 * 后端 204 No Content；fetch 走 apiFetch，204 时返回 undefined
 */
export function apiDeleteSession(
  projectId: string,
  sessionId: string,
): Promise<void> {
  return apiFetch<void>(
    url(projectId, `sessions/${encodeURIComponent(sessionId)}`),
    { method: 'DELETE' },
  )
}

export function listChatMessages(
  projectId: string,
  sessionId: string,
): Promise<{ messages: ChatMessage[] }> {
  return apiFetch(url(projectId, `sessions/${encodeURIComponent(sessionId)}/messages`), {
    method: 'GET',
  })
}

export function sendChatMessage(
  projectId: string,
  sessionId: string,
  content: string,
): Promise<SendMessageResponse> {
  return apiFetch(url(projectId, `sessions/${encodeURIComponent(sessionId)}/messages`), {
    method: 'POST',
    body: { content },
  })
}
