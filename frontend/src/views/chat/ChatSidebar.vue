<script setup lang="ts">
/**
 * ChatSidebar —— 当前 project 的 sessions 列表
 *  - 点击切换 active session
 *  - "新会话"按钮 → createSession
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
}>()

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
</script>

<template>
  <aside class="sidebar">
    <div class="head">
      <span class="title">AI 协作会话</span>
      <button
        type="button"
        class="new-btn"
        :disabled="creating"
        @click="onCreate"
      >
        {{ creating ? '创建中…' : '+ 新会话' }}
      </button>
    </div>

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
        <div class="sid">{{ s.id.slice(0, 8) }}…</div>
      </li>
    </ul>

    <div v-if="createError" class="banner-error">{{ createError }}</div>
  </aside>
</template>

<style scoped>
.sidebar {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.6rem 0.75rem;
  border-bottom: 1px solid #e5e7eb;
  background: #f8fafc;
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
  padding: 0.25rem;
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
.banner-error {
  margin: 0.5rem;
  padding: 0.4rem 0.6rem;
  border-radius: 4px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.8rem;
}
</style>
