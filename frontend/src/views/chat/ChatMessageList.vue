<script setup lang="ts">
/**
 * ChatMessageList —— 渲染 user/assistant 消息列表
 *  - 上下滚动，user 靠右、assistant 靠左
 *  - 新消息进 view 时自动滚到底
 *  - assistant 消息的 attachments 拆给 ChatMessageItem 解析
 */

import { nextTick, ref, watch } from 'vue'

import ChatMessageItem from '@/views/chat/ChatMessageItem.vue'
import type { ChatMessage } from '@/api/chat'

const props = defineProps<{
  messages: ChatMessage[]
}>()

const scrollEl = ref<HTMLDivElement | null>(null)

async function scrollToBottom(): Promise<void> {
  await nextTick()
  if (scrollEl.value) {
    scrollEl.value.scrollTop = scrollEl.value.scrollHeight
  }
}

watch(
  () => props.messages.length,
  () => {
    void scrollToBottom()
  },
  { immediate: true },
)
</script>

<template>
  <div ref="scrollEl" class="msg-list">
    <div v-if="messages.length === 0" class="empty">
      <p>会话是空的 —— 告诉 Hermes 你想做什么样的实验</p>
      <p class="hint">例：做一个李克特量表 / 5 点 Likert, 10 题, 关于工作倦怠</p>
    </div>
    <ChatMessageItem
      v-for="m in messages"
      :key="m.id"
      :message="m"
    />
  </div>
</template>

<style scoped>
.msg-list {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  background: #f8fafc;
}
.empty {
  margin: auto;
  text-align: center;
  color: #64748b;
}
.empty .hint {
  color: #94a3b8;
  font-size: 0.85rem;
  margin-top: 0.5rem;
}
</style>
