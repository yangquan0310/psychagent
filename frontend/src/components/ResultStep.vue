<script setup lang="ts">
// 结果页 —— 显示 AI反馈（用 <pre>保留格式）
//底部显示状态 /模型 /耗时 +"再来一次"按钮
import type { CreateResponseResponse } from '../api'

const props = defineProps<{
 result: CreateResponseResponse
}>()

const emit = defineEmits<{
 (e: 'reset'): void
}>()

const statusLabel = {
 'ai-responded': 'AI 已回复',
 failed: 'AI 调用失败（已回退到占位反馈）',
 pending: '处理中',
 submitted: '已提交',
}[props.result.status]

const isFailed = props.result.status === 'failed'
</script>

<template>
 <section class="result">
 <h1>AI反馈</h1>

 <div class="status-row">
 <span class="badge" :class="{ ok: !isFailed, warn: isFailed }">
 {{ statusLabel }}
 </span>
 <span v-if="result.model" class="meta">模型：{{ result.model }}</span>
 <span v-if="result.latency_ms != null" class="meta">
耗时：{{ (result.latency_ms /1000).toFixed(2) }}s
 </span>
 </div>

 <pre class="ai-text">{{ result.ai_reply || '（暂无回复）' }}</pre>

 <div class="actions">
 <button type="button" @click="emit('reset')">再来一次</button>
 </div>
 </section>
</template>

<style scoped>
.result {
 max-width:720px;
 margin:3rem auto;
 padding:01.5rem;
 font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
 "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
 color:#1a1a1a;
}
h1 {
 font-size:1.6rem;
 margin:01rem;
}
.status-row {
 display:flex;
 gap:0.75rem;
 align-items:center;
 margin-bottom:0.75rem;
 flex-wrap:wrap;
}
.badge {
 padding:0.2rem0.7rem;
 border-radius:12px;
 font-weight:600;
 font-size:0.75rem;
}
.badge.ok {
 background:#d6f5dc;
 color:#0a7a36;
}
.badge.warn {
 background:#ffe8b0;
 color:#a06a00;
}
.meta {
 color:#666;
 font-size:0.85rem;
 font-family:ui-monospace, SFMono-Regular, Menlo, monospace;
}
.ai-text {
 background:#f8fafc;
 border:1px solid #e2e8f0;
 border-radius:8px;
 padding:1rem1.25rem;
 white-space:pre-wrap;
 word-break:break-word;
 font-family:ui-monospace, SFMono-Regular, Menlo, monospace;
 font-size:0.95rem;
 line-height:1.6;
 margin:0;
}
.actions {
 margin-top:1.5rem;
 display:flex;
 justify-content:flex-end;
}
button {
 padding:0.7rem1.5rem;
 font-size:1rem;
 font-weight:500;
 border:none;
 border-radius:6px;
 background:#2563eb;
 color:#fff;
 cursor:pointer;
}
button:hover {
 background:#1d4ed8;
}
</style>
