<script setup lang="ts">
// Project status 徽标
import type { ProjectStatus } from '../api/projects'

const props = defineProps<{ status: ProjectStatus }>()

const labelMap: Record<ProjectStatus, string> = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
}
const toneMap: Record<ProjectStatus, string> = {
  draft: 'neutral',
  published: 'success',
  archived: 'warning',
}
</script>

<template>
  <span :class="['status-badge', `tone-${toneMap[props.status]}`]">
    <span class="dot" aria-hidden="true" />
    {{ labelMap[props.status] }}
  </span>
</template>

<style scoped>
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: var(--radius-full);
  font-size: var(--fs-xs);
  font-weight: var(--fw-medium);
  border: 1px solid;
  line-height: 1.4;
}
.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.tone-neutral {
  background: rgba(148, 163, 184, 0.10);
  border-color: rgba(148, 163, 184, 0.30);
  color: var(--draft);
}
.tone-neutral .dot { background: var(--draft); }

.tone-success {
  background: rgba(34, 197, 94, 0.10);
  border-color: rgba(34, 197, 94, 0.30);
  color: var(--published);
}
.tone-success .dot { background: var(--published); }

.tone-warning {
  background: rgba(245, 158, 11, 0.10);
  border-color: rgba(245, 158, 11, 0.30);
  color: var(--archived);
}
.tone-warning .dot { background: var(--archived); }
</style>
