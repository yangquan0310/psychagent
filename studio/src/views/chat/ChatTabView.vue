<script setup lang="ts">
/**
 * ChatTabView —— "AI 协作" tab 容器（v0.3.4+ Channel 架构）
 *
 * 布局：左侧 channel 列表（ChannelList，可折叠）+ 中间消息流（MessageStream）+ 右侧 preview / code 双面板
 *
 * v0.3.4+：使用 channel API 替代 session API
 * - ChannelList 替代 ChatSidebar
 * - MessageStream 替代 ChatMessageList + ChatComposer
 * - SSE 实时推送替代轮询
 */

import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

import ChannelList from '@/components/chat/ChannelList.vue'
import MessageStream from '@/components/chat/MessageStream.vue'
import ArtifactPreview from '@/components/chat/ArtifactPreview.vue'
import ProgramCodePanel from '@/views/chat/ProgramCodePanel.vue'
import type { ChatMessage } from '@/api/chat'

const route = useRoute()

const projectId = computed<string>(() => String(route.params.id ?? ''))

const activeChannelId = ref<string | null>(null)

/** sidebar 折叠态：true → 48px，false → 220px */
const sidebarCollapsed = ref<boolean>(false)
function onSidebarCollapsedChange(v: boolean): void {
  sidebarCollapsed.value = v
}

/** 当前 channel 的最新消息（用于右侧 preview） */
const latestMessage = ref<ChatMessage | null>(null)

function onChannelSelect(channelId: string): void {
  activeChannelId.value = channelId
  latestMessage.value = null
}

function onChannelDelete(_channelId: string): void {
  activeChannelId.value = null
  latestMessage.value = null
}
</script>

<template>
  <div :class="['chat-tab', { 'sidebar-collapsed': sidebarCollapsed }]">
    <ChannelList
      :project-id="projectId"
      class="chat-sidebar"
      :collapsed="sidebarCollapsed"
      @update:collapsed="onSidebarCollapsedChange"
      @select="onChannelSelect"
      @delete="onChannelDelete"
    />

    <section class="chat-main">
      <template v-if="activeChannelId">
        <div class="messages-wrap">
          <MessageStream :project-id="projectId" :channel-id="activeChannelId" />
        </div>
      </template>
      <div v-else class="empty">
        <p>还没有 AI 协作频道</p>
        <p class="empty-sub">在左侧点击"新频道"，让 Hermes 帮你生成 program.js</p>
      </div>
    </section>

    <aside class="chat-aside">
      <div class="preview-pane">
        <ArtifactPreview :message="latestMessage" />
      </div>
      <div class="code-pane">
        <ProgramCodePanel :message="latestMessage" />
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
