<script setup lang="ts">
/**
 * ChatTabView —— "AI 协作" tab 容器
 * 布局：左侧 session 列表（ChatSidebar，可折叠）+ 中间消息区 + 右侧 preview / code 双面板
 *
 * 会话切换走 store 状态（与项目详情页 4 个 tab 一致），不依赖路由参数。
 * 见 ChatSidebar.vue 注释（之前 router.push 到 /projects/<id>/chat/<sessionId> 没有对应路由 → 404）。
 */

import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import ChatComposer from '@/views/chat/ChatComposer.vue'
import ChatMessageList from '@/views/chat/ChatMessageList.vue'
import ChatSidebar from '@/views/chat/ChatSidebar.vue'
import ProgramCodePanel from '@/views/chat/ProgramCodePanel.vue'
import ProgramPreview from '@/views/chat/ProgramPreview.vue'
import { useChatStore } from '@/stores/chat'
import type { ChatMessage } from '@/api/chat'

const route = useRoute()
const chatStore = useChatStore()

const projectId = computed<string>(() => String(route.params.id ?? ''))

const activeSessionId = computed<string | null>(() => chatStore.activeSessionId)
const activeMessages = computed<ChatMessage[]>(() => chatStore.activeMessages)

/** sidebar 折叠态：true → 48px，false → 220px */
const sidebarCollapsed = ref<boolean>(false)
function onSidebarCollapsedChange(v: boolean): void {
  sidebarCollapsed.value = v
}

/** 当前最新一条带 attachments 的 assistant 消息（用于右侧 program 预览） */
const latestAssistantWithAttachment = computed<ChatMessage | null>(() => {
  for (let i = activeMessages.value.length - 1; i >= 0; i--) {
    const m = activeMessages.value[i]
    if (m && m.role === 'assistant' && m.attachments) return m
  }
  return null
})

async function ensureSessionSelected(): Promise<void> {
  // 若有 sessions 但都没激活 → 激活第一个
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
  () => projectId.value,
  async () => {
    chatStore.setActiveProject(projectId.value)
    await chatStore.refreshSessions(projectId.value)
    await ensureSessionSelected()
  },
)
</script>

<template>
  <div :class="['chat-tab', { 'sidebar-collapsed': sidebarCollapsed }]">
    <ChatSidebar
      :project-id="projectId"
      class="chat-sidebar"
      :collapsed="sidebarCollapsed"
      @update:collapsed="onSidebarCollapsedChange"
    />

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
      <div class="preview-pane">
        <ProgramPreview :message="latestAssistantWithAttachment" />
      </div>
      <div class="code-pane">
        <ProgramCodePanel :message="latestAssistantWithAttachment" />
      </div>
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
  transition: grid-template-columns var(--duration-base) var(--ease-out);
}
.chat-tab.sidebar-collapsed {
  grid-template-columns: 48px minmax(0, 1fr) minmax(360px, 40%);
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
  background: transparent;
  border: none;
  border-radius: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.preview-pane {
  flex: 1 1 0;
  min-height: 0;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.code-pane {
  flex: 1 1 0;
  min-height: 0;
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
