/**
 * Chat API —— v0.3.4+ Channel 架构
 *
 * 契约（gateway v0.3.4+）：
 * Channel CRUD：
 *   GET    /api/projects/:pid/channels
 *         → 200 { channels: ChatChannel[] }
 *   POST   /api/projects/:pid/channels
 *         body: { app_id? }
 *         → 201 { channel: ChatChannel }
 *   GET    /api/projects/:pid/channels/:cid
 *         → 200 { channel: ChatChannel }
 *   PATCH  /api/projects/:pid/channels/:cid
 *         body: { title?, status? }
 *         → 200 { channel: ChatChannel }
 *   DELETE /api/projects/:pid/channels/:cid
 *         → 204
 *
 * Message：
 *   GET    /api/channels/:cid/messages
 *         → 200 { messages: ChatMessage[] }
 *   POST   /api/channels/:cid/messages
 *         body: { content, attachments?: File[] }
 *         → 202 { message_id, channel_id, status: 'accepted' }
 *   DELETE /api/channels/:cid/messages/:mid
 *         → 204
 *
 * SSE（Server-Sent Events）：
 *   GET    /api/channels/:cid/messages?stream=true
 *         → SSE stream of { event: 'message', data: ChatMessage }
 *
 * 兼容层（v0.3.x 旧 API）：
 *   POST /api/projects/:id/chat/sessions → 410 Gone
 *   POST /api/projects/:id/chat/sessions/:sid/messages → 410 Gone
 */

import { apiFetch, getToken } from '@/lib/apiClient'

// ============================================================
// 类型定义
// ============================================================

/** v0.3.4+ Channel 行 */
export interface ChatChannel {
  id: string
  project_id: string
  app_id: string | null
  owner_id: string
  hermes_webhook_name: string
  status: 'active' | 'idle' | 'error' | 'archived'
  last_active_at: string | null
  title: string | null
  meta: Record<string, unknown>
  created_at: string
  updated_at: string
}

/** @deprecated v0.3.4+ 使用 ChatChannel */
export type ChatSession = ChatChannel

/** v0.3.4+ Message 行 */
export interface ChatMessage {
  id: string
  channel_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  attachments: unknown
  status: 'pending' | 'ready' | 'error'
  created_at: string
}

/** 消息附件 */
export interface MessageAttachment {
  id: string
  message_id: string
  material_id: string | null
  name: string
  kind: 'image' | 'audio' | 'video' | 'json' | 'text' | 'pdf' | 'other'
  content_type: string | null
  size_bytes: number | null
  meta: Record<string, unknown>
  created_at: string
}

/** 发送消息响应（异步 202） */
export interface SendMessageResponse {
  user_message: ChatMessage
  assistant_message: ChatMessage
}

// ============================================================
// Channel CRUD
// ============================================================

function channelUrl(projectId: string, suffix: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/channels/${suffix}`
}

function channelListUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/channels`
}

/**
 * 列出 project 下的 channels
 */
export function listChannels(projectId: string): Promise<{ channels: ChatChannel[] }> {
  return apiFetch(channelListUrl(projectId), { method: 'GET' })
}

/**
 * 创建新 channel
 */
export function createChannel(
  projectId: string,
  appId?: string | null,
): Promise<{ channel: ChatChannel }> {
  return apiFetch(channelListUrl(projectId), {
    method: 'POST',
    body: appId ? { app_id: appId } : {},
  })
}

/**
 * 获取单个 channel
 */
export function getChannel(
  projectId: string,
  channelId: string,
): Promise<{ channel: ChatChannel }> {
  return apiFetch(channelUrl(projectId, channelId), { method: 'GET' })
}

/**
 * 更新 channel（title / status）
 */
export function updateChannel(
  projectId: string,
  channelId: string,
  patch: { title?: string; status?: 'active' | 'idle' | 'error' | 'archived' },
): Promise<{ channel: ChatChannel }> {
  return apiFetch(channelUrl(projectId, channelId), {
    method: 'PATCH',
    body: patch,
  })
}

/**
 * 删除 channel（级联清 messages + unsubscribe hermes webhook）
 */
export function deleteChannel(projectId: string, channelId: string): Promise<void> {
  return apiFetch<void>(channelUrl(projectId, channelId), { method: 'DELETE' })
}

// ============================================================
// Message CRUD
// ============================================================

function messageListUrl(projectId: string, channelId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/channels/${encodeURIComponent(channelId)}/messages`
}

function messageStreamUrl(projectId: string, channelId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/channels/${encodeURIComponent(channelId)}/messages/stream`
}

