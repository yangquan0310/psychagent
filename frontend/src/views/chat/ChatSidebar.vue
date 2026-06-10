<script setup lang="ts">
/**
 * ChatSidebar —— 当前 project 的 sessions 列表
 *  - 点击切换 active session
 *  - "新会话"按钮 → createSession
 *  - 列表项右侧"删除"按钮 → 调 store.deleteSession
 *    带 confirm 弹窗（避免误删）
 *  - 顶部 chevron 按钮可折叠/展开（48px ↔ 220px）
 *  - 显示 created_at + 消息数（消息数从 store 已加载的缓存推算，未加载则 ?）
 *
 * 会话切换走 store 状态（不跳路由），原因：
 *  - 项目详情页的 4 个 tab 走组件内 ref 状态，不嵌套子路由（见 ProjectDetailView 注释）
 *  - 之前 router.push(`/projects/<id>/chat/<sessionId>`) 没有对应路由，命中 404 → "页面不存在"
 */

import { computed, onMounted, ref, watch } from 'vue'

import { useChatStore } from '@/stores/chat'

const props = defineProps<{
  projectId: string
  /** 受控折叠态（从父级 ChatTabView 透传进来） */
  collapsed?: boolean
}>()

/** sidebar 折叠态：默认展开（220px），折叠后 48px 仅留 icon 列 */
const collapsed = ref<boolean>(props.collapsed ?? false)
const emit = defineEmits<{
  (e: 'update:collapsed', value: boolean): void
}>()
function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
  emit('update:collapsed', collapsed.value)
}

const chatStore = useChatStore()
const creating = ref<boolean>(false)
const createError = ref<string>('')

const sessions = computed(() => chatStore.activeSessions)

const activeId = computed<string | null>(() => chatStore.activeSessionId)

function messageCountFor(sessionId: string): string {
  const msgs = chatStore.messagesBySession[sessionId]
  if (!msgs) return '—'
  return String(msgs.length)
}

function formatTime(iso: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const now = Date.now()
    const sameDay = new Date(now).toDateString() === d.toDateString()
    if (sameDay) {
      return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    }
    return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
  } catch {
    return iso
  }
}

async function onSelect(sessionId: string): Promise<void> {
  await chatStore.selectSession(sessionId)
}

// —— 删除会话 ——
// 简单 confirm 弹窗（产品上没要求 fancy 模态）。删中按钮 disabled 防双击。
const deletingId = ref<string>('')
const deleteError = ref<string>('')

function confirmDelete(s: { id: string; created_at: string }): void {
  const ts = formatTime(s.created_at)
  const ok = window.confirm(
    `删除会话（${ts || s.id.slice(0, 8)}）？\n\n该会话下的所有消息会一并删除，已生成的 app 版本不会被影响。`,
  )
  if (!ok) return
  void doDelete(s.id)
}

async function doDelete(sessionId: string): Promise<void> {
  if (deletingId.value) return
  deleteError.value = ''
  deletingId.value = sessionId
  try {
    const ok = await chatStore.deleteSession(sessionId)
    if (!ok) {
      deleteError.value = chatStore.lastError
    }
  } finally {
    deletingId.value = ''
  }
}

async function onCreate(): Promise<void> {
  if (creating.value) return
  createError.value = ''
  creating.value = true
  try {
    const created = await chatStore.createSession(props.projectId)
    if (created) {
      await chatStore.selectSession(created.id)
    }
  } catch {
    createError.value = chatStore.lastError
  } finally {
    creating.value = false
  }
}

onMounted(() => {
  void chatStore.refreshSessions(props.projectId)
})

watch(
  () => props.projectId,
  (id) => {
    if (id) void chatStore.refreshSessions(id)
  },
)

watch(
  () => props.collapsed,
  (v) => {
    if (typeof v === 'boolean') collapsed.value = v
  },
)
</script>

