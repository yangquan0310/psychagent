/**
 * Chat store —— 单 project 内的 chat sessions / 当前 messages / 发送
 *
 * 设计：
 * - 一个 store 管所有 project 的 sessions（Map<projectId, ChatSession[]>）
 * - 当前激活的 session id 单独存
 * - 消息按 session 分组（Map<sessionId, ChatMessage[]>）
 * - 发送中状态、最后错误单独存
 *
 * 不缓存 assistant attachments 的解析结果 —— 视图组件自己 parse
 */

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import {
  apiDeleteSession,
  createChatSession,
  listChatMessages,
  listChatSessions,
  sendChatMessage,
  type ChatMessage,
  type ChatSession,
  type SendMessageResponse,
} from '@/api/chat'
import { ApiError } from '@/lib/apiClient'

export const useChatStore = defineStore('chat', () => {
  // -------- 状态 --------
  const sessionsByProject = ref<Record<string, ChatSession[]>>({})
  const messagesBySession = ref<Record<string, ChatMessage[]>>({})
  const activeSessionId = ref<string | null>(null)

  const loadingSessions = ref<boolean>(false)
  const loadingMessages = ref<boolean>(false)
  const sending = ref<boolean>(false)
  const lastError = ref<string>('')

  // -------- 派生 --------
  const activeProjectId = ref<string | null>(null)
  const activeSessions = computed<ChatSession[]>(() => {
    const pid = activeProjectId.value
    if (!pid) return []
    return sessionsByProject.value[pid] ?? []
  })
  const activeMessages = computed<ChatMessage[]>(() => {
    const sid = activeSessionId.value
    if (!sid) return []
    return messagesBySession.value[sid] ?? []
  })

  // -------- 操作 --------
  function setActiveProject(projectId: string | null): void {
    activeProjectId.value = projectId
    // 切换 project 时清空 active session
    activeSessionId.value = null
  }

  async function refreshSessions(projectId: string): Promise<void> {
    loadingSessions.value = true
    lastError.value = ''
    try {
      const res = await listChatSessions(projectId)
      sessionsByProject.value = {
        ...sessionsByProject.value,
        [projectId]: res.sessions,
      }
    } catch (err) {
      lastError.value =
        err instanceof ApiError ? err.message : (err as Error).message
    } finally {
      loadingSessions.value = false
    }
  }

  async function createSession(projectId: string): Promise<ChatSession | null> {
    lastError.value = ''
    try {
      const res = await createChatSession(projectId)
      const newSession = res.session
      const existing = sessionsByProject.value[projectId] ?? []
      sessionsByProject.value = {
        ...sessionsByProject.value,
        [projectId]: [newSession, ...existing],
      }
      activeSessionId.value = newSession.id
      messagesBySession.value = {
        ...messagesBySession.value,
        [newSession.id]: [],
      }
      return newSession
    } catch (err) {
      lastError.value =
        err instanceof ApiError ? err.message : (err as Error).message
      return null
    }
  }

  async function selectSession(sessionId: string): Promise<void> {
    activeSessionId.value = sessionId
    // 已加载过消息就不重复拉
    if (messagesBySession.value[sessionId]) return
    await loadMessages(sessionId)
  }

  async function loadMessages(sessionId: string): Promise<void> {
    const projectId = activeProjectId.value
    if (!projectId) return
    loadingMessages.value = true
    lastError.value = ''
    try {
      const res = await listChatMessages(projectId, sessionId)
      messagesBySession.value = {
        ...messagesBySession.value,
        [sessionId]: res.messages,
      }
    } catch (err) {
      lastError.value =
        err instanceof ApiError ? err.message : (err as Error).message
    } finally {
      loadingMessages.value = false
    }
  }

  async function sendMessage(content: string): Promise<SendMessageResponse | null> {
    const projectId = activeProjectId.value
    const sessionId = activeSessionId.value
    if (!projectId || !sessionId) {
      lastError.value = '请先选择或创建会话'
      return null
    }
    sending.value = true
    lastError.value = ''
    try {
      const res = await sendChatMessage(projectId, sessionId, content)
      // v0.3.4+：异步 API 返回 202，消息通过 SSE 推送
      // 这里只添加用户消息到缓存，助手消息通过 SSE 推送
      const existing = messagesBySession.value[sessionId] ?? []
      const userMessage: ChatMessage = {
        id: res.message_id,
        channel_id: res.channel_id,
        role: 'user',
        content,
        attachments: [],
        status: 'ready',
        created_at: new Date().toISOString(),
      }
      messagesBySession.value = {
        ...messagesBySession.value,
        [sessionId]: [...existing, userMessage],
      }
      return res
    } catch (err) {
      lastError.value =
        err instanceof ApiError ? err.message : (err as Error).message
      return null
    } finally {
      sending.value = false
    }
  }

  function reset(): void {
    sessionsByProject.value = {}
    messagesBySession.value = {}
    activeSessionId.value = null
    activeProjectId.value = null
    lastError.value = ''
  }

  /**
   * 删除 session（级联清 messages）
   *
   * - 删前在 list 里移除（乐观更新；后端失败时由 reload 校正）
   * - 删后清理 messagesBySession 对应缓存
   * - 若被删的正是 active：尝试指到第一个剩余 session；没剩余就置 null
   *
   * @returns true 成功；false 失败（lastError 有消息）
   */
  async function deleteSession(sessionId: string): Promise<boolean> {
    const projectId = activeProjectId.value
    if (!projectId) {
      lastError.value = '当前没有激活的 project'
      return false
    }
    const wasActive = activeSessionId.value === sessionId

    // 1) 乐观更新本地 list
    const existing = sessionsByProject.value[projectId] ?? []
    sessionsByProject.value = {
      ...sessionsByProject.value,
      [projectId]: existing.filter((s) => s.id !== sessionId),
    }
    // 2) 清理消息缓存
    const nextMessages = { ...messagesBySession.value }
    delete nextMessages[sessionId]
    messagesBySession.value = nextMessages

    // 3) 若被删的正是 active —— 先把 active 指走
    if (wasActive) {
      const remaining = sessionsByProject.value[projectId] ?? []
      const next = remaining[0]?.id ?? null
      activeSessionId.value = next
      // 主动把新 active 的消息拉一下（若还没缓存）
      if (next && !messagesBySession.value[next]) {
        void loadMessages(next)
      }
    }

    // 4) 调后端
    lastError.value = ''
    try {
      await apiDeleteSession(projectId, sessionId)
      return true
    } catch (err) {
      lastError.value =
        err instanceof ApiError ? err.message : (err as Error).message
      // 失败回滚：刷一次服务端 list
      void refreshSessions(projectId)
      return false
    }
  }

  return {
    // state
    sessionsByProject,
    messagesBySession,
    activeSessionId,
    activeProjectId,
    loadingSessions,
    loadingMessages,
    sending,
    lastError,
    // derived
    activeSessions,
    activeMessages,
    // actions
    setActiveProject,
    refreshSessions,
    createSession,
    selectSession,
    loadMessages,
    sendMessage,
    deleteSession,
    reset,
  }
})
