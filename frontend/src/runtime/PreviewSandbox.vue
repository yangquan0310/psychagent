<script setup lang="ts">
/**
 * PreviewSandbox —— 程序预览沙箱（不写 DB 版）
 *
 * 目的：
 *  - 在 AI 协作 tab 的"程序预览"区直接跑 program.js，研究者即时看到效果
 *  - 与 IframeSandbox（被试端 /runs/new）共用同一份 iframe 沙箱 + postMessage 协议
 *  - **不**创建 run、不写 run_data / run_events
 *    理由：预览是研究者的"先看看"操作，每点一次就污染 run_data 等于把研究者操作
 *    跟被试作答混在一起，违反"不污染被试数据"的研究伦理约束（AGENTS.md）。
 *
 * 协议层（runtime/postMessage.ts）跟 IframeSandbox 完全一致：
 *  - iframe → parent：program_ready / data_value / data_set / event_recorded / error / run_finished
 *  - parent → iframe：host_data_get / host_data_set / host_event / host_run_status
 *
 * 关键差异：
 *  - host_data_get：返回内存里的 stub（同一个 key 一直返回 undefined；不存，写完即丢）
 *  - host_data_set：只回 ack，不发后端
 *  - host_event：只 log，不发后端
 *  - run_finished：不调 PATCH /runs/:id，把 UI status 改 finished 即可
 *
 * 不暴露 __psychSandbox 调试入口（避免 dev console 误触发持久化语义）。
 */

import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import {
  buildSandboxSrcdocWithAssets,
  isOriginAllowed,
  PROTOCOL_VERSION,
  type IframeToHostMessage,
} from './postMessage'

const props = defineProps<{
  /** program.js 源码（要 <= 200KB） */
  programJs: string
  /** 父组件 origin —— 等同 window.location.origin（强校验） */
  parentOrigin: string
}>()

const emit = defineEmits<{
  /** program.js 已 ready（postMessage 收到 program_ready） */
  (e: 'program-ready', entry: string): void
  /** 任意 data 操作完成（get 或 set，preview 阶段只是 log） */
  (e: 'data-touched', key: string, op: 'get' | 'set', value?: unknown): void
  /** 事件已记录（仅 log，未落库） */
  (e: 'event-touched', kind: string, payload?: unknown): void
  /** program.js 内部未捕获错误 */
  (e: 'program-error', message: string, stack?: string): void
  /** program.js 主动结束 run（不调后端） */
  (e: 'program-finished', status: 'completed' | 'abandoned' | 'error'): void
  /** 状态变化（用于 UI 展示） */
  (
    e: 'status',
    status: 'loading' | 'ready' | 'finished' | 'error' | 'abandoned',
  ): void
}>()

//—— state ——

const iframeEl = ref<HTMLIFrameElement | null>(null)
const status = ref<'loading' | 'ready' | 'finished' | 'error' | 'abandoned'>(
  'loading',
)

function setStatus(s: typeof status.value) {
  status.value = s
  emit('status', s)
}

//—— postMessage handler ——

async function handleMessage(event: MessageEvent): Promise<void> {
  // 1) origin 校验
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
        // iframe 响应 host_data_get —— preview 不持久化，value 仅透传
        emit('data-touched', data.key, 'get', data.value)
        break
      }

      case 'data_set': {
        // iframe 响应 host_data_set ack —— preview 不落库
        emit('data-touched', data.key, 'set')
        break
      }

      case 'event_recorded': {
        // iframe 响应 host_event ack —— preview 不落库
        emit('event-touched', data.kind, undefined)
        break
      }

      case 'error': {
        setStatus('error')
        emit('program-error', data.message, data.stack)
        break
      }

      case 'run_finished': {
        // program.js 显式结束 —— preview 不调后端
        const uiStatus: 'finished' | 'abandoned' | 'error' =
          data.status === 'completed'
            ? 'finished'
            : (data.status as 'abandoned' | 'error')
        setStatus(uiStatus)
        emit('program-finished', data.status)
        break
      }

      default:
        // 未知 type —— 静默忽略
        break
    }
  } catch (err) {
    // 静默 —— preview 容错
    console.warn('[PreviewSandbox] handleMessage error:', err)
  }
}

//—— host → iframe 主动发起（全部 stub，不发后端）——

function postDataGet(key: string): void {
  if (!iframeEl.value?.contentWindow) return
  iframeEl.value.contentWindow.postMessage(
    {
      type: 'host_data_get',
      key,
      request_id: nextReqId(),
      protocol_version: PROTOCOL_VERSION,
    },
    props.parentOrigin,
  )
}

function postDataSet(key: string, value: unknown): void {
  if (!iframeEl.value?.contentWindow) return
  // preview 不持久化 —— 只回 ack
  iframeEl.value.contentWindow.postMessage(
    {
      type: 'host_data_set',
      key,
      request_id: nextReqId(),
      protocol_version: PROTOCOL_VERSION,
    },
    props.parentOrigin,
  )
  // 在父组件侧 log 一下 value（debug 用）
  emit('data-touched', key, 'set', value)
}

function postEvent(kind: string, payload?: Record<string, unknown>): void {
  if (!iframeEl.value?.contentWindow) return
  // preview 不落库 —— 只回 ack
  iframeEl.value.contentWindow.postMessage(
    {
      type: 'host_event',
      kind,
      event_id: `preview-${Date.now()}-${kind}`,
      request_id: nextReqId(),
      protocol_version: PROTOCOL_VERSION,
    },
    props.parentOrigin,
  )
  emit('event-touched', kind, payload)
}

/** 通知 iframe run 状态（preview 里 status 永远 active，仅在卸载时切 abandoned） */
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

// 暴露给父组件的主动 API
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
  // 通知 iframe run 结束（abandoned）—— 不影响数据，只是 host 端礼仪
  postRunStatus('abandoned')
})

// program.js 变了重新加载 iframe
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
</script>

<template>
  <div class="sandbox">
    <div class="sandbox__frame-wrap">
      <iframe
        ref="iframeEl"
        class="sandbox__frame"
        sandbox="allow-scripts"
        title="program.js preview sandbox"
        referrerpolicy="no-referrer"
      />
    </div>
  </div>
</template>

<style scoped>
.sandbox {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}
.sandbox__frame-wrap {
  background: #fff;
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  overflow: hidden;
  flex: 1;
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
</style>
