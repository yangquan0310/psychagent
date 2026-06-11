<script setup lang="ts">
/**
 * MessageStream —— SSE 订阅 + 消息渲染
 *
 * 功能：
 * - 连接 SSE 端点，实时接收新消息
 * - 渲染消息列表（用户消息 + 助手消息）
 * - 自动滚动到最新消息
 * - 支持 pending 状态显示（加载中）
 *
 * v0.3.4+：使用 SSE 替代轮询
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import ChatMessageItem from '@/views/chat/ChatMessageItem.vue'
import { listMessages, subscribeToMessages } from '@/api/chat'
import type { ChatMessage } from '@/api/chat'

const props = defineProps<{
  projectId: string
  channelId: string | null
}>()

const messages = ref<ChatMessage[]>([])
const loading = ref<boolean>(false)
const error = ref<string>('')
const messagesContainer = ref<HTMLDivElement | null>(null)

let unsubscribe: (() => void) | null = null

async function loadMessages(): Promise<void> {
  if (!props.channelId) {
    messages.value = []
    return
  }

  loading.value = true
  error.value = ''
  try {
    const res = await listMessages(props.projectId, props.channelId)
    messages.value = res.messages
    await scrollToBottom()
  } catch (err) {
    error.value = (err as Error).message || '加载消息失败'
  } finally {
    loading.value = false
  }
}

function connectSSE(): void {
  disconnectSSE()

  if (!props.channelId) return

  unsubscribe = subscribeToMessages(
    props.projectId,
    props.channelId,
    (message) => {
      // 避免重复添加（SSE 可能重复推送）
      if (!messages.value.some((m) => m.id === message.id)) {
        messages.value.push(message)
        void scrollToBottom()
      }
    },
    (err) => {
      console.error('[MessageStream] SSE error:', err)
      // SSE 断开后尝试重新连接（3 秒后）
      setTimeout(() => {
        if (props.channelId) {
          connectSSE()
        }
      }, 3000)
    },
  )
}

function disconnectSSE(): void {
  if (unsubscribe) {
    unsubscribe()
    unsubscribe = null
  }
}

async function scrollToBottom(): Promise<void> {
  await nextTick()
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

onMounted(() => {
  void loadMessages()
  connectSSE()
})

onBeforeUnmount(() => {
  disconnectSSE()
})

watch(
  () => props.channelId,
  async (newId, oldId) => {
    if (newId !== oldId) {
      disconnectSSE()
      await loadMessages()
      connectSSE()
    }
  },
)

const hasMessages = computed(() => messages.value.length > 0)
</script>

<template>
  <div class="message-stream">
    <div v-if="loading" class="state">加载中…</div>
    <div v-else-if="error" class="state error">{{ error }}</div>
    <div v-else-if="!hasMessages" class="state empty">
      <p>暂无消息</p>
      <p class="sub">在下方输入消息开始与 AI 协作</p>
    </div>
    <div v-else ref="messagesContainer" class="messages-container">
      <ChatMessageItem
        v-for="msg in messages"
        :key="msg.id"
        :message="msg"
      />
    </div>
  </div>
</template>

<style scoped>
.message-stream {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.state {
  padding: 1.5rem;
  text-align: center;
  color: #64748b;
  font-size: 0.9rem;
}

.state.error {
  color: #dc2626;
}

.state.empty .sub {
  font-size: 0.8rem;
  color: #94a3b8;
  margin-top: 0.25rem;
}

.messages-container {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
</style>
