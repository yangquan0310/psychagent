<script setup lang="ts">
/**
 * ChatMessageItem —— 单条消息渲染
 *  - user：右对齐，蓝色气泡，纯文本
 *  - assistant：左对齐，灰色气泡
 *    - 显示 content 原文（assistant 的解释文字）
 *    - 解析 attachments 里的 program_js / manifest / valid / error / hermes_meta
 *    - 失败时显示醒目的错误 banner
 */

import { computed } from 'vue'

import type { ChatMessage } from '@/api/chat'

const props = defineProps<{
  message: ChatMessage
}>()

interface ParsedAttachment {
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

interface ChatManifest {
  materials_used: string[]
  entry_point: string
  estimated_duration_sec: number
}

const attachment = computed<ParsedAttachment | null>(() => {
  const raw = props.message.attachments
  if (!raw) return null
  // 后端 jsonb → 数组/对象/字符串；这里多数是对象
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null
    const first = raw[0]
    if (first && typeof first === 'object') {
      return first as unknown as ParsedAttachment
    }
    return null
  }
  if (typeof raw === 'object') {
    return raw as ParsedAttachment
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ParsedAttachment
      }
    } catch {
      /* ignore */
    }
  }
  return null
})

const hasError = computed<boolean>(() => Boolean(attachment.value?.validation_error))
const isUser = computed<boolean>(() => props.message.role === 'user')
const isAssistant = computed<boolean>(() => props.message.role === 'assistant')

function formatTime(iso: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}
</script>

<template>
  <div :class="['msg', `msg-${message.role}`]">
    <div class="bubble">
      <div v-if="isUser" class="content">{{ message.content }}</div>

      <template v-else-if="isAssistant">
        <div v-if="message.content" class="content">{{ message.content }}</div>
        <div v-else-if="!attachment" class="content muted">（无内容）</div>

        <!-- assistant attachment 摘要（程序预览另起右侧 aside） -->
        <div v-if="attachment" class="attachment-summary">
          <div v-if="attachment.hermes_meta" class="meta">
            <span v-if="attachment.hermes_meta.model" class="meta-chip">
              {{ attachment.hermes_meta.model }}
            </span>
            <span class="meta-chip">{{ attachment.hermes_meta.latency_ms }}ms</span>
            <span v-if="attachment.valid" class="meta-chip meta-ok">✓ 有效</span>
            <span v-else-if="hasError" class="meta-chip meta-fail">✗ 校验失败</span>
            <span v-else class="meta-chip meta-neutral">无 program.js</span>
          </div>
          <div v-if="hasError" class="banner banner-error">
            <strong>程序校验失败：</strong>
            <span>{{ attachment.validation_error }}</span>
          </div>
          <!-- 任何 hermes 调用层错误（如 401）也会通过 content 字段透传 -->
        </div>
      </template>

      <div v-else class="content muted">[{{ message.role }}] {{ message.content }}</div>

      <div class="time">{{ formatTime(message.created_at) }}</div>
    </div>
  </div>
</template>

<style scoped>
.msg {
  display: flex;
  width: 100%;
}
.msg-user {
  justify-content: flex-end;
}
.msg-assistant {
  justify-content: flex-start;
}
.bubble {
  max-width: 78%;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  font-size: 0.93rem;
  line-height: 1.45;
  position: relative;
}
.msg-user .bubble {
  background: #2563eb;
  color: #fff;
  border-bottom-right-radius: 2px;
}
.msg-assistant .bubble {
  background: #ffffff;
  color: #000000;
  border: 1px solid #e2e8f0;
  border-bottom-left-radius: 2px;
}
.content {
  white-space: pre-wrap;
  word-break: break-word;
}
.muted {
  color: #94a3b8;
  font-style: italic;
}
.time {
  font-size: 0.7rem;
  opacity: 0.7;
  margin-top: 0.4rem;
  text-align: right;
}
.attachment-summary {
  margin-top: 0.6rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.meta {
  display: flex;
  gap: 0.35rem;
  flex-wrap: wrap;
}
.meta-chip {
  font-size: 0.7rem;
  background: #e2e8f0;
  color: #334155;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
}
.meta-ok {
  background: #dcfce7;
  color: #166534;
}
.meta-fail {
  background: #fee2e2;
  color: #991b1b;
}
.meta-neutral {
  background: #f1f5f9;
  color: #475569;
}
.banner {
  padding: 0.4rem 0.6rem;
  border-radius: 6px;
  font-size: 0.85rem;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>
