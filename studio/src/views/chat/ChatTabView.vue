<script setup lang="ts">
/**
 * ChatTabView —— "AI 协作" tab 容器（v0.3.4+ Channel 架构）
 *
 * 布局：左侧 channel 列表（ChannelList，可折叠）+ 中间消息流（MessageStream）+ 右侧 preview / code 双面板
 */

import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

import ChannelList from '@/components/chat/ChannelList.vue'
import ArtifactPreview from '@/components/chat/ArtifactPreview.vue'
import ProgramCodePanel from '@/views/chat/ProgramCodePanel.vue'
import ProgramPreview from '@/views/chat/ProgramPreview.vue'
import { sendMessage, listMessages } from '@/api/chat'
import type { ChatMessage } from '@/api/chat'

const route = useRoute()

const projectId = computed<string>(() => String(route.params.id ?? ''))

const activeChannelId = ref<string | null>(null)
const messages = ref<ChatMessage[]>([])

/** sidebar 折叠态 */
const sidebarCollapsed = ref<boolean>(false)
function onSidebarCollapsedChange(v: boolean): void {
  sidebarCollapsed.value = v
}

/** 当前 channel 的最新消息（用于右侧 preview） */
const latestMessage = ref<ChatMessage | null>(null)

/** 输入框状态 */
const inputText = ref<string>('')
const sending = ref<boolean>(false)
const sendError = ref<string>('')

const CONTENT_MAX = 16_000
const canSend = computed<boolean>(
  () => !sending.value && inputText.value.trim().length > 0 && inputText.value.length <= CONTENT_MAX,
)

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter') return
  if (e.metaKey || e.ctrlKey) return
  if (e.shiftKey) return
  e.preventDefault()
  if (canSend.value) {
    void onSend()
  }
}

async function loadMessages(): Promise<void> {
  if (!activeChannelId.value) {
    messages.value = []
    return
  }
  try {
    const res = await listMessages(projectId.value, activeChannelId.value)
    messages.value = res.messages
  } catch (err) {
    console.error('[ChatTabView] load messages failed:', err)
  }
}

async function onSend(): Promise<void> {
  const content = inputText.value.trim()
  if (!content || !activeChannelId.value) return
  sending.value = true
  sendError.value = ''
  try {
    const res = await sendMessage(projectId.value, activeChannelId.value, content)
    // 异步响应：添加 user + pending assistant 消息
    messages.value = [...messages.value, res.user_message, res.assistant_message]
    latestMessage.value = res.assistant_message
    inputText.value = ''
    // 轮询 assistant 消息状态
    pollAssistantMessage(res.assistant_message.id)
  } catch (err) {
    sendError.value = (err as Error).message || '发送失败'
  } finally {
    sending.value = false
  }
}

async function pollAssistantMessage(messageId: string): Promise<void> {
  const maxAttempts = 60 // 最多轮询 60 次（约 60 秒）
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise(resolve => setTimeout(resolve, 1000))
    try {
      const res = await listMessages(projectId.value, activeChannelId.value!)
      const msg = res.messages.find(m => m.id === messageId)
      if (msg && msg.status !== 'pending') {
        // 更新消息列表
        messages.value = res.messages
        latestMessage.value = msg
        return
      }
    } catch (err) {
      console.error('[ChatTabView] poll error:', err)
    }
  }
}

async function onChannelSelect(channelId: string): Promise<void> {
  activeChannelId.value = channelId
  latestMessage.value = null
  await loadMessages()
}

function onChannelDelete(_channelId: string): void {
  activeChannelId.value = null
  latestMessage.value = null
  messages.value = []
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
          <div v-if="messages.length === 0" class="messages-empty">
            <p>暂无消息</p>
            <p class="sub">在下方输入消息开始与 AI 协作</p>
          </div>
          <div v-else class="messages-list">
            <div
              v-for="msg in messages"
              :key="msg.id"
              :class="['message-item', msg.role]"
            >
              <div class="message-role">{{ msg.role === 'user' ? '你' : 'Hermes' }}</div>
              <div class="message-content">{{ msg.content }}</div>
              <!-- 显示预览按钮如果有 artifact_id -->
              <div v-if="msg.attachments && (msg.attachments as any).artifact_id" class="message-preview">
                <ProgramPreview :message="msg" />
              </div>
            </div>
          </div>
        </div>
        <div class="composer-wrap">
          <div class="composer">
            <textarea
              v-model="inputText"
              rows="2"
              placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"
              :disabled="sending"
              @keydown="onKeydown"
            />
            <div class="composer-row">
              <span class="char-count">{{ inputText.length }} / {{ CONTENT_MAX }}</span>
              <button
                type="button"
                class="send-btn"
                :disabled="!canSend"
                @click="onSend"
              >
                {{ sending ? '发送中…' : '发送' }}
              </button>
            </div>
            <div v-if="sendError" class="send-error">{{ sendError }}</div>
          </div>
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
.messages-empty {
  margin: auto;
  text-align: center;
  color: #94a3b8;
  font-size: 0.9rem;
}
.messages-empty .sub {
  font-size: 0.8rem;
  color: #cbd5e1;
  margin-top: 0.25rem;
}
.messages-list {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.message-item {
  padding: 0.6rem 0.8rem;
  border-radius: 8px;
  max-width: 85%;
}
.message-item.user {
  align-self: flex-end;
  background: #2563eb;
  color: #fff;
}
.message-item.assistant {
  align-self: flex-start;
  background: #f1f5f9;
  color: #1e293b;
}
.message-role {
  font-size: 0.75rem;
  font-weight: 600;
  margin-bottom: 0.25rem;
  opacity: 0.8;
}
.message-content {
  font-size: 0.9rem;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.message-preview {
  margin-top: 0.75rem;
  width: 100%;
}
.composer-wrap {
  border-top: 1px solid #e5e7eb;
  background: #fafafa;
  flex-shrink: 0;
}
.composer {
  padding: 0.65rem 0.85rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.composer textarea {
  width: 100%;
  resize: none;
  min-height: 50px;
  max-height: 150px;
  padding: 0.5rem 0.7rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-family: inherit;
  font-size: 0.9rem;
  background: #fff;
  color: #000;
  box-sizing: border-box;
}
.composer textarea:focus {
  outline: none;
  border-color: #2563eb;
}
.composer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.char-count {
  font-size: 0.75rem;
  color: #94a3b8;
}
.send-btn {
  background: #2563eb;
  color: #fff;
  border: none;
  padding: 0.4rem 0.85rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.9rem;
}
.send-btn:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.send-error {
  font-size: 0.85rem;
  color: #dc2626;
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
