<script setup lang="ts">
// 通用 loading 转圈 + 居中容器
withDefaults(
  defineProps<{
    size?: 'sm' | 'md' | 'lg'
    label?: string
    block?: boolean
  }>(),
  { size: 'md', block: false },
)
</script>

<template>
  <div :class="['spinner-wrap', block && 'block']" role="status" :aria-label="label ?? '加载中'">
    <div :class="['spinner', `size-${size}`]" aria-hidden="true">
      <span class="ring" />
    </div>
    <span v-if="label" class="spinner-label">{{ label }}</span>
  </div>
</template>

<style scoped>
.spinner-wrap {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-2);
  font-size: var(--fs-sm);
}
.spinner-wrap.block {
  display: flex;
  justify-content: center;
  padding: var(--space-8) 0;
  width: 100%;
}

.spinner { position: relative; display: inline-block; }
.size-sm { width: 16px; height: 16px; }
.size-md { width: 24px; height: 24px; }
.size-lg { width: 40px; height: 40px; }

.ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.10);
  border-top-color: var(--accent-2);
  border-right-color: var(--accent-3);
  animation: spin 0.8s linear infinite;
}
</style>
