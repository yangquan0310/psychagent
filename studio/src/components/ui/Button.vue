<script setup lang="ts">
// 通用按钮 —— 6 变体 × 3 尺寸 + loading
type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'accent'
type Size = 'sm' | 'md' | 'lg'

withDefaults(
  defineProps<{
    variant?: Variant
    size?: Size
    type?: 'button' | 'submit' | 'reset'
    loading?: boolean
    disabled?: boolean
    block?: boolean
  }>(),
  {
    variant: 'primary',
    size: 'md',
    type: 'button',
    loading: false,
    disabled: false,
    block: false,
  },
)
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || loading"
    :class="['btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', loading && 'is-loading']"
  >
    <span v-if="loading" class="btn-spinner anim-spin" aria-hidden="true">◌</span>
    <span class="btn-content"><slot /></span>
  </button>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  font-weight: var(--fw-medium);
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
  white-space: nowrap;
  user-select: none;
}

.btn:disabled,
.btn.is-loading {
  cursor: not-allowed;
  opacity: 0.55;
}

.btn-sm { padding: 6px 12px; font-size: var(--fs-sm); height: 30px; }
.btn-md { padding: 8px 16px; font-size: var(--fs-md); height: 36px; }
.btn-lg { padding: 10px 20px; font-size: var(--fs-lg); height: 44px; }

.btn-block { width: 100%; }

.btn-primary {
  background: var(--accent-grad);
  color: var(--text-1);
  box-shadow: 0 1px 0 rgba(255,255,255,0.10) inset, 0 0 0 0 rgba(99,102,241,0);
}
.btn-primary:not(:disabled):hover {
  box-shadow: 0 1px 0 rgba(255,255,255,0.15) inset, 0 0 18px rgba(99,102,241,0.45);
  transform: translateY(-1px);
}

.btn-secondary {
  background: var(--bg-2);
  color: var(--text-1);
  border-color: var(--border-2);
}
.btn-secondary:not(:disabled):hover {
  background: var(--bg-3);
  border-color: var(--border-3);
}

.btn-danger {
  background: var(--danger);
  color: #fff;
}
.btn-danger:not(:disabled):hover {
  background: #dc2626;
  box-shadow: 0 0 16px rgba(239, 68, 68, 0.40);
}

.btn-ghost {
  background: transparent;
  color: var(--text-2);
}
.btn-ghost:not(:disabled):hover {
  color: var(--text-1);
  background: var(--bg-2);
}

.btn-accent {
  background: var(--accent-grad-soft);
  color: var(--text-1);
  border-color: rgba(99, 102, 241, 0.35);
}
.btn-accent:not(:disabled):hover {
  border-color: var(--accent-1);
}

.btn-spinner {
  font-size: 14px;
  display: inline-block;
}
</style>
