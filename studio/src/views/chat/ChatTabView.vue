<script setup lang="ts">
/**
 * ChatTabView —— "AI 协作" tab 容器（v0.3.4+ Channel 架构）
 *
 * 布局：左侧 channel 列表（ChannelList，可折叠）+ 中间消息流（MessageStream）+ 右侧 preview / code 双面板
 */

import { computed, ref, reactive } from 'vue'
import { useRoute } from 'vue-router'

import ChannelList from '@/components/chat/ChannelList.vue'
import ProgramCodePanel from '@/views/chat/ProgramCodePanel.vue'
import ProgramPreview from '@/views/chat/ProgramPreview.vue'
import { listMessages, sendStreamMessage } from '@/api/chat'
import type { ChatMessage } from '@/api/chat'

const route = useRoute()

const projectId = computed<string>(() => String(route.params.id ?? ''))

const activeChannelId = ref<string | null>(null)
const messages = ref<ChatMessage[]>([])

/** sidebar 折叠态 */
const sidebarCollapsed = ref<boolean>(false)
function onSidebarCollapsedChange(v: boolean): void {
  sidebarCollapsed.value = v
}

/** 当前 channel 的最新消息（用于右侧 preview） */
const latestMessage = ref<ChatMessage | null>(null)

/** 输入框状态 */
const inputText = ref<string>('')
const sending = ref<boolean>(false)
const sendError = ref<string>('')

const CONTENT_MAX = 16_000
const canSend = computed<boolean>(
  () => !sending.value && inputText.value.trim().length > 0 && inputText.value.length <= CONTENT_MAX,
)

// 工具折叠状态
const toolCollapseState = reactive<Record<string, boolean>>({})

function isToolCollapsed(key: string): boolean {
  return toolCollapseState[key] ?? true  // 默认折叠
}

function toggleToolCollapse(key: string): void {
  toolCollapseState[key] = !toolCollapseState[key]
}

// 解析消息内容，分离文本和工具调用
interface MessagePart {
  type: 'text' | 'tool'
  content: string
  label?: string
}

function parseMessageContent(content: string): MessagePart[] {
  if (!content) return [{ type: 'text', content: '' }]
  
  const parts: MessagePart[] = []
  // 匹配代码块
  const codeBlockRegex = /```[\s\S]*?```/g
  
  let lastIndex = 0
  let match
  
  // 处理代码块
  while ((match = codeBlockRegex.exec(content)) !== null) {
    // 添加代码块前的文本
    if (match.index > lastIndex) {
      parts.push({ type: 'text', content: content.slice(lastIndex, match.index) })
    }
    
    const codeBlock = match[0]
    // 检测代码块类型
    let label = '代码'
    if (codeBlock.includes('```bash') || codeBlock.includes('```sh')) {
      label = 'Shell 命令'
    } else if (codeBlock.includes('```python')) {
      label = 'Python 代码'
    } else if (codeBlock.includes('```javascript') || codeBlock.includes('```js')) {
      label = 'JavaScript 代码'
    } else if (codeBlock.includes('```html')) {
      label = 'HTML 代码'
    } else if (codeBlock.includes('```json')) {
      label = 'JSON 数据'
    }
    
    parts.push({ type: 'tool', content: codeBlock, label })
    lastIndex = match.index + codeBlock.length
  }
  
  // 添加剩余文本
  if (lastIndex < content.length) {
    parts.push({ type: 'text', content: content.slice(lastIndex) })
  }
  
  return parts.length > 0 ? parts : [{ type: 'text', content }]
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter') return
  if (e.metaKey || e.ctrlKey) return
  if (e.shiftKey) return
  e.preventDefault()
  if (canSend.value) {
    void onSend()
  }
}

async function loadMessages(): Promise<void> {
  if (!activeChannelId.value) {
    messages.value = []
    return
  }
  try {
    const res = await listMessages(projectId.value, activeChannelId.value)
    messages.value = res.messages
    
    // 自动设置最新包含 HTML 的消息用于渲染
    for (let i = res.messages.length - 1; i >= 0; i--) {
      const msg = res.messages[i]
      if (msg.attachments && (msg.attachments as any).program_js) {
        latestMessage.value = msg
        return
      }
    }
    // 如果没有找到包含 HTML 的消息，清空预览
    latestMessage.value = null
  } catch (err) {
    console.error('[ChatTabView] load messages failed:', err)
  }
}

