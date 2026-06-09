<script setup lang="ts">
/**
 * ProgramPreview —— AI 协作 tab 右侧面板
 *
 * 角色变更（v0.3.1+）：
 *  - 旧版：Monaco 编辑器展示 program.js 源码（只读）
 *  - 新版：默认用 PreviewSandbox 直接渲染 program.js
 *          —— 研究者即时看到实验跑起来的样子（出题、按钮、计时、动画…）
 *          —— 不创建 run、不写 run_data / run_events（避免污染被试数据）
 *  - 保留 tab 切到 Monaco 看源码（debug 用）
 *
 * 触发：当前 chat session 选中的最新一条带 program_js 的 assistant 消息
 *
 * 设计：
 *  - 顶部小条：状态 + 校验 + 元信息（model / latency）
 *  - 主体：渲染 / 源码 tab 切换
 *  - 渲染 tab：PreviewSandbox
 *  - 源码 tab：Monaco（只读）
 */

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import type { ChatMessage } from '@/api/chat'
import PreviewSandbox from '@/runtime/PreviewSandbox.vue'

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

// —— tab 切换：render（默认）| code ——
type ViewMode = 'render' | 'code'
const viewMode = ref<ViewMode>('render')
function setViewMode(m: ViewMode): void {
  viewMode.value = m
}

// —— parent origin（强校验用，= window.location.origin）——
const parentOrigin = computed<string>(() => {
  if (typeof window === 'undefined') return ''
  return window.location.origin
})

// —— 沙箱事件状态（用 ref 让 UI 跟着动）——
const sandboxStatus = ref<'loading' | 'ready' | 'finished' | 'error' | 'abandoned'>(
  'loading',
)
const sandboxErrorMessage = ref<string>('')
const sandboxProgramReady = ref<boolean>(false)

function onSandboxStatus(s: 'loading' | 'ready' | 'finished' | 'error' | 'abandoned') {
  sandboxStatus.value = s
  if (s === 'ready') sandboxProgramReady.value = true
  if (s === 'loading') sandboxProgramReady.value = false
}
function onProgramError(message: string, _stack?: string) {
  sandboxErrorMessage.value = message
}
function onProgramReady(_entry: string) {
  sandboxProgramReady.value = true
}
function onProgramFinished(_status: 'completed' | 'abandoned' | 'error') {
  // preview 不持久化 run 状态，这里仅用于显示
  // （不重启 iframe；研究者可以再点"重新渲染"）
}

// —— 重新渲染按钮 ——
const previewKey = ref<number>(0)
function rerunPreview(): void {
  const js = programJs.value
  if (!js) return
  previewKey.value += 1
}

