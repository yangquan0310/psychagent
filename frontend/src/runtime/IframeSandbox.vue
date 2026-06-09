<script setup lang="ts">
// 沙箱 iframe 组件 —— 在浏览器里跑 researcher 写的 program.js
//
// 安全约束（AGENTS.md）：
// - sandbox="allow-scripts" **不** allow-same-origin（program.js 拿不到 parent 上下文）
// - postMessage 接收端校验 origin（白名单 = window.location.origin）
// - CSP: connect-src 'none' 阻断 iframe 内 fetch/XHR
// - program.js 用 indirect eval 在 iframe 内全局作用域执行
//   （不 new Function —— new Function 仍能拿宿主 closure；indirect eval + sandbox
//   双重切断外层访问）
//
// 协议：见 runtime/postMessage.ts
// - iframe → parent: program_ready / data_value / data_set / event_recorded / error / run_finished
// - parent → iframe: host_data_get / host_data_set / host_event / host_run_status

import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  buildSandboxSrcdocWithAssets,
  isOriginAllowed,
  MAX_DATA_KEY_CHARS,
  MAX_DATA_VALUE_BYTES,
  MAX_EVENT_PAYLOAD_BYTES,
  PROTOCOL_VERSION,
  type IframeToHostMessage,
} from '../runtime/postMessage'
import {
  patchRunStatus,
  postRunEvent,
  putRunData,
  ApiError,
  type Run,
} from '../api/runtime'

const props = defineProps<{
  /** program.js 源码（要 <= 200KB） */
  programJs: string
  /** 当前 run —— 父组件已创建好 */
  run: Run
  /** project id —— 用于转发 run_data / run_events */
  projectId: string
  /** 父组件 origin —— 等同 window.location.origin（强校验） */
  parentOrigin: string
  /**
   * v0.3.2+：使用模式
   *   - 'subject'（被试端，默认）：纯 iframe 占满全屏，无 debug panel
   *   - 'researcher'（研究者端 PreviewSandbox）：带右侧状态/事件/数据 panel
   * ParticipantView 走 subject 模式；
   * PreviewSandbox 走 researcher 模式（preview 调试需要看事件流）。
   */
  mode?: 'subject' | 'researcher'
}>()

const emit = defineEmits<{
  /** program.js 已 ready（postMessage 收到 program_ready） */
  (e: 'program-ready', entry: string): void
  /** 任意 data 操作完成（get 或 set） */
  (e: 'data-changed', key: string, value: unknown): void
  /** 事件已落库 */
  (e: 'event-recorded', kind: string, eventId: string): void
  /** program.js 内部未捕获错误 */
  (e: 'program-error', message: string, stack?: string): void
  /** program.js 主动结束 run */
  (e: 'run-finished', status: 'completed' | 'abandoned' | 'error'): void
  /** 后端错误（持久化/事件失败）—— UI 决定是否 toast */
  (e: 'host-error', stage: string, err: Error): void
  /** 状态变化（用于 UI 展示） */
  (e: 'status', status: 'loading' | 'ready' | 'finished' | 'error' | 'abandoned'): void
}>()

//—— state ——

const iframeEl = ref<HTMLIFrameElement | null>(null)
const status = ref<'loading' | 'ready' | 'finished' | 'error' | 'abandoned'>('loading')
const lastEventLog = ref<Array<{ ts: string; kind: string; payload: unknown }>>([])
const lastDataLog = ref<Array<{ ts: string; key: string; op: 'get' | 'set'; value?: unknown }>>([])

function setStatus(s: typeof status.value) {
  status.value = s
  emit('status', s)
}

function logEvent(kind: string, payload: unknown) {
  lastEventLog.value = [
    ...lastEventLog.value.slice(-19),
    { ts: new Date().toISOString(), kind, payload },
  ]
}