async function onSend(): Promise<void> {
  const content = inputText.value.trim()
  if (!content || !activeChannelId.value) return
  sending.value = true
  sendError.value = ''
  
  // 创建临时 assistant 消息用于流式更新
  const tempAssistantMsg: ChatMessage = {
    id: `temp-${Date.now()}`,
    channel_id: activeChannelId.value,
    role: 'assistant',
    content: '',
    attachments: {},
    status: 'pending',
    created_at: new Date().toISOString(),
  }
  
  // 添加 user 消息和临时 assistant 消息
  const userMsg: ChatMessage = {
    id: `user-${Date.now()}`,
    channel_id: activeChannelId.value,
    role: 'user',
    content,
    attachments: [],
    status: 'ready',
    created_at: new Date().toISOString(),
  }
  messages.value = [...messages.value, userMsg, tempAssistantMsg]
  inputText.value = ''
  
  // 使用流式发送
  const { eventSource, close } = sendStreamMessage(projectId.value, activeChannelId.value, content)
  
  let fullContent = ''
  let streamDone = false
  
  eventSource.addEventListener('message', (e) => {
    try {
      const data = JSON.parse(e.data)
      
      switch (data.type) {
        case 'user_message':
          // 更新 user 消息 ID
          const userIdx = messages.value.findIndex(m => m.id === userMsg.id)
          if (userIdx >= 0) {
            messages.value[userIdx] = data.message
          }
          break
          
        case 'content':
          // 流式内容 - 更新临时 assistant 消息
          fullContent += data.content
          const assistantIdx = messages.value.findIndex(m => m.id === tempAssistantMsg.id)
          if (assistantIdx >= 0) {
            messages.value[assistantIdx] = {
              ...tempAssistantMsg,
              content: fullContent,
              status: 'pending',
            }
          }
          break
          
        case 'done':
          // 完成 - 用最终消息替换临时消息
          streamDone = true
          const doneIdx = messages.value.findIndex(m => m.id === tempAssistantMsg.id)
          if (doneIdx >= 0) {
            messages.value[doneIdx] = data.message
            latestMessage.value = data.message
          }
          sending.value = false
          close()
          break
          
        case 'error':
          sendError.value = data.message
          // 移除临时消息
          messages.value = messages.value.filter(m => m.id !== tempAssistantMsg.id)
          sending.value = false
          close()
          break
      }
    } catch (err) {
      console.error('[SSE] Parse error:', err)
    }
  })
  
  eventSource.addEventListener('error', (err) => {
    // 服务端关闭 SSE 连接后 EventSource 会触发 error，但实际已成功
    if (streamDone) return
    console.error('[SSE] Connection error:', err)
    sendError.value = '连接失败'
    // 移除临时消息
    messages.value = messages.value.filter(m => m.id !== tempAssistantMsg.id)
    sending.value = false
    close()
  })
}

async function onChannelSelect(channelId: string): Promise<void> {
  activeChannelId.value = channelId
  latestMessage.value = null
  await loadMessages()
}

function onChannelDelete(_channelId: string): void {
  activeChannelId.value = null
  latestMessage.value = null
  messages.value = []
}
</script>

<template>
  <div :class="['chat-tab', { 'sidebar-collapsed': sidebarCollapsed }]">
    <ChannelList
      :project-id="projectId"
      class="chat-sidebar"
      :collapsed="sidebarCollapsed"
      @update:collapsed="onSidebarCollapsedChange"
      @select="onChannelSelect"
      @delete="onChannelDelete"
    />

    <section class="chat-main">
      <template v-if="activeChannelId">
        <div class="messages-wrap">
          <div v-if="messages.length === 0" class="messages-empty">
            <p>暂无消息</p>
            <p class="sub">在下方输入消息开始与 AI 协作</p>
          </div>
          <div v-else class="messages-list">
            <div
              v-for="msg in messages"
              :key="msg.id"
              :class="['message-item', msg.role]"
            >
              <div class="message-role">{{ msg.role === 'user' ? '你' : 'Hermes' }}</div>
              <div class="message-content">
                <!-- 工具折叠：检测代码块和命令 -->
                <template v-for="(part, idx) in parseMessageContent(msg.content)" :key="idx">
                  <div v-if="part.type === 'tool'" class="tool-block">
                    <button 
                      type="button" 
                      class="tool-toggle"
                      @click="toggleToolCollapse(msg.id + '-' + idx)"
                    >
                      <span class="tool-icon">🔧</span>
                      <span class="tool-label">{{ part.label }}</span>
                      <span class="tool-arrow">{{ isToolCollapsed(msg.id + '-' + idx) ? '▶' : '▼' }}</span>
                    </button>
                    <pre v-if="!isToolCollapsed(msg.id + '-' + idx)" class="tool-content"><code>{{ part.content }}</code></pre>
                  </div>
                  <div v-else class="text-content">{{ part.content }}</div>
                </template>
              </div>
            </div>
          </div>
        </div>
        <div class="composer-wrap">
          <div class="composer">
            <textarea
              v-model="inputText"
              rows="2"
              placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"
              :disabled="sending"
              @keydown="onKeydown"
            />
            <div class="composer-row">
              <span class="char-count">{{ inputText.length }} / {{ CONTENT_MAX }}</span>
              <button
                type="button"
                class="send-btn"
                :disabled="!canSend"
                @click="onSend"
              >
                {{ sending ? '发送中…' : '发送' }}
              </button>
            </div>
            <div v-if="sendError" class="send-error">{{ sendError }}</div>
          </div>
        </div>
      </template>
      <div v-else class="empty">
        <p>还没有 AI 协作频道</p>
        <p class="empty-sub">在左侧点击"新频道"，让 Hermes 帮你生成 program.js</p>
      </div>
    </section>

    <aside class="chat-aside">
      <div class="preview-pane">
        <ProgramPreview :message="latestMessage" />
      </div>
      <div class="code-pane">
        <ProgramCodePanel :message="latestMessage" />
      </div>
    </aside>
  </div>
