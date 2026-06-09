<script setup lang="ts">
// 空状态占位
defineProps<{
  icon?: string
  title: string
  description?: string
}>()
</script>

<template>
  <div class="empty">
    <div class="empty-icon" aria-hidden="true">{{ icon ?? '◌' }}</div>
    <div class="empty-title">{{ title }}</div>
    <div v-if="description" class="empty-desc">{{ description }}</div>
    <div v-if="$slots.action" class="empty-action">
      <slot name="action" />
    </div>
  </div>
</template>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-12) var(--space-6);
  text-align: center;
  color: var(--text-2);
}
.empty-icon {
  font-size: 36px;
  opacity: 0.5;
  margin-bottom: var(--space-2);
}
.empty-title {
  color: var(--text-1);
  font-size: var(--fs-lg);
  font-weight: var(--fw-medium);
}
.empty-desc {
  font-size: var(--fs-sm);
  max-width: 360px;
  line-height: var(--lh-snug);
}
.empty-action { margin-top: var(--space-3); }
</style>
