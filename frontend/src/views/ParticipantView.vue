<script setup lang="ts">
// 参与者视图 —— /runs/new?project=:pid&app_version=:avid
//
// 流程：
// 1) 校验 query (project id + app version id 必须是 UUID)
// 2) 要求登录（无 token 跳 /login）
// 3) 创建 run（POST /api/projects/:id/runs）
// 4) 加载 program.js 源（v0.3.0 阶段三种来源，按优先级降序）：
//    a) inline ?program=<urlencoded> （开发/手测用）
//    b) chat attachments via ?chat_session=<sid>&message_index=<idx>
//    c) 默认 fallback：使用 runtime/demoProgram.ts 里的 DEMO_PROGRAM_JS
// 5) 渲染 IframeSandbox
// 6) 生命周期：beforeunload + visibilitychange → PATCH abandoned
// 7) 完成态：program_finished → 显示总结
//
// 设计：所有 host 能力（持久化/事件/状态）由 IframeSandbox 组件负责；本视图
// 只负责 run 生命周期 + UI 编排

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
  ApiError,
  createRun,
  listRunEvents,
  getRunData,
  patchRunStatus,
  loadToken,
  type Run,
} from '../api/runtime'
import IframeSandbox from '../runtime/IframeSandbox.vue'
import { DEMO_PROGRAM_JS } from '../runtime/demoProgram'

const route = useRoute()

//—— query 解析 ——

const projectId = computed<string>(() => {
  const v = route.query.project
  return typeof v === 'string' ? v : ''
})
const appVersionId = computed<string>(() => {
  const v = route.query.app_version
  return typeof v === 'string' ? v : ''
})
const inlineProgramParam = computed<string | null>(() => {
  const v = route.query.program
  return typeof v === 'string' ? v : null
})
const chatSessionParam = computed<string | null>(() => {
  const v = route.query.chat_session
  return typeof v === 'string' ? v : null
})
const chatMessageIndex = computed<number>(() => {
  const v = route.query.message_index
  if (typeof v === 'string') {
    const n = Number(v)
    return Number.isFinite(n) ? n : -1
  }
  return -1
})

//—— 状态 ——

const phase = ref<
  'init' | 'need-login' | 'loading-program' | 'creating-run' | 'running' | 'finished' | 'abandoned' | 'error'
>('init')

const errorMessage = ref<string>('')
const programJs = ref<string>('')
const programSource = ref<'inline' | 'app-version' | 'chat-attachment' | 'demo-default'>('demo-default')
const run = ref<Run | null>(null)
const sandboxRef = ref<InstanceType<typeof IframeSandbox> | null>(null)

const finalStatus = ref<'completed' | 'abandoned' | 'error' | null>(null)
const lastDataCount = ref<number>(0)
const lastEventCount = ref<number>(0)

const parentOrigin = computed<string>(() => {
  if (typeof window === 'undefined') return ''
  return window.location.origin
})

//—— program 加载 ——

async function loadProgramFromChatAttachment(
  sessionId: string,
  messageIndex: number,
): Promise<string | null> {
  if (!projectId.value) return null
  if (messageIndex < 0) return null
  try {
    const token = loadToken()
    if (!token) return null
    const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
    const url = `${base}/api/projects/${encodeURIComponent(projectId.value)}/chat/sessions/${encodeURIComponent(sessionId)}/messages`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { messages?: Array<{ role: string; attachments: unknown }> }
    const msgs = data.messages ?? []
    // 找第 messageIndex 条 assistant 消息
    let assistantCount = -1
    for (const m of msgs) {
      if (m.role !== 'assistant') continue
      assistantCount += 1
      if (assistantCount === messageIndex) {
        const att = m.attachments
        if (att && typeof att === 'object' && 'program_js' in att) {
          const pj = (att as { program_js?: unknown }).program_js
          if (typeof pj === 'string' && pj.length > 0) return pj
        }
      }
    }
    return null
  } catch {
    return null
  }
}

