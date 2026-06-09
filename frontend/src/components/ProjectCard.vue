<script setup lang="ts">
/**
 * ProjectCard —— 通用项目卡片
 *  - 固定宽 280px / 固定高 200px
 *  - 父容器用 CSS grid 横向铺开，自动按页面宽度调整列数
 *  - 工作台 / 实验大厅复用
 *
 * 用法：
 *   <ProjectCard
 *     :project="p"
 *     :primary-action="{ label: '打开', to: `/projects/${p.id}` }"
 *     @primary="onOpen"
 *   />
 */
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

import Card from './ui/Card.vue'
import StatusBadge from './StatusBadge.vue'
import type { Project, ProjectStatus } from '../api/projects'
import type { LobbyProject } from '../api/lobby'

// ProjectCard 接受两种项目类型（普通项目 / 大厅项目）
type CardProject = Project | LobbyProject

const props = withDefaults(
  defineProps<{
    project: CardProject
    /** 卡片底部主操作 —— 跳路由的，用 RouterLink 渲染 */
    primaryAction?: { label: string; to: string }
    /** 副操作 —— 按钮，emit 'secondary' 事件让父组件处理 */
    secondaryAction?: { label: string }
    /** 是否显示"研究者"标识（仅大厅需要） */
    showOwner?: boolean
    /** 不可进入实验（大厅项目缺 published app） */
    disabled?: boolean
  }>(),
  { showOwner: false, disabled: false, primaryAction: undefined, secondaryAction: undefined },
)

const emit = defineEmits<{
  secondary: [project: CardProject]
}>()

const ownerName = computed<string>(() => {
  if (!props.showOwner) return ''
  const p = props.project as LobbyProject
  return p.owner_display ?? '匿名研究者'
})

const status = computed<ProjectStatus>(() => props.project.status)

const createdAt = computed<string>(() => formatDate(props.project.created_at))

function formatDate(iso: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    return d.toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

function onCardKey(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    // 卡片整体键入 = 触发主操作（如果有）
    if (props.primaryAction) {
      const a = document.activeElement
      if (a instanceof HTMLElement) a.click()
    }
  }
}

function onSecondary() {
  if (props.disabled) return
  emit('secondary', props.project)
}
</script>

<template>
  <Card
    :class="['project-card', disabled && 'is-disabled']"
    padding="md"
    hoverable
  >
    <div class="card-row-top">
      <h3 class="card-title" :title="project.name">{{ project.name }}</h3>
      <StatusBadge :status="status" />
    </div>

    <p v-if="project.description" class="card-desc" :title="project.description">
      {{ project.description }}
    </p>
    <p v-else class="card-desc card-desc--empty">暂无描述</p>

    <div class="card-meta">
      <span v-if="showOwner" class="meta-owner">
        <span class="meta-label">研究者</span>
        <span class="meta-value">{{ ownerName }}</span>
      </span>
      <span class="meta-time">
        <span class="meta-label">{{ showOwner ? '发布' : '创建' }}于</span>
        <span class="meta-value">{{ createdAt }}</span>
      </span>
    </div>

    <div class="card-actions">
      <RouterLink
        v-if="primaryAction && !disabled"
        :to="primaryAction.to"
        class="btn-primary"
      >
        {{ primaryAction.label }}
      </RouterLink>
      <span
        v-else-if="primaryAction && disabled"
        class="btn-primary is-disabled"
        :title="'该实验暂未就绪'"
      >
        暂未就绪
      </span>
      <button
        v-if="secondaryAction"
        type="button"
        class="btn-secondary"
        :disabled="disabled"
        @click="onSecondary"
      >
        {{ secondaryAction.label }}
      </button>
    </div>

    <!-- 键盘可达：父卡片整体可聚焦，回车触发主操作 -->
    <span class="card-focus-sink" tabindex="0" aria-hidden="true" @keydown="onCardKey" />
  </Card>
</template>

<style scoped>
.project-card {
  width: 280px;
  height: 200px;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.project-card.is-disabled {
  opacity: 0.7;
}

/* —— top —— */
.card-row-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}
.card-title {
  font-size: var(--fs-lg);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  margin: 0;
  line-height: var(--lh-snug);
  flex: 1;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-word;
}

/* —— description —— */
.card-desc {
  font-size: var(--fs-sm);
  color: var(--text-2);
  margin: 0;
  line-height: var(--lh-snug);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-height: 0;
}
.card-desc--empty {
  color: var(--text-3);
  font-style: italic;
}

/* —— meta —— */
.card-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
  font-size: var(--fs-xs);
  color: var(--text-3);
  flex-wrap: wrap;
}
.meta-owner,
.meta-time {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}
.meta-label {
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.meta-value {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}

/* —— actions —— */
.card-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
  align-items: center;
  flex-shrink: 0;
}
.btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  height: 32px;
  padding: 0 var(--space-4);
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  background: var(--accent-grad);
  color: var(--text-1);
  border-radius: var(--radius-sm);
  text-decoration: none;
  transition: all var(--duration-fast) var(--ease-out);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.10) inset, 0 0 0 0 rgba(99, 102, 241, 0);
  border: 1px solid transparent;
}
.btn-primary:not(.is-disabled):hover {
  transform: translateY(-1px);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.15) inset, 0 0 18px rgba(99, 102, 241, 0.45);
}
.btn-primary.is-disabled {
  background: var(--bg-2);
  color: var(--text-3);
  cursor: not-allowed;
}
.btn-secondary {
  flex-shrink: 0;
  height: 32px;
  padding: 0 var(--space-3);
  font-size: var(--fs-sm);
  background: var(--bg-2);
  color: var(--text-1);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
}
.btn-secondary:hover:not(:disabled) {
  background: var(--bg-3);
  border-color: var(--border-3);
}
.btn-secondary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* —— 键盘焦点接收器 —— */
.card-focus-sink {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.card-focus-sink:focus-visible {
  outline: 2px solid var(--accent-1);
  outline-offset: -2px;
  border-radius: var(--radius-lg);
  pointer-events: auto;
}
</style>