function messageUrl(projectId: string, channelId: string, messageId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`
}

/**
 * 列出 channel 的消息
 */
export function listMessages(projectId: string, channelId: string): Promise<{ messages: ChatMessage[] }> {
  return apiFetch(messageListUrl(projectId, channelId), { method: 'GET' })
}

/**
 * 发送消息（异步 202）
 *
 * 支持 multipart 附件：
 * - content: text（必填）
 * - attachments: File[]（可选）
 */
export function sendMessage(
  projectId: string,
  channelId: string,
  content: string,
  attachments?: File[],
): Promise<SendMessageResponse> {
  if (attachments && attachments.length > 0) {
    // multipart/form-data
    const formData = new FormData()
    formData.append('content', content)
    for (const file of attachments) {
      formData.append('attachments[]', file)
    }
    return apiFetch(messageListUrl(projectId, channelId), {
      method: 'POST',
      body: formData,
    })
  }

  // JSON
  return apiFetch(messageListUrl(projectId, channelId), {
    method: 'POST',
    body: { content },
  })
}

/**
 * 流式发送消息（SSE）
 *
 * 返回 EventSource 连接，实时接收 Hermes 的响应内容。
 * 
 * 用法：
 * ```ts
 * const { eventSource, close } = sendStreamMessage(projectId, channelId, content)
 * 
 * eventSource.addEventListener('message', (e) => {
 *   const data = JSON.parse(e.data)
 *   switch (data.type) {
 *     case 'content':
 *       // 流式内容
 *       break
 *     case 'done':
 *       // 完成
 *       break
 *     case 'error':
 *       // 错误
 *       break
 *   }
 * })
 * 
 * // 关闭连接
 * close()
 * ```
 */
export function sendStreamMessage(
  projectId: string,
  channelId: string,
  content: string,
): { eventSource: { addEventListener: (type: string, handler: (e: any) => void) => void }; close: () => void } {
  const token = getToken()
  const baseUrl = import.meta.env.VITE_API_BASE_URL || ''
  const url = `${baseUrl}${messageStreamUrl(projectId, channelId)}${token ? `?token=${token}` : ''}`

  const listeners: Record<string, ((e: any) => void)[]> = {}
  let aborted = false
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null

  const eventSource = {
    addEventListener(type: string, handler: (e: any) => void) {
      if (!listeners[type]) listeners[type] = []
      listeners[type].push(handler)
    },
  }

  function dispatch(type: string, data: string) {
    const handlers = listeners[type] ?? []
    for (const h of handlers) h({ data })
  }

  async function run() {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ content }),
      })

      if (!res.ok) {
        dispatch('error', JSON.stringify({ message: `HTTP ${res.status}` }))
        return
      }

      reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (!aborted) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const lines = buffer.split('\n')
        buffer = lines.pop()!

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            dispatch('message', line.slice(6))
          }
        }
      }

      if (buffer.startsWith('data: ')) {
        dispatch('message', buffer.slice(6))
      }
    } catch (err) {
      if (!aborted) {
        console.error('[SSE] Stream error:', err)
        dispatch('error', JSON.stringify({ message: (err as Error).message || '连接失败' }))
      }
    }
  }

  run()

  return {
    eventSource,
    close: () => {
      aborted = true
      reader?.cancel()
    },
  }
}

/**
 * 删除消息
 */
export function deleteMessage(projectId: string, channelId: string, messageId: string): Promise<void> {
  return apiFetch<void>(messageUrl(projectId, channelId, messageId), { method: 'DELETE' })
}

// ============================================================
// SSE（Server-Sent Events）
// ============================================================

/**
 * 创建 SSE 连接，订阅 channel 的新消息
 *
 * 用法：
 * ```ts
 * const unsubscribe = subscribeToMessages(projectId, channelId, (message) => {
 *   console.log('New message:', message)
 *   // 渲染消息...
 * })
 *
 * // 断开连接
 * unsubscribe()
 * ```
 *
 * @param projectId project ID
 * @param channelId channel ID
 * @param onMessage 收到新消息时的回调
 * @param onError 错误回调（可选）
 * @returns 取消订阅函数
 */
export function subscribeToMessages(
  projectId: string,
  channelId: string,
  onMessage: (message: ChatMessage) => void,
  onError?: (error: Event) => void,
): () => void {
  const token = getToken()
  const baseUrl = import.meta.env.VITE_API_BASE_URL || ''
  const url = `${baseUrl}/api/projects/${encodeURIComponent(projectId)}/channels/${encodeURIComponent(channelId)}/messages?stream=true${token ? `&token=${token}` : ''}`

  const eventSource = new EventSource(url)

  eventSource.addEventListener('message', (event) => {
    try {
      const message = JSON.parse(event.data) as ChatMessage
      onMessage(message)
    } catch (err) {
      console.error('[SSE] Failed to parse message:', err)
    }
  })

  eventSource.addEventListener('error', (error) => {
    console.error('[SSE] Connection error:', error)
    onError?.(error)
  })

  // 返回取消订阅函数
  return () => {
    eventSource.close()
  }
}

// ============================================================
// 兼容层（v0.3.x 旧 API）
// ============================================================

/** @deprecated v0.3.4+ 使用 listChannels */
export function listChatSessions(_projectId: string): Promise<{ sessions: never[] }> {
  return Promise.resolve({ sessions: [] })
}

/** @deprecated v0.3.4+ 使用 createChannel */
export async function createChatSession(
  projectId: string,
  appId?: string | null,
): Promise<{ session: ChatChannel }> {
  const res = await createChannel(projectId, appId)
  return { session: res.channel }
}

/** @deprecated v0.3.4+ 使用 deleteChannel */
export function apiDeleteSession(
  projectId: string,
  sessionId: string,
): Promise<void> {
  return deleteChannel(projectId, sessionId)
}

/** @deprecated v0.3.4+ 使用 listMessages */
export function listChatMessages(
  projectId: string,
  channelId: string,
): Promise<{ messages: ChatMessage[] }> {
  return listMessages(projectId, channelId)
}

/** @deprecated v0.3.4+ 使用 sendMessage（异步 202） */
export function sendChatMessage(
  projectId: string,
  channelId: string,
  content: string,
): Promise<SendMessageResponse> {
  return sendMessage(projectId, channelId, content)
}
