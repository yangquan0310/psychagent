<script setup lang="ts">
/**
 * ChannelStatusDot —— channel 状态指示灯
 *
 * 显示 active/idle/error 三种状态的圆点：
 * - active: 绿色（正在处理）
 * - idle: 灰色（空闲）
 * - error: 红色（出错）
 */

defineProps<{
  status: 'active' | 'idle' | 'error' | 'archived'
}>()
</script>

<template>
  <span :class="['status-dot', status]" :title="status" />
</template>

<style scoped>
.status-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-dot.active {
  background: #22c55e;
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.5);
  animation: pulse 2s infinite;
}

.status-dot.idle {
  background: #94a3b8;
}

.status-dot.error {
  background: #ef4444;
  box-shadow: 0 0 6px rgba(239, 68, 68, 0.5);
}

.status-dot.archived {
  background: #e2e8f0;
}

@keyframes pulse {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.6;
  }
}
</style>
