<script setup lang="ts">
/**
 * ChatTabView —— "AI 协作" tab 容器
 * 布局：左侧 session 列表（ChatSidebar）+ 主区（消息列表 + 发送框 + 程序预览）
 *
 * 进入逻辑：
 * - 如果 URL 带 :sessionId → 选中那个 session
 * - 否则用 store.activeSessionId；若没有则显示空状态
 */

import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'

import ChatComposer from '@/views/chat/ChatComposer.vue'
import ChatMessageList from '@/views/chat/ChatMessageList.vue'
import ChatSidebar from '@/views/chat/ChatSidebar.vue'
import ProgramPreview from '@/views/chat/ProgramPreview.vue'
import { useChatStore } from '@/stores/chat'
import type { ChatMessage } from '@/api/chat'

const route = useRoute()
const chatStore = useChatStore()

const projectId = computed<string>(() => String(route.params.id ?? ''))
const urlSessionId = computed<string | null>(() => {
  const raw = route.params.sessionId
  return typeof raw === 'string' && raw.length > 0 ? raw : null
})

const activeSessionId = computed<string | null>(() => chatStore.activeSessionId)
const activeMessages = computed<ChatMessage[]>(() => chatStore.activeMessages)

/** 当前最新一条带 attachments 的 assistant 消息（用于右侧 program 预览） */
const latestAssistantWithAttachment = computed<ChatMessage | null>(() => {
  for (let i = activeMessages.value.length - 1; i >= 0; i--) {
    const m = activeMessages.value[i]
    if (m && m.role === 'assistant' && m.attachments) return m
  }
  return null
})

async function ensureSessionSelected(): Promise<void> {
  if (urlSessionId.value && urlSessionId.value !== activeSessionId.value) {
    await chatStore.selectSession(urlSessionId.value)
    return
  }
  // 无 URL session id：若有 sessions 但都没激活 → 激活第一个
  if (!activeSessionId.value && chatStore.activeSessions.length > 0) {
    const first = chatStore.activeSessions[0]
    if (first) {
      await chatStore.selectSession(first.id)
    }
  }
}

onMounted(async () => {
  chatStore.setActiveProject(projectId.value)
  await chatStore.refreshSessions(projectId.value)
  await ensureSessionSelected()
})

watch(
  () => [projectId.value, urlSessionId.value] as const,
  async () => {
    chatStore.setActiveProject(projectId.value)
    await chatStore.refreshSessions(projectId.value)
    await ensureSessionSelected()
  },
)
</script>

<template>
  <div class="chat-tab">
    <ChatSidebar :project-id="projectId" class="chat-sidebar" />

    <section class="chat-main">
      <template v-if="activeSessionId">
        <div class="messages-wrap">
          <ChatMessageList :messages="activeMessages" />
        </div>
        <div class="composer-wrap">
          <ChatComposer />
        </div>
      </template>
      <div v-else class="empty">
        <p>还没有 AI 协作会话</p>
        <p class="empty-sub">在左侧点击"开始新会话"，让 Hermes 帮你生成 program.js</p>
      </div>
    </section>

    <aside class="chat-aside">
      <ProgramPreview :message="latestAssistantWithAttachment" />
    </aside>
  </div>
</template>

<style scoped>
.chat-tab {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) minmax(360px, 40%);
  gap: 0.75rem;
  min-height: 0;
  height: calc(100vh - 200px);
}
.chat-sidebar {
  min-height: 0;
}
.chat-main {
  display: flex;
  flex-direction: column;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  min-height: 0;
  overflow: hidden;
}
.messages-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.composer-wrap {
  border-top: 1px solid #e5e7eb;
  background: #fafafa;
  flex-shrink: 0;
}
.empty {
  margin: auto;
  text-align: center;
  color: #64748b;
}
.empty-sub {
  color: #94a3b8;
  font-size: 0.9rem;
  margin-top: 0.5rem;
}
.chat-aside {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

@media (max-width: 1100px) {
  .chat-tab {
    grid-template-columns: 200px minmax(0, 1fr);
    height: auto;
  }
  .chat-aside {
    grid-column: 1 / -1;
    min-height: 320px;
  }
}
</style>