function logData(key: string, op: 'get' | 'set', value?: unknown) {
  lastDataLog.value = [
    ...lastDataLog.value.slice(-19),
    { ts: new Date().toISOString(), key, op, value },
  ]
}

//—— postMessage handler ——

/** 处理 iframe 发的消息 */
async function handleMessage(event: MessageEvent): Promise<void> {
  // 1) origin 校验（拒绝 null / '*' / 不匹配）
  if (!isOriginAllowed(event.origin, props.parentOrigin)) {
    return
  }
  // 2) source 必须是我们的 iframe
  if (!iframeEl.value || event.source !== iframeEl.value.contentWindow) {
    return
  }
  const data = event.data as IframeToHostMessage | null
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') {
    return
  }
  // 3) protocol_version 校验
  if (data.protocol_version !== PROTOCOL_VERSION) {
    return
  }

  try {
    switch (data.type) {
      case 'program_ready':
        setStatus('ready')
        emit('program-ready', data.entry)
        break

      case 'data_value': {
        // iframe 响应 host_data_get —— 我没发起过这个 get 也接受
        // （简单实现：先 log，真实写入由 host_data_set 路径覆盖）
        logData(data.key, 'get', data.value)
        emit('data-changed', data.key, data.value)
        break
      }

      case 'data_set': {
        // iframe 响应 host_data_set ack
        logData(data.key, 'set')
        emit('data-changed', data.key, undefined)
        break
      }

      case 'event_recorded': {
        // iframe 响应 host_event
        logEvent(data.kind, undefined)
        emit('event-recorded', data.kind, data.event_id)
        break
      }

      case 'error': {
        setStatus('error')
        emit('program-error', data.message, data.stack)
        break
      }

      case 'run_finished': {
        const newStatus = data.status
        try {
          await patchRunStatus(props.projectId, props.run.id, newStatus)
          // 把后端 run status 映射到 UI status：completed -> finished
          const uiStatus: 'finished' | 'abandoned' | 'error' =
            newStatus === 'completed' ? 'finished' : (newStatus as 'abandoned' | 'error')
          setStatus(uiStatus)
          emit('run-finished', newStatus)
        } catch (err) {
          emit('host-error', 'patch-status', err instanceof Error ? err : new Error(String(err)))
        }
        break
      }

      default:
        // 未知 type —— 静默忽略
        break
    }
  } catch (err) {
    emit('host-error', 'handle-message', err instanceof Error ? err : new Error(String(err)))
  }
}

//—— host → iframe 主动发起 ——

/** 从 iframe 内取持久化值 —— iframe 内部负责回 data_value 消息 */
function postDataGet(key: string): void {
  if (!iframeEl.value?.contentWindow) return
  iframeEl.value.contentWindow.postMessage(
    { type: 'host_data_get', key, request_id: nextReqId(), protocol_version: PROTOCOL_VERSION },
    props.parentOrigin,
  )
}

/** 替 iframe 写持久化值 —— 先 PUT backend，再通知 iframe */
async function postDataSet(
  key: string,
  value: unknown,
  meta?: Record<string, unknown>,
): Promise<void> {
  if (typeof key !== 'string' || key.length === 0) {
    throw new ApiError('data_set: key required', 400, 'iframe', null)
  }
  if (key.length > MAX_DATA_KEY_CHARS) {
    throw new ApiError(`data_set: key too long (>${MAX_DATA_KEY_CHARS})`, 400, 'iframe', null)
  }
  // 体积校验（防止被试塞大对象）
  let serialized: string
  try {
    serialized = JSON.stringify(value)
  } catch (err) {
    throw new ApiError('data_set: value not JSON-serializable', 400, 'iframe', null)
  }
  if (serialized.length > MAX_DATA_VALUE_BYTES) {
    throw new ApiError(
      `data_set: value too large (${serialized.length} > ${MAX_DATA_VALUE_BYTES})`,
      400,
      'iframe',
      null,
    )
  }
  await putRunData(props.projectId, props.run.id, key, value, meta ?? {})
  logData(key, 'set', value)
  if (iframeEl.value?.contentWindow) {
    iframeEl.value.contentWindow.postMessage(
      { type: 'host_data_set', key, request_id: nextReqId(), protocol_version: PROTOCOL_VERSION },
      props.parentOrigin,
    )
  }
  emit('data-changed', key, value)
}

