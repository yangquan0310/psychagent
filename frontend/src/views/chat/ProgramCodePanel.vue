<script setup lang="ts">
/**
 * ProgramCodePanel —— AI 协作 tab 右侧下面板
 *
 * 角色（v0.3.2+ fix branch）：
 *  - 只显示 program.js 源码（Monaco 只读）
 *  - 跟 ProgramPreview 共享同一份 message 引用
 *  - 切到没有 program 的 assistant message / 切到无消息的 session 时：
 *      显示"等待 hermes 返回 program.js..."占位（不塌缩）
 *  - 切会话时面板整体保持可见，不"退出"
 *
 * 跟 ProgramPreview 的关系：
 *  - 共享 latestAssistantWithAttachment（ChatTabView 传进来同一个 message ref）
 *  - 各自负责 800×600 sandbox 渲染 vs 源码展示，互不干扰
 */

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import type { ChatMessage } from '@/api/chat'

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

// —— Monaco 编辑器（只读）——
type Monaco = typeof import('monaco-editor')
const monacoRef = shallowRef<Monaco | null>(null)
const editorRef = shallowRef<import('monaco-editor').editor.IStandaloneCodeEditor | null>(
  null,
)
const editorHost = ref<HTMLDivElement | null>(null)
const monacoLoadError = ref<string>('')
const monacoLoading = ref<boolean>(false)

async function ensureMonaco(): Promise<void> {
  if (monacoRef.value || monacoLoading.value) return
  monacoLoading.value = true
  monacoLoadError.value = ''
  try {
    const monaco = await import('monaco-editor/esm/vs/editor/editor.api')
    monacoRef.value = monaco
  } catch (err) {
    monacoLoadError.value = `Monaco 加载失败：${(err as Error).message}`
  } finally {
    monacoLoading.value = false
  }
}

function disposeEditor(): void {
  if (editorRef.value) {
    editorRef.value.dispose()
    editorRef.value = null
  }
}

function buildEditor(value: string): void {
  disposeEditor()
  const monaco = monacoRef.value
  const host = editorHost.value
  if (!monaco || !host) return
  editorRef.value = monaco.editor.create(host, {
    value,
    language: 'javascript',
    theme: 'vs-dark',
    readOnly: true,
    minimap: { enabled: false },
    fontSize: 12,
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    automaticLayout: true,
    renderLineHighlight: 'none',
    scrollbar: {
      verticalScrollbarSize: 8,
      horizontalScrollbarSize: 8,
    },
  })
}

function setEditorValue(value: string): void {
  const editor = editorRef.value
  if (!editor) {
    buildEditor(value)
    return
  }
  const current = editor.getValue()
  if (current !== value) {
    editor.setValue(value)
  }
}

watch(
  () => [programJs.value, monacoRef.value] as const,
  async ([code, monaco]) => {
    if (!code) {
      // 没 program —— 释放 Monaco，避免显示陈旧代码
      disposeEditor()
      return
    }
    if (!monaco) {
      await ensureMonaco()
      if (monacoRef.value && editorHost.value) {
        buildEditor(code)
      }
      return
    }
    setEditorValue(code)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  disposeEditor()
})
</script>

<template>
  <div class="code-panel">
    <header class="head">
      <span class="title">代码</span>
      <span class="meta">
        <span class="chip">{{ programJs ? `${programJs.length} chars` : '—' }}</span>
      </span>
    </header>

    <div class="body">
      <div v-if="!programJs" class="empty">
        <p>等待 hermes 返回 program.js…</p>
        <p class="hint">如果 hermes 返回 401 之类的错误，program 块不会生成</p>
      </div>
      <template v-else>
        <div v-if="monacoLoading" class="editor-loading">加载编辑器…</div>
        <div v-else-if="monacoLoadError" class="editor-error">
          {{ monacoLoadError }}
        </div>
        <div ref="editorHost" class="editor-host" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.code-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: #fff;
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border-2);
  background: var(--bg-glass);
  flex-shrink: 0;
}
.title {
  font-weight: var(--fw-semibold);
  font-size: var(--fs-md);
  color: var(--text-1);
}
.meta {
  display: flex;
  gap: var(--space-2);
}
.chip {
  font-size: var(--fs-xs);
  background: var(--bg-2);
  color: var(--text-2);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-family: var(--font-mono);
  border: 1px solid var(--border-2);
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
}
.empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  font-size: var(--fs-sm);
  text-align: center;
  padding: var(--space-6);
  background: var(--bg-2);
}
.empty .hint {
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: var(--space-2);
}
.editor-host {
  flex: 1;
  min-height: 0;
}
.editor-loading,
.editor-error {
  padding: var(--space-4);
  font-size: var(--fs-sm);
  color: var(--text-3);
}
.editor-error {
  color: #fca5a5;
}
</style>
