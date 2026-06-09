<script setup lang="ts">
// 通用输入框 —— 支持 v-model + 错误提示 + 标签
withDefaults(
  defineProps<{
    modelValue: string
    type?: string
    label?: string
    placeholder?: string
    error?: string
    hint?: string
    disabled?: boolean
    required?: boolean
    autocomplete?: string
    autofocus?: boolean
    id?: string
  }>(),
  {
    type: 'text',
    disabled: false,
    required: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void
}>()

function onInput(ev: Event) {
  emit('update:modelValue', (ev.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="field">
    <label v-if="label" :for="id" class="field-label">
      {{ label }}
      <span v-if="required" class="req" aria-hidden="true">*</span>
    </label>
    <input
      :id="id"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :required="required"
      :autocomplete="autocomplete"
      :autofocus="autofocus"
      :class="['field-input', error && 'has-error']"
      @input="onInput"
    />
    <div v-if="error" class="field-error" role="alert">{{ error }}</div>
    <div v-else-if="hint" class="field-hint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.field-label {
  font-size: var(--fs-sm);
  color: var(--text-2);
  font-weight: var(--fw-medium);
}
.req { color: var(--danger); margin-left: 2px; }

.field-input {
  padding: 10px 12px;
  background: var(--bg-1);
  color: var(--text-1);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  font-size: var(--fs-md);
  height: 40px;
  transition: all var(--duration-fast) var(--ease-out);
}
.field-input::placeholder { color: var(--text-3); }
.field-input:focus {
  outline: none;
  border-color: var(--accent-1);
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18);
  background: var(--bg-2);
}
.field-input:disabled { opacity: 0.55; cursor: not-allowed; }
.field-input.has-error {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.16);
}

.field-error { font-size: var(--fs-xs); color: var(--danger); }
.field-hint { font-size: var(--fs-xs); color: var(--text-3); }
</style>