<template>
  <aside :class="['sidebar', { collapsed }]">
    <div class="head">
      <span v-if="!collapsed" class="title">AI 协作会话</span>
      <button
        v-if="!collapsed"
        type="button"
        class="new-btn"
        :disabled="creating"
        :title="creating ? '创建中…' : '新建会话'"
        @click="onCreate"
      >
        {{ creating ? '…' : '+ 新会话' }}
      </button>
      <button
        v-if="collapsed"
        type="button"
        class="new-btn-icon"
        :disabled="creating"
        :title="creating ? '创建中…' : '新建会话'"
        @click="onCreate"
      >
        ＋
      </button>
    </div>

    <div v-if="!collapsed" class="body">
      <div v-if="chatStore.loadingSessions" class="state">加载中…</div>
      <div v-else-if="sessions.length === 0" class="state empty">
        <p>暂无会话</p>
        <p class="sub">点击"+ 新会话"开始第一次 AI 协作</p>
      </div>
      <ul v-else class="session-list">
        <li
          v-for="s in sessions"
          :key="s.id"
          :class="['session-item', { active: s.id === activeId }]"
          tabindex="0"
          @click="onSelect(s.id)"
          @keyup.enter="onSelect(s.id)"
        >
          <div class="row1">
            <span class="time">{{ formatTime(s.created_at) }}</span>
            <span class="count">{{ messageCountFor(s.id) }} 条</span>
          </div>
          <div class="row2">
            <div class="sid">{{ s.id.slice(0, 8) }}…</div>
            <button
              type="button"
              class="del-btn"
              :disabled="deletingId === s.id"
              :title="deletingId === s.id ? '删除中…' : '删除该会话'"
              @click.stop="confirmDelete(s)"
            >
              {{ deletingId === s.id ? '…' : '✕' }}
            </button>
          </div>
        </li>
      </ul>
    </div>

    <!-- 浮动在底部的折叠/展开按钮（不被 flex 撑出的滚动区挤掉） -->
    <button
      type="button"
      class="collapse-fab"
      :title="collapsed ? '展开会话列表' : '折叠会话列表'"
      @click="toggleCollapsed"
    >
      <span v-if="collapsed">›</span>
      <span v-else>‹</span>
    </button>

    <div v-if="!collapsed && createError" class="banner-error">{{ createError }}</div>
    <div v-if="!collapsed && deleteError" class="banner-error">{{ deleteError }}</div>
  </aside>
</template>

<style scoped>
.sidebar {
  position: relative;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  transition: width var(--duration-base) var(--ease-out);
  width: 220px;
}
.sidebar.collapsed {
  width: 48px;
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.6rem 0.75rem;
  border-bottom: 1px solid #e5e7eb;
  background: #f8fafc;
  flex-shrink: 0;
}
.sidebar.collapsed .head {
  padding: 0.6rem 0.4rem;
  justify-content: center;
}
.title {
  font-weight: 600;
  font-size: 0.9rem;
  color: #334155;
}
.new-btn {
  background: #2563eb;
  color: #fff;
  border: none;
  padding: 0.3rem 0.6rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.8rem;
}
.new-btn:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.new-btn-icon {
  background: #2563eb;
  color: #fff;
  border: none;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 1rem;
  line-height: 1;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.new-btn-icon:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.sidebar-foot-spacer {
  flex: 1;
}
.state {
  padding: 1.5rem 0.75rem;
  text-align: center;
  color: #64748b;
  font-size: 0.9rem;
}
.empty .sub {
  font-size: 0.8rem;
  color: #94a3b8;
  margin-top: 0.25rem;
}
.session-list {
  list-style: none;
  margin: 0;
  padding: 0.25rem 0.25rem 2.6rem;  /* 底部留空让 collapse-fab 不盖最后一项 */
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}
.session-item {
  padding: 0.55rem 0.6rem;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  margin-bottom: 0.25rem;
  transition: background 0.12s, border-color 0.12s;
}
.session-item:hover {
  background: #f1f5f9;
}
.session-item.active {
  background: #eff6ff;
  border-color: #93c5fd;
}
.row1 {
  display: flex;
  justify-content: space-between;
  font-size: 0.8rem;
  color: #64748b;
}
.count {
  background: #e2e8f0;
  color: #475569;
  padding: 0 0.4rem;
  border-radius: 999px;
  font-size: 0.7rem;
}
.sid {
  font-family: ui-monospace, "SF Mono", Consolas, monospace;
  font-size: 0.75rem;
  color: #94a3b8;
  margin-top: 0.2rem;
}
.row2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
}
.del-btn {
  background: transparent;
  border: 1px solid #e5e7eb;
  color: #94a3b8;
  font-size: 0.7rem;
  line-height: 1;
  width: 1.4rem;
  height: 1.4rem;
  border-radius: 4px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: all 0.12s;
}
.del-btn:hover:not(:disabled) {
  background: #fee2e2;
  color: #991b1b;
  border-color: #fca5a5;
}
.del-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.banner-error {
  margin: 0.5rem;
  padding: 0.4rem 0.6rem;
  border-radius: 4px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.8rem;
}
.collapse-fab {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(100% - 0.8rem);
  height: 1.8rem;
  border-radius: 6px;
  border: 1px solid #e5e7eb;
  background: rgba(255, 255, 255, 0.96);
  color: #64748b;
  cursor: pointer;
  font-size: 1.1rem;
  line-height: 1;
  padding: 0;
  transition: all 0.12s;
  z-index: 5;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}
.collapse-fab:hover {
  background: #f1f5f9;
  color: #1e293b;
  border-color: #cbd5e1;
}
</style>
