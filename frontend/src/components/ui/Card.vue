<script setup lang="ts">
// 通用卡片容器
withDefaults(
  defineProps<{
    hoverable?: boolean
    padding?: 'none' | 'sm' | 'md' | 'lg'
  }>(),
  { hoverable: false, padding: 'md' },
)
</script>

<template>
  <div :class="['card', `pad-${padding}`, hoverable && 'hoverable']">
    <slot />
  </div>
</template>

<style scoped>
.card {
  background: var(--bg-glass);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-lg);
  transition: all var(--duration-base) var(--ease-out);
}
.pad-none { padding: 0; }
.pad-sm { padding: var(--space-3); }
.pad-md { padding: var(--space-5); }
.pad-lg { padding: var(--space-6); }

.hoverable:hover {
  border-color: var(--border-3);
  background: rgba(20, 28, 44, 0.7);
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}
</style>
