<script setup lang="ts">
/**
 * ChatComposer —— 消息发送框
 *  - 多行 textarea
 *  - Enter 发送 / Cmd+Enter 或 Ctrl+Enter 换行
 *  - 字数计数 + >16000 报错
 *  - sending 中禁用 + 改文案
 */

import { computed, ref } from 'vue'

import { useChatStore } from '@/stores/chat'

const CONTENT_MAX = 16_000

const chatStore = useChatStore()

const text = ref<string>('')
const localError = ref<string>('')

const charCount = computed<number>(() => text.value.length)
const overLimit = computed<boolean>(() => charCount.value > CONTENT_MAX)
const canSend = computed<boolean>(
  () => !chatStore.sending && !overLimit.value && text.value.trim().length > 0,
)

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter') return
  // Cmd+Enter / Ctrl+Enter → 换行
  if (e.metaKey || e.ctrlKey) return
  // Shift+Enter → 换行
  if (e.shiftKey) return
  // Enter → 发送
  e.preventDefault()
  if (canSend.value) {
    void onSend()
  }
}

async function onSend(): Promise<void> {
  const content = text.value.trim()
  if (!content) return
  if (content.length > CONTENT_MAX) {
    localError.value = `内容超长（${content.length}/${CONTENT_MAX}）`
    return
  }
  localError.value = ''
  const res = await chatStore.sendMessage(content)
  if (res) {
    // 成功：清空输入
    text.value = ''
  } else {
    // 失败：localError 留空（store.lastError 已写入并在 ChatTabView banner 展示）
  }
}

function onClear(): void {
  text.value = ''
  localError.value = ''
}
</script>

<template>
  <div class="composer">
    <textarea
      v-model="text"
      rows="3"
      :placeholder="'告诉 Hermes 你想做什么…（Enter 发送，Cmd/Ctrl+Enter 换行）'"
      :disabled="chatStore.sending"
      :class="{ 'over-limit': overLimit }"
      @keydown="onKeydown"
    />
    <div class="row">
      <span :class="['char-count', { 'over-limit': overLimit }]">
        {{ charCount }} / {{ CONTENT_MAX }}
      </span>
      <div class="actions">
        <button type="button" class="btn-secondary" :disabled="!text" @click="onClear">
          清空
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="!canSend"
          @click="onSend"
        >
          {{ chatStore.sending ? '发送中…' : '发送' }}
        </button>
      </div>
    </div>
    <div v-if="localError" class="banner banner-error">{{ localError }}</div>
  </div>
</template>

<style scoped>
.composer {
  padding: 0.65rem 0.85rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
textarea {
  width: 100%;
  resize: vertical;
  min-height: 70px;
  max-height: 240px;
  padding: 0.55rem 0.7rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-family: inherit;
  font-size: 0.95rem;
  background: #fff;
  color: #000000;
  box-sizing: border-box;
}
textarea:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 3px rgba(37, 99, 235, 0.15);
}
textarea.over-limit {
  border-color: #ef4444;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.char-count {
  font-size: 0.75rem;
  color: #64748b;
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
}
.char-count.over-limit {
  color: #b91c1c;
  font-weight: 500;
}
.actions {
  display: flex;
  gap: 0.4rem;
}
.btn-primary,
.btn-secondary {
  padding: 0.4rem 0.85rem;
  border-radius: 6px;
  border: none;
  cursor: pointer;
  font-size: 0.9rem;
  font-family: inherit;
}
.btn-primary {
  background: #2563eb;
  color: #fff;
}
.btn-primary:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.btn-secondary {
  background: #f1f5f9;
  color: #334155;
}
.btn-secondary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.banner {
  font-size: 0.85rem;
  padding: 0.4rem 0.6rem;
  border-radius: 4px;
}
.banner-error {
  background: #fee2e2;
  color: #991b1b;
  border: 1px solid #fca5a5;
}
</style>
