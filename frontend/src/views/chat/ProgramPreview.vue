<script setup lang="ts">
/**
 * ProgramPreview —— AI 协作 tab 右侧上面板
 *
 * 角色（v0.3.2+ fix branch）：
 *  - 只渲染 PreviewSandbox（固定 800×600）
 *  - 数据不落库（避免污染被试数据，AGENTS.md 红线）
 *  - 没有 programJs 时显示"暂无 program 输出"占位（保持 800×600 不塌缩）
 *  - 切到不同 session / 不同 message 时通过 :key 重挂 iframe，避免状态污染
 *  - 右上角浮动"↻ 重新渲染"按钮
 *
 * 不显示：状态条 / manifest / 校验提示 / sandbox status chip / sandbox 错误
 * —— 那些是调试用，不该污染主面板
 */

import { computed, ref } from 'vue'

import type { ChatMessage } from '@/api/chat'
import PreviewSandbox from '@/runtime/PreviewSandbox.vue'

interface ParsedAttachment {
  program_js: string | null
}

const props = defineProps<{
  message: ChatMessage | null
}>()

const attachment = computed<ParsedAttachment | null>(() => {
  const raw = props.message?.attachments
  if (!raw) return null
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
  return null
})

const programJs = computed<string | null>(() => attachment.value?.program_js ?? null)

const parentOrigin = computed<string>(() => {
  if (typeof window === 'undefined') return ''
  return window.location.origin
})

// —— 重新渲染按钮（让用户主动 reload iframe，避免自动重挂）——
const rerunNonce = ref<number>(0)
function rerunPreview(): void {
  if (!programJs.value) return
  rerunNonce.value += 1
}

// —— sandbox 重挂 key：message 变了重挂，rerun 时也重挂 ——
const sandboxKey = computed<string>(() => {
  const id = props.message?.id ?? 'empty'
  return `${id}-${rerunNonce.value}`
})
</script>

<template>
  <div class="preview">
    <div class="sandbox-frame">
      <PreviewSandbox
        v-if="programJs"
        :key="sandboxKey"
        :program-js="programJs"
        :parent-origin="parentOrigin"
        @program-ready="() => {}"
        @program-error="() => {}"
        @program-finished="() => {}"
        @status="() => {}"
      />
      <div v-else class="sandbox-empty">
        <p>暂无 program 输出</p>
        <p class="hint">等待 hermes 返回 program.js…</p>
      </div>

      <button
        v-if="programJs"
        type="button"
        class="rerun-btn"
        title="重新加载 iframe 跑一次"
        @click="rerunPreview"
      >
        ↻
      </button>
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  align-items: center;
  justify-content: center;
  padding: var(--space-3);
  background: var(--bg-2);
}
.sandbox-frame {
  position: relative;
  width: 800px;
  height: 600px;
  max-width: 100%;
  max-height: 100%;
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: #fff;
  flex-shrink: 0;
}
.sandbox-empty {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--bg-2);
  color: var(--text-2);
  font-size: var(--fs-sm);
  text-align: center;
  padding: var(--space-6);
}
.sandbox-empty .hint {
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: var(--space-2);
}
.rerun-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid var(--border-2);
  color: var(--text-2);
  font-size: 0.85rem;
  line-height: 1;
  width: 1.8rem;
  height: 1.8rem;
  border-radius: 6px;
  cursor: pointer;
  z-index: 10;
  transition: all 0.12s;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.rerun-btn:hover {
  background: var(--accent-1);
  color: #fff;
  border-color: var(--accent-1);
}
</style>