/** 替 iframe 上报事件 —— 先 POST backend，再通知 iframe */
async function postEvent(
  kind: string,
  payload?: Record<string, unknown>,
): Promise<string> {
  if (typeof kind !== 'string' || kind.length === 0) {
    throw new ApiError('event: kind required', 400, 'iframe', null)
  }
  let payloadStr = '{}'
  if (payload !== undefined && payload !== null) {
    try {
      payloadStr = JSON.stringify(payload)
    } catch {
      throw new ApiError('event: payload not JSON-serializable', 400, 'iframe', null)
    }
  }
  if (payloadStr.length > MAX_EVENT_PAYLOAD_BYTES) {
    throw new ApiError(
      `event: payload too large (${payloadStr.length} > ${MAX_EVENT_PAYLOAD_BYTES})`,
      400,
      'iframe',
      null,
    )
  }
  const { event } = await postRunEvent(props.projectId, props.run.id, kind, payload ?? {})
  logEvent(kind, payload)
  if (iframeEl.value?.contentWindow) {
    iframeEl.value.contentWindow.postMessage(
      {
        type: 'host_event',
        kind,
        event_id: event.id,
        request_id: nextReqId(),
        protocol_version: PROTOCOL_VERSION,
      },
      props.parentOrigin,
    )
  }
  emit('event-recorded', kind, event.id)
  return event.id
}

/** 同步 run 状态到 iframe（仅通知） */
function postRunStatus(s: 'active' | 'completed' | 'abandoned' | 'error'): void {
  if (!iframeEl.value?.contentWindow) return
  iframeEl.value.contentWindow.postMessage(
    { type: 'host_run_status', status: s, protocol_version: PROTOCOL_VERSION },
    props.parentOrigin,
  )
}

let _reqSeq = 0
function nextReqId(): string {
  _reqSeq += 1
  return `${Date.now()}-${_reqSeq}`
}

// 暴露给父组件（ParticipantView）的主动 API
defineExpose({ postDataGet, postDataSet, postEvent, postRunStatus, getStatus: () => status.value })

//—— 生命周期 ——

let srcdocCache: string | null = null

async function buildSrcDoc(): Promise<string> {
  if (srcdocCache) return srcdocCache
  srcdocCache = await buildSandboxSrcdocWithAssets(props.programJs, props.parentOrigin)
  return srcdocCache
}

