<script setup lang="ts">
/**
 * ChannelList —— 左侧 channel 列表（替换 SessionList）
 *
 * 功能：
 * - 点击切换 active channel
 * - "新频道"按钮 → createChannel
 * - 列表项右侧"删除"按钮 → deleteChannel
 * - 顶部 chevron 按钮可折叠/展开（48px ↔ 220px）
 * - 显示 status 指示灯 + title + created_at
 *
 * v0.3.4+：使用 channel API 替代 session API
 */

import { computed, onMounted, ref, watch } from 'vue'

import ChannelStatusDot from '@/components/chat/ChannelStatusDot.vue'
import { listChannels, createChannel, deleteChannel } from '@/api/chat'
import type { ChatChannel } from '@/api/chat'

const props = defineProps<{
  projectId: string
  /** 受控折叠态 */
  collapsed?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:collapsed', value: boolean): void
  (e: 'select', channelId: string): void
  (e: 'delete', channelId: string): void
}>()

const collapsed = ref<boolean>(props.collapsed ?? false)
function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
  emit('update:collapsed', collapsed.value)
}

const channels = ref<ChatChannel[]>([])
const loading = ref<boolean>(false)
const activeChannelId = ref<string | null>(null)
const creating = ref<boolean>(false)
const createError = ref<string>('')

async function refreshChannels(): Promise<void> {
  loading.value = true
  try {
    const res = await listChannels(props.projectId)
    channels.value = res.channels
  } catch (err) {
    console.error('[ChannelList] Failed to load channels:', err)
  } finally {
    loading.value = false
  }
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

function onSelect(channelId: string): void {
  activeChannelId.value = channelId
  emit('select', channelId)
}

async function onCreate(): Promise<void> {
  if (creating.value) return
  createError.value = ''
  creating.value = true
  try {
    const res = await createChannel(props.projectId)
    channels.value.unshift(res.channel)
    onSelect(res.channel.id)
  } catch (err) {
    createError.value = (err as Error).message || '创建失败'
  } finally {
    creating.value = false
  }
}

const deletingId = ref<string>('')
const deleteError = ref<string>('')

function confirmDelete(channel: ChatChannel): void {
  const ts = formatTime(channel.created_at)
  const ok = window.confirm(
    `删除频道（${channel.title || ts || channel.id.slice(0, 8)}）？\n\n该频道下的所有消息会一并删除，已生成的 app 版本不会被影响。`,
  )
  if (!ok) return
  void doDelete(channel.id)
}

async function doDelete(channelId: string): Promise<void> {
  if (deletingId.value) return
  deleteError.value = ''
  deletingId.value = channelId
  try {
    await deleteChannel(props.projectId, channelId)
    channels.value = channels.value.filter((c) => c.id !== channelId)
    if (activeChannelId.value === channelId) {
      activeChannelId.value = null
      emit('delete', channelId)
    }
  } catch (err) {
    deleteError.value = (err as Error).message || '删除失败'
  } finally {
    deletingId.value = ''
  }
}

onMounted(() => {
  void refreshChannels()
})

watch(
  () => props.projectId,
  (id) => {
    if (id) void refreshChannels()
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
      <span v-if="!collapsed" class="title">AI 协作频道</span>
      <button
        v-if="!collapsed"
        type="button"
        class="new-btn"
        :disabled="creating"
        :title="creating ? '创建中…' : '新建频道'"
        @click="onCreate"
      >
        {{ creating ? '…' : '+ 新频道' }}
      </button>
      <button
        v-if="collapsed"
        type="button"
        class="new-btn-icon"
        :disabled="creating"
        :title="creating ? '创建中…' : '新建频道'"
        @click="onCreate"
      >
        ＋
      </button>
    </div>

    <div v-if="!collapsed" class="body">
      <div v-if="loading" class="state">加载中…</div>
      <div v-else-if="channels.length === 0" class="state empty">
        <p>暂无频道</p>
        <p class="sub">点击"+ 新频道"开始第一次 AI 协作</p>
      </div>
      <ul v-else class="channel-list">
        <li
          v-for="ch in channels"
          :key="ch.id"
          :class="['channel-item', { active: ch.id === activeChannelId }]"
          tabindex="0"
          @click="onSelect(ch.id)"
          @keyup.enter="onSelect(ch.id)"
        >
          <div class="row1">
            <ChannelStatusDot :status="ch.status" />
            <span class="title">{{ ch.title || ch.id.slice(0, 8) }}</span>
          </div>
          <div class="row2">
            <span class="time">{{ formatTime(ch.created_at) }}</span>
            <button
              type="button"
              class="del-btn"
              :disabled="deletingId === ch.id"
              :title="deletingId === ch.id ? '删除中…' : '删除该频道'"
              @click.stop="confirmDelete(ch)"
            >
              {{ deletingId === ch.id ? '…' : '✕' }}
            </button>
          </div>
        </li>
      </ul>
    </div>

    <button
      type="button"
      class="collapse-fab"
      :title="collapsed ? '展开频道列表' : '折叠频道列表'"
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
.channel-list {
  list-style: none;
  margin: 0;
  padding: 0.25rem 0.25rem 2.6rem;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}
.channel-item {
  padding: 0.55rem 0.6rem;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  margin-bottom: 0.25rem;
  transition: background 0.12s, border-color 0.12s;
}
.channel-item:hover {
  background: #f1f5f9;
}
.channel-item.active {
  background: #eff6ff;
  border-color: #93c5fd;
}
.row1 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.row1 .title {
  font-size: 0.85rem;
  font-weight: 500;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  margin-top: 0.25rem;
}
.time {
  font-size: 0.75rem;
  color: #94a3b8;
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
