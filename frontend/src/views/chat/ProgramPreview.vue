<script setup lang="ts">
/**
 * ProgramPreview —— 右侧面板，展示 assistant 解析出的 program.js / manifest
 *  - program.js → Monaco 编辑器（只读 + 暗色主题）
 *  - manifest   → JSON tree（折叠）
 *  - valid / error / hermes_meta 顶部小条
 *
 * Monaco 通过动态 import 懒加载，首页 / 没 program_js 时不下载
 * Workers 走 Vite 自带 ?worker 形式
 */

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import type { ChatMessage } from '@/api/chat'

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
const manifest = computed<ChatManifest | null>(() => attachment.value?.manifest ?? null)
const valid = computed<boolean>(() => Boolean(attachment.value?.valid))
const validationError = computed<string | null>(
  () => attachment.value?.validation_error ?? null,
)
const meta = computed(() => attachment.value?.hermes_meta ?? null)

const showManifest = ref<boolean>(true)

// ---------- Monaco ----------
type Monaco = typeof import('monaco-editor')
const monacoRef = shallowRef<Monaco | null>(null)
const editorRef = shallowRef<import('monaco-editor').editor.IStandaloneCodeEditor | null>(null)
const editorHost = ref<HTMLDivElement | null>(null)
const monacoLoadError = ref<string>('')
const monacoLoading = ref<boolean>(false)

async function ensureMonaco(): Promise<void> {
  if (monacoRef.value || monacoLoading.value) return
  monacoLoading.value = true
  monacoLoadError.value = ''
  try {
    // 动态 import —— 让 Vite 把 monaco 拆成独立 chunk
    const monaco = await import('monaco-editor/esm/vs/editor/editor.api')
    // workers —— Vite 自带 ?worker 形式
    // 编辑器实例化时如果用到 TS/JSON/HTML 等会再加载对应的 worker
    // 这里只关心 javascript 语法高亮，自带语言包足够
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
  // 比对一下，避免无谓 setValue
  const current = editor.getValue()
  if (current !== value) {
    editor.setValue(value)
  }
}

watch(
  [() => programJs.value, monacoRef],
  async ([code, monaco]) => {
    if (!code) {
      disposeEditor()
      return
    }
    if (!monaco) {
      await ensureMonaco()
      // 等 monaco 加载完再试一次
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
  <div class="preview">
    <header class="head">
      <span class="title">程序预览</span>
      <span v-if="meta" class="meta">
        <span v-if="meta.model" class="chip">{{ meta.model }}</span>
        <span class="chip">{{ meta.latency_ms }}ms</span>
      </span>
    </header>

    <!-- 状态条 -->
    <div v-if="!props.message" class="status status-muted">
      等第一条 assistant 消息…
    </div>
    <div v-else-if="valid" class="status status-ok">✓ program.js 通过校验</div>
    <div v-else-if="validationError" class="status status-fail">
      ✗ 校验失败：{{ validationError }}
    </div>
    <div v-else class="status status-neutral">无 program.js 输出（仅文字回复）</div>

    <!-- Manifest -->
    <div v-if="manifest" class="manifest-block">
      <button
        type="button"
        class="manifest-toggle"
        @click="showManifest = !showManifest"
      >
        <span class="caret" :class="{ open: showManifest }">▸</span>
        <span>manifest.json</span>
      </button>
      <pre v-if="showManifest" class="manifest-content">{{ JSON.stringify(manifest, null, 2) }}</pre>
    </div>

    <!-- Monaco 编辑器容器 -->
    <div v-if="programJs" class="editor-block">
      <div v-if="monacoLoading" class="editor-loading">加载编辑器…</div>
      <div v-else-if="monacoLoadError" class="editor-error">{{ monacoLoadError }}</div>
      <div ref="editorHost" class="editor-host" />
    </div>
    <div v-else class="no-program">
      <p>本条消息没有附带 program.js</p>
      <p class="hint">如果 hermes 返回 401 之类的错误，program 块不会生成；请在左侧消息区查看具体错误</p>
    </div>
  </div>
</template>

<style scoped>
.preview {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.6rem 0.75rem;
  border-bottom: 1px solid #e5e7eb;
  background: #f8fafc;
}
.title {
  font-weight: 600;
  font-size: 0.9rem;
  color: #334155;
}
.meta {
  display: flex;
  gap: 0.3rem;
}
.chip {
  font-size: 0.7rem;
  background: #e2e8f0;
  color: #334155;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
}
.status {
  margin: 0.75rem;
  padding: 0.5rem 0.7rem;
  border-radius: 6px;
  font-size: 0.85rem;
}
.status-muted {
  background: #f1f5f9;
  color: #475569;
}
.status-ok {
  background: #dcfce7;
  color: #166534;
  border: 1px solid #86efac;
}
.status-fail {
  background: #fee2e2;
  color: #991b1b;
  border: 1px solid #fca5a5;
}
.status-neutral {
  background: #f1f5f9;
  color: #475569;
}
.manifest-block {
  margin: 0 0.75rem 0.75rem;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}
.manifest-toggle {
  width: 100%;
  text-align: left;
  background: #f8fafc;
  border: none;
  padding: 0.4rem 0.6rem;
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
  font-size: 0.8rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: #334155;
}
.manifest-toggle:hover {
  background: #f1f5f9;
}
.caret {
  display: inline-block;
  transition: transform 0.15s;
  font-size: 0.7rem;
}
.caret.open {
  transform: rotate(90deg);
}
.manifest-content {
  margin: 0;
  padding: 0.6rem 0.75rem;
  background: #0f172a;
  color: #e2e8f0;
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
  font-size: 0.78rem;
  max-height: 200px;
  overflow: auto;
  white-space: pre;
}
.editor-block {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin: 0 0.75rem 0.75rem;
  border: 1px solid #1e293b;
  border-radius: 6px;
  overflow: hidden;
  position: relative;
}
.editor-host {
  flex: 1;
  min-height: 240px;
}
.editor-loading,
.editor-error {
  padding: 1rem;
  font-size: 0.85rem;
  color: #94a3b8;
}
.editor-error {
  color: #fca5a5;
}
.no-program {
  margin: auto;
  padding: 1.5rem;
  text-align: center;
  color: #64748b;
  font-size: 0.9rem;
}
.no-program .hint {
  font-size: 0.8rem;
  color: #94a3b8;
  margin-top: 0.5rem;
}
</style>