onMounted(async () => {
  window.addEventListener('message', handleMessage)
  if (iframeEl.value) {
    iframeEl.value.srcdoc = await buildSrcDoc()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('message', handleMessage)
})

// program.js 改了重新加载 iframe
watch(
  () => props.programJs,
  async () => {
    srcdocCache = null
    if (iframeEl.value) {
      setStatus('loading')
      iframeEl.value.srcdoc = await buildSrcDoc()
    }
  },
)

// 主动把当前 run status 同步给 iframe
watch(
  () => props.run.status,
  (s) => postRunStatus(s),
  { immediate: false },
)

// 调试用：暴露部分内部数据（dev console）
// —— 必须加 prod 守卫：任意 XSS 都可能通过 __psychSandbox.postRunStatus('completed')
// 伪造 run 落库，或 postDataSet 写假数据。
if (import.meta.env.MODE !== 'production' && typeof window !== 'undefined') {
  ;(window as unknown as { __psychSandbox?: unknown }).__psychSandbox = {
    postDataGet,
    postDataSet,
    postEvent,
    postRunStatus,
    getRun: () => props.run,
  }
}
</script>

<template>
  <div class="sandbox" :class="`sandbox--${mode ?? 'subject'}`">
    <div class="sandbox__frame-wrap">
      <iframe
        ref="iframeEl"
        class="sandbox__frame"
        sandbox="allow-scripts"
        title="program.js sandbox"
        referrerpolicy="no-referrer"
      />
    </div>
    <!-- v0.3.2+：subject 模式不渲染 panel（被试只看程序，不看 debug 信息） -->
    <div v-if="(mode ?? 'subject') === 'researcher'" class="sandbox__panel">
      <div class="sandbox__status">
        状态：<strong :data-status="status">{{ status }}</strong>
        · run id: <code>{{ run.id }}</code>
      </div>
      <div class="sandbox__log">
        <h4>事件流（最近 20 条）</h4>
        <ul v-if="lastEventLog.length">
          <li v-for="(e, i) in lastEventLog" :key="`ev-${i}`">
            <code>{{ e.ts }}</code> · <code>{{ e.kind }}</code>
          </li>
        </ul>
        <p v-else class="empty">暂无事件</p>

        <h4>数据操作（最近 20 条）</h4>
        <ul v-if="lastDataLog.length">
          <li v-for="(d, i) in lastDataLog" :key="`d-${i}`">
            <code>{{ d.ts }}</code> · <code>{{ d.op }}</code>
            <code>{{ d.key }}</code>
            <span v-if="d.op === 'set'" class="muted">
              = {{ JSON.stringify(d.value) }}
            </span>
          </li>
        </ul>
        <p v-else class="empty">暂无数据操作</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
/**
 * v0.3.2+：被试端（subject 模式）固定 800x600 居中。
 * 原因：jsPsych 8.x 的设计目标是 800x600（jsPsych 标准 viewport），
 *       浏览器窗口变化时实验页面不缩放、不移动，保证被试体验稳定。
 *       屏幕过小（< 800x600）时退化为 100% 自适应（保留最小可用性）。
 */
.sandbox {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  min-height: 480px;
  padding: 1rem;
  box-sizing: border-box;
}
.sandbox--subject .sandbox__frame-wrap {
  width: 800px;
  height: 600px;
  max-width: 100%;
  max-height: 100%;
}
.sandbox__frame-wrap {
  background: #fff;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  overflow: hidden;
  min-height: 480px;
}
.sandbox__frame {
  width: 100%;
  height: 100%;
  min-height: 480px;
  border: 0;
  display: block;
  background: #fff;
}
.sandbox--researcher {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 1rem;
}
.sandbox--researcher .sandbox__frame-wrap {
  width: auto;
  height: auto;
}
.sandbox__panel {
  background: #f6f8fa;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  padding: 1rem;
  font-size: 0.9rem;
  overflow: auto;
  max-height: 600px;
}
.sandbox__status {
  margin-bottom: 0.75rem;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid #d0d7de;
}
.sandbox__status strong[data-status='loading'] { color: #6e7681; }
.sandbox__status strong[data-status='ready'] { color: #1a7f37; }
.sandbox__status strong[data-status='finished'] { color: #0969da; }
.sandbox__status strong[data-status='abandoned'] { color: #9a6700; }
.sandbox__status strong[data-status='error'] { color: #cf222e; }
.sandbox__log h4 {
  margin: 0.75rem 0 0.25rem;
  font-size: 0.85rem;
  color: #57606a;
}
.sandbox__log ul {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.8rem;
}
.sandbox__log li {
  padding: 0.15rem 0;
  border-bottom: 1px dashed #d0d7de;
}
.sandbox__log code {
  font-size: 0.8rem;
}
.sandbox__log .empty {
  color: #8c959f;
  font-size: 0.8rem;
  margin: 0.25rem 0;
}
.muted {
  color: #6e7681;
  font-size: 0.75rem;
  word-break: break-all;
}

@media (max-width: 768px) {
  .sandbox {
    grid-template-columns: 1fr;
  }
}
</style>