async function resolveProgram(): Promise<{ source: 'inline' | 'app-version' | 'chat-attachment' | 'demo-default'; js: string }> {
  // 1) inline ?program=...
  if (inlineProgramParam.value) {
    return { source: 'inline', js: inlineProgramParam.value }
  }
  // 2) v0.3.2+：app_version → 走 GET /api/app-versions/:id/program 拿 program_html
  if (appVersionId.value && /^[0-9a-f-]{36}$/i.test(appVersionId.value)) {
    const fromVersion = await loadProgramFromAppVersion(appVersionId.value)
    if (fromVersion) return { source: 'app-version', js: fromVersion }
  }
  // 3) v0.3.1 旧路径：chat attachment
  if (chatSessionParam.value && chatMessageIndex.value >= 0) {
    const fromChat = await loadProgramFromChatAttachment(
      chatSessionParam.value,
      chatMessageIndex.value,
    )
    if (fromChat) return { source: 'chat-attachment', js: fromChat }
  }
  // 4) demo fallback
  return { source: 'demo-default', js: DEMO_PROGRAM_JS }
}

/**
 * v0.3.2+：从 app_versions 拿 program_html
 *   - 走 GET /api/app-versions/:id/program
 *   - 后端返 JSON { program_html, manifest, program_hash, ... }
 *   - sandbox 吃 program_html（v0.3.1 已支持 HTML 字符串）
 */
async function loadProgramFromAppVersion(versionId: string): Promise<string | null> {
  const token = loadToken()
  if (!token) return null
  try {
    const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
    const url = `${base}/api/app-versions/${encodeURIComponent(versionId)}/program`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) {
      console.warn('[ParticipantView] app_version program fetch failed:', res.status, res.statusText)
      return null
    }
    const data = (await res.json()) as { program_html?: string; program_js?: string }
    return data.program_html ?? data.program_js ?? null
  } catch (err) {
    console.error('[ParticipantView] app_version program fetch error:', err)
    return null
  }
}

//—— 初始化 ——

async function init() {
  // 1) 校验 query
  if (!projectId.value || !/^[0-9a-f-]{36}$/i.test(projectId.value)) {
    errorMessage.value = '无效的 project id（必须是 UUID）'
    phase.value = 'error'
    return
  }
  if (!appVersionId.value || !/^[0-9a-f-]{36}$/i.test(appVersionId.value)) {
    errorMessage.value = '无效的 app_version id（必须是 UUID）'
    phase.value = 'error'
    return
  }
  // 2) 要求登录
  if (!loadToken()) {
    phase.value = 'need-login'
    return
  }
  // 3) 加载 program.js
  phase.value = 'loading-program'
  try {
    const { source, js } = await resolveProgram()
    programSource.value = source
    programJs.value = js
  } catch (err) {
    errorMessage.value = `加载 program.js 失败：${err instanceof Error ? err.message : String(err)}`
    phase.value = 'error'
    return
  }
  // 4) 创建 run
  phase.value = 'creating-run'
  try {
    const r = await createRun(projectId.value, appVersionId.value)
    run.value = r.run
    phase.value = 'running'
  } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value = `创建 run 失败：${err.message}`
    } else {
      errorMessage.value = `创建 run 失败：${(err as Error).message}`
    }
    phase.value = 'error'
  }
}

//—— iframe 事件回调 ——

function onProgramReady(_entry: string) {
  // sandbox 已就绪 —— 父组件不需要额外动作
}

function onDataChanged(_key: string, _value: unknown) {
  // 重新拉 run_data 计数（轻量）
  if (!run.value || !projectId.value) return
  void getRunData(projectId.value, run.value.id)
    .then((r) => {
      if (Array.isArray(r.data)) lastDataCount.value = r.data.length
    })
    .catch(() => undefined)
}

