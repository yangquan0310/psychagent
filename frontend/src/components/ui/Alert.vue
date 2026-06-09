<script setup lang="ts">
// 通用 Alert —— 4 变体
type Variant = 'info' | 'success' | 'warning' | 'danger'

withDefaults(
  defineProps<{
    variant?: Variant
    title?: string
    closable?: boolean
  }>(),
  { variant: 'info', closable: false },
)

const emit = defineEmits<{ (e: 'close'): void }>()
</script>

<template>
  <div :class="['alert', `alert-${variant}`]" role="alert">
    <div class="alert-icon" aria-hidden="true">
      <slot name="icon">
        <template v-if="variant === 'success'">✓</template>
        <template v-else-if="variant === 'warning'">!</template>
        <template v-else-if="variant === 'danger'">✕</template>
        <template v-else>i</template>
      </slot>
    </div>
    <div class="alert-body">
      <div v-if="title" class="alert-title">{{ title }}</div>
      <div class="alert-message"><slot /></div>
    </div>
    <button v-if="closable" type="button" class="alert-close" @click="emit('close')" aria-label="关闭">×</button>
  </div>
</template>

<style scoped>
.alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid;
  font-size: var(--fs-sm);
}
.alert-icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-full);
  font-weight: var(--fw-bold);
  font-size: 12px;
}
.alert-body { flex: 1; min-width: 0; }
.alert-title { font-weight: var(--fw-semibold); margin-bottom: 2px; color: var(--text-1); }
.alert-message { color: var(--text-2); line-height: var(--lh-snug); }
.alert-close {
  color: var(--text-2);
  font-size: 18px;
  line-height: 1;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
}
.alert-close:hover { color: var(--text-1); background: rgba(255,255,255,0.06); }

.alert-info {
  background: rgba(59, 130, 246, 0.08);
  border-color: rgba(59, 130, 246, 0.30);
  color: var(--text-1);
}
.alert-info .alert-icon { background: var(--info); color: #fff; }

.alert-success {
  background: rgba(34, 197, 94, 0.08);
  border-color: rgba(34, 197, 94, 0.30);
}
.alert-success .alert-icon { background: var(--success); color: #052e10; }

.alert-warning {
  background: rgba(245, 158, 11, 0.08);
  border-color: rgba(245, 158, 11, 0.30);
}
.alert-warning .alert-icon { background: var(--warning); color: #422006; }

.alert-danger {
  background: rgba(239, 68, 68, 0.10);
  border-color: rgba(239, 68, 68, 0.30);
}
.alert-danger .alert-icon { background: var(--danger); color: #fff; }
</style>