// —— Monaco 编辑器（保留旧版能力，调试 / 看代码用）——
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
  () => [viewMode.value, programJs.value, monacoRef.value] as const,
  async ([mode, code, monaco]) => {
    if (mode !== 'code') {
      // 切回 render 模式：释放 Monaco
      disposeEditor()
      return
    }
    if (!code) {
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

// 切到新消息时，重置沙箱状态
watch(
  () => props.message?.id,
  () => {
    sandboxStatus.value = 'loading'
    sandboxErrorMessage.value = ''
    sandboxProgramReady.value = false
  },
)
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

    <!-- Manifest 折叠 -->
    <div v-if="manifest" class="manifest-block">
      <pre class="manifest-content">{{ JSON.stringify(manifest, null, 2) }}</pre>
    </div>

    <!-- tab 切换：render / code -->
    <div v-if="programJs" class="view-tabs">
      <button
        type="button"
        :class="['view-tab', viewMode === 'render' && 'active']"
        @click="setViewMode('render')"
      >
        渲染
      </button>
      <button
        type="button"
        :class="['view-tab', viewMode === 'code' && 'active']"
        @click="setViewMode('code')"
      >
        代码
      </button>
      <button
        v-if="viewMode === 'render'"
        type="button"
        class="rerun-btn"
        :disabled="sandboxStatus === 'loading'"
        @click="rerunPreview"
        title="重新加载 iframe 跑一次"
      >
        ↻ 重新渲染
      </button>
    </div>

    <!-- 主体：渲染（默认） / 代码（备选） -->
    <div v-if="programJs" class="body">
      <!-- 渲染视图 -->
      <div v-show="viewMode === 'render'" class="render-block">
        <PreviewSandbox
          :key="previewKey"
          :program-js="programJs"
          :parent-origin="parentOrigin"
          @status="onSandboxStatus"
          @program-error="onProgramError"
          @program-ready="onProgramReady"
          @program-finished="onProgramFinished"
        />
        <div class="render-foot">
          <span :class="['render-status', `s-${sandboxStatus}`]">
            沙箱：{{ sandboxStatus }}
          </span>
          <span v-if="sandboxErrorMessage" class="render-err">
            ⚠ {{ sandboxErrorMessage }}
          </span>
          <span v-else-if="sandboxProgramReady" class="render-hint">
            在沙箱里即时运行 · 数据不落库（纯预览）
          </span>
        </div>
      </div>

      <!-- 源码视图 -->
      <div v-show="viewMode === 'code'" class="code-block">
        <div v-if="monacoLoading" class="editor-loading">加载编辑器…</div>
        <div v-else-if="monacoLoadError" class="editor-error">
          {{ monacoLoadError }}
        </div>
        <div ref="editorHost" class="editor-host" />
      </div>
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
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border-2);
  background: var(--bg-glass);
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
.status {
  margin: var(--space-3) var(--space-4) 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
}
.status-muted {
  background: var(--bg-2);
  color: var(--text-2);
  border: 1px solid var(--border-2);
}
.status-ok {
  background: rgba(34, 197, 94, 0.10);
  color: var(--success);
  border: 1px solid rgba(34, 197, 94, 0.30);
}
.status-fail {
  background: rgba(239, 68, 68, 0.10);
  color: #fca5a5;
  border: 1px solid rgba(239, 68, 68, 0.30);
}
.status-neutral {
  background: var(--bg-2);
  color: var(--text-2);
  border: 1px solid var(--border-2);
}

.manifest-block {
  margin: var(--space-3) var(--space-4) 0;
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-0);
}
.manifest-content {
  margin: 0;
  padding: var(--space-3);
  background: var(--bg-0);
  color: var(--text-1);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  max-height: 160px;
  overflow: auto;
  white-space: pre;
}

/* view tabs */
.view-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: var(--space-3) var(--space-4) 0;
  border-bottom: 1px solid var(--border-2);
}
.view-tab {
  background: transparent;
  border: none;
  color: var(--text-2);
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  position: relative;
  top: 1px;
  transition: all var(--duration-fast) var(--ease-out);
}
.view-tab:hover {
  color: var(--text-1);
}
.view-tab.active {
  color: var(--text-1);
  border-bottom-color: var(--accent-1);
}
.rerun-btn {
  margin-left: auto;
  background: transparent;
  border: 1px solid var(--border-2);
  color: var(--text-2);
  font-size: var(--fs-xs);
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
}
.rerun-btn:hover:not(:disabled) {
  background: var(--bg-2);
  color: var(--text-1);
}
.rerun-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
}
.render-block {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: var(--space-3) var(--space-4) var(--space-4);
}
.render-foot {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: var(--space-2);
  flex-wrap: wrap;
}
.render-status {
  font-family: var(--font-mono);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  border: 1px solid;
}
.render-status.s-loading { color: var(--text-2); border-color: var(--border-2); }
.render-status.s-ready { color: var(--success); border-color: rgba(34, 197, 94, 0.30); background: rgba(34, 197, 94, 0.10); }
.render-status.s-finished { color: var(--info); border-color: rgba(59, 130, 246, 0.30); background: rgba(59, 130, 246, 0.10); }
.render-status.s-abandoned { color: var(--warning); border-color: rgba(245, 158, 11, 0.30); background: rgba(245, 158, 11, 0.10); }
.render-status.s-error { color: var(--danger); border-color: rgba(239, 68, 68, 0.30); background: rgba(239, 68, 68, 0.10); }
.render-err {
  color: #fca5a5;
  word-break: break-word;
}
.render-hint {
  color: var(--text-3);
  font-style: italic;
}

.code-block {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  margin: var(--space-3) var(--space-4) var(--space-4);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.editor-host {
  flex: 1;
  min-height: 320px;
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

.no-program {
  margin: auto;
  padding: var(--space-6);
  text-align: center;
  color: var(--text-2);
  font-size: var(--fs-sm);
}
.no-program .hint {
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: var(--space-2);
}
</style>