function onEventRecorded(_kind: string, _id: string) {
  if (!run.value || !projectId.value) return
  void listRunEvents(projectId.value, run.value.id)
    .then((r) => {
      lastEventCount.value = r.events?.length ?? 0
    })
    .catch(() => undefined)
}

function onProgramError(message: string, _stack?: string) {
  errorMessage.value = `program.js 内部错误：${message}`
}

function onRunFinished(status: 'completed' | 'abandoned' | 'error') {
  finalStatus.value = status
  phase.value = 'finished'
}

function onHostError(stage: string, err: Error) {
  // 轻提示，不打断 run
  console.warn(`[ParticipantView] host error @ ${stage}:`, err.message)
}

function onSandboxStatus(s: 'loading' | 'ready' | 'finished' | 'error' | 'abandoned') {
  if (s === 'error' && phase.value === 'running') {
    // 静默 —— 错误已通过 program-error 事件上报
  }
}

//—— 生命周期 ——

let abandonedAlready = false

async function markAbandoned() {
  if (abandonedAlready) return
  if (!run.value || !projectId.value) return
  // 只在 active 状态时改 abandoned
  if (run.value.status !== 'active') return
  abandonedAlready = true
  try {
    const r = await patchRunStatus(projectId.value, run.value.id, 'abandoned')
    run.value = r.run
  } catch (err) {
    // 静默 —— tab 关闭/隐藏时可能 fetch 都被砍了
    console.warn('[ParticipantView] markAbandoned failed:', err)
  }
}

function onBeforeUnload() {
  if (!run.value || !projectId.value) return
  // 用 sendBeacon 不现实（我们的 API 不支持）—— 走 keepalive fetch
  if (run.value.status !== 'active') return
  try {
    const token = loadToken()
    if (!token) return
    const url = `${(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')}/api/projects/${encodeURIComponent(projectId.value)}/runs/${encodeURIComponent(run.value.id)}`
    void fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: 'abandoned' }),
      keepalive: true,
    })
  } catch {
    /* ignore */
  }
}

let visibilityTimer: number | null = null
function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    // 延迟 30 秒 —— 切走一会儿可能很快回来
    if (visibilityTimer !== null) {
      window.clearTimeout(visibilityTimer)
    }
    visibilityTimer = window.setTimeout(() => {
      void markAbandoned()
    }, 30_000)
  } else {
    if (visibilityTimer !== null) {
      window.clearTimeout(visibilityTimer)
      visibilityTimer = null
    }
  }
}

onMounted(() => {
  void init()
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  if (visibilityTimer !== null) {
    window.clearTimeout(visibilityTimer)
    visibilityTimer = null
  }
  // 离开页面（路由切换等） —— 也标记 abandoned
  void markAbandoned()
})

//—— helpers for template ——

function statusLabel(p: typeof phase.value): string {
  switch (p) {
    case 'init': return '初始化'
    case 'need-login': return '需要登录'
    case 'loading-program': return '加载 program.js'
    case 'creating-run': return '创建 run'
    case 'running': return '运行中'
    case 'finished': return '已完成'
    case 'abandoned': return '已放弃'
    case 'error': return '出错'
  }
}

function goLogin() {
  const next = encodeURIComponent(route.fullPath)
  window.location.href = `/login?next=${next}`
}
</script>