</template>

<style scoped>
.chat-tab {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) minmax(360px, 40%);
  gap: 0.75rem;
  min-height: 0;
  height: calc(100vh - 200px);
  transition: grid-template-columns var(--duration-base) var(--ease-out);
}
.chat-tab.sidebar-collapsed {
  grid-template-columns: 48px minmax(0, 1fr) minmax(360px, 40%);
}
.chat-sidebar {
  min-height: 0;
}
.chat-main {
  display: flex;
  flex-direction: column;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  min-height: 0;
  overflow: hidden;
}
.messages-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.messages-empty {
  margin: auto;
  text-align: center;
  color: #94a3b8;
  font-size: 0.9rem;
}
.messages-empty .sub {
  font-size: 0.8rem;
  color: #cbd5e1;
  margin-top: 0.25rem;
}
.messages-list {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.message-item {
  padding: 0.6rem 0.8rem;
  border-radius: 8px;
  max-width: 85%;
}
.message-item.user {
  align-self: flex-end;
  background: #2563eb;
  color: #fff;
}
.message-item.assistant {
  align-self: flex-start;
  background: #f1f5f9;
  color: #1e293b;
}
.message-role {
  font-size: 0.75rem;
  font-weight: 600;
  margin-bottom: 0.25rem;
  opacity: 0.8;
}
.message-content {
  font-size: 0.9rem;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.message-preview {
  margin-top: 0.75rem;
  width: 100%;
}

/* 工具折叠样式 */
.tool-block {
  margin: 0.5rem 0;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}

.tool-toggle {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  background: #f8fafc;
  border: none;
  cursor: pointer;
  font-size: 0.85rem;
  color: #475569;
  transition: background 0.12s;
}

.tool-toggle:hover {
  background: #f1f5f9;
}

.tool-icon {
  font-size: 1rem;
}

.tool-label {
  flex: 1;
  text-align: left;
  font-weight: 500;
}

.tool-arrow {
  font-size: 0.75rem;
  color: #94a3b8;
}

.tool-content {
  margin: 0;
  padding: 0.75rem;
  background: #1e293b;
  color: #e2e8f0;
  font-family: 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Mono', monospace;
  font-size: 0.8rem;
  line-height: 1.5;
  overflow-x: auto;
  border-top: 1px solid #e2e8f0;
}

.tool-content code {
  white-space: pre;
}

.text-content {
  white-space: pre-wrap;
  word-break: break-word;
}

.composer-wrap {
  border-top: 1px solid #e5e7eb;
  background: #fafafa;
  flex-shrink: 0;
}
.composer {
  padding: 0.65rem 0.85rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.composer textarea {
  width: 100%;
  resize: none;
  min-height: 50px;
  max-height: 150px;
  padding: 0.5rem 0.7rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-family: inherit;
  font-size: 0.9rem;
  background: #fff;
  color: #000;
  box-sizing: border-box;
}
.composer textarea:focus {
  outline: none;
  border-color: #2563eb;
}
.composer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.char-count {
  font-size: 0.75rem;
  color: #94a3b8;
}
.send-btn {
  background: #2563eb;
  color: #fff;
  border: none;
  padding: 0.4rem 0.85rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.9rem;
}
.send-btn:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.send-error {
  font-size: 0.85rem;
  color: #dc2626;
}
.empty {
  margin: auto;
  text-align: center;
  color: #64748b;
}
.empty-sub {
  color: #94a3b8;
  font-size: 0.9rem;
  margin-top: 0.5rem;
}
.chat-aside {
  background: transparent;
  border: none;
  border-radius: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.preview-pane {
  flex: 1 1 0;
  min-height: 0;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.code-pane {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

@media (max-width: 1100px) {
  .chat-tab {
    grid-template-columns: 200px minmax(0, 1fr);
    height: auto;
  }
  .chat-aside {
    grid-column: 1 / -1;
    min-height: 320px;
  }
}
</style>