<template>
  <main class="participant">
    <header class="participant__header">
      <h1>实验参与</h1>
      <div class="participant__meta">
        <span class="badge" :data-phase="phase">{{ statusLabel(phase) }}</span>
        <span v-if="run" class="muted">
          run id: <code>{{ run.id }}</code>
        </span>
        <span v-if="programSource" class="muted">
          program 来源: <code>{{ programSource }}</code>
        </span>
      </div>
    </header>

    <!-- 错误态 -->
    <section v-if="phase === 'error'" class="card error">
      <h2>无法开始</h2>
      <p>{{ errorMessage }}</p>
      <p class="muted">检查 query 参数（project / app_version）是否正确；或后端是否可达。</p>
    </section>

    <!-- 需要登录 -->
    <section v-else-if="phase === 'need-login'" class="card">
      <h2>需要登录</h2>
      <p>本视图要求当前 user 已登录（创建 run 走 Bearer JWT 鉴权）。</p>
      <button class="btn" @click="goLogin">前往登录</button>
    </section>

    <!-- 加载中 -->
    <section v-else-if="phase === 'init' || phase === 'loading-program' || phase === 'creating-run'" class="card">
      <p class="status">{{ statusLabel(phase) }}…</p>
    </section>

    <!-- 运行中 -->
    <section v-else-if="phase === 'running' && run" class="participant__runtime">
      <IframeSandbox
        ref="sandboxRef"
        :program-js="programJs"
        :run="run"
        :project-id="projectId"
        :parent-origin="parentOrigin"
        @program-ready="onProgramReady"
        @data-changed="onDataChanged"
        @event-recorded="onEventRecorded"
        @program-error="onProgramError"
        @run-finished="onRunFinished"
        @host-error="onHostError"
        @status="onSandboxStatus"
      />
      <details class="participant__program-source">
        <summary>查看 program.js 源码（debug）</summary>
        <pre><code>{{ programJs }}</code></pre>
      </details>
    </section>

    <!-- 完成 -->
    <section v-else-if="phase === 'finished'" class="card finished">
      <h2>已完成</h2>
      <p>
        run 状态：<strong :data-status="finalStatus">{{ finalStatus }}</strong>
      </p>
      <p class="muted">
        run_data: <code>{{ lastDataCount }}</code> 条 ·
        run_events: <code>{{ lastEventCount }}</code> 条
      </p>
      <p v-if="errorMessage" class="warn">⚠ {{ errorMessage }}</p>
      <div class="actions">
        <a class="btn" :href="`/?project=${projectId}`">返回首页</a>
      </div>
    </section>
  </main>
</template>

<style scoped>
.participant {
  max-width: 1100px;
  margin: 2rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
}
.participant__header h1 {
  font-size: 1.4rem;
  margin: 0 0 0.5rem;
}
.participant__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  font-size: 0.9rem;
  margin-bottom: 1rem;
}
.badge {
  padding: 0.2rem 0.6rem;
  border-radius: 6px;
  background: #eaeef2;
  color: #1a1a1a;
  font-size: 0.8rem;
}
.badge[data-phase='running'] { background: #ddf4ff; color: #0969da; }
.badge[data-phase='finished'] { background: #dafbe1; color: #1a7f37; }
.badge[data-phase='abandoned'] { background: #fff8c5; color: #9a6700; }
.badge[data-phase='error'] { background: #ffebe9; color: #cf222e; }
.muted { color: #6e7681; }
.card {
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  padding: 1.5rem;
  margin: 1rem 0;
}
.card.error { border-color: #cf222e; }
.card.finished { border-color: #1a7f37; }
.status { color: #6e7681; }
.warn { color: #9a6700; }
.btn {
  display: inline-block;
  padding: 0.5rem 1rem;
  background: #2563eb;
  color: #fff;
  text-decoration: none;
  border-radius: 6px;
  border: 0;
  cursor: pointer;
  font: inherit;
}
.btn:hover { background: #1d4ed8; }
.participant__runtime {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.participant__program-source {
  background: #f6f8fa;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  padding: 0.75rem 1rem;
}
.participant__program-source summary {
  cursor: pointer;
  font-size: 0.9rem;
  color: #57606a;
}
.participant__program-source pre {
  max-height: 320px;
  overflow: auto;
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 4px;
  padding: 0.5rem;
  font-size: 0.8rem;
  margin: 0.5rem 0 0;
}
[data-status='completed'] { color: #1a7f37; }
[data-status='abandoned'] { color: #9a6700; }
[data-status='error'] { color: #cf222e; }
</style>
