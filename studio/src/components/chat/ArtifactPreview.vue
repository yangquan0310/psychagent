<script setup lang="ts">
/**
 * ArtifactPreview —— "查看程序"按钮 + iframe sandbox
 *
 * 功能：
 * - 显示"查看程序"按钮（当 message 有 artifact_id 时）
 * - 点击按钮打开 iframe sandbox 渲染 program_html
 * - 支持关闭预览
 *
 * v0.3.4+：artifact_id 引用 app_versions.program_html
 */

import { computed, ref } from 'vue'

import type { ChatMessage } from '@/api/chat'

const props = defineProps<{
  message: ChatMessage | null
}>()

const showPreview = ref<boolean>(false)

const artifactId = computed<string | null>(() => {
  if (!props.message?.attachments) return null
  const att = props.message.attachments as Record<string, unknown>
  return (att.artifact_id as string) || null
})

const hasArtifact = computed(() => !!artifactId.value)

function togglePreview(): void {
  showPreview.value = !showPreview.value
}

function closePreview(): void {
  showPreview.value = false
}
</script>

<template>
  <div class="artifact-preview">
    <button
      v-if="hasArtifact"
      type="button"
      class="preview-btn"
      @click="togglePreview"
    >
      {{ showPreview ? '关闭预览' : '查看程序' }}
    </button>

    <div v-if="showPreview && artifactId" class="preview-modal">
      <div class="modal-header">
        <span>程序预览</span>
        <button type="button" class="close-btn" @click="closePreview">✕</button>
      </div>
      <div class="modal-body">
        <iframe
          :src="`/api/app-versions/${artifactId}/program`"
          sandbox="allow-scripts allow-same-origin"
          class="preview-iframe"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.artifact-preview {
  margin-top: 0.5rem;
}

.preview-btn {
  background: #3b82f6;
  color: #fff;
  border: none;
  padding: 0.4rem 0.8rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  transition: background 0.12s;
}

.preview-btn:hover {
  background: #2563eb;
}

.preview-modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  z-index: 1000;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
}

.modal-header span {
  font-weight: 600;
  color: #1e293b;
}

.close-btn {
  background: transparent;
  border: none;
  font-size: 1.2rem;
  cursor: pointer;
  color: #64748b;
  padding: 0.25rem;
}

.close-btn:hover {
  color: #1e293b;
}

.modal-body {
  flex: 1;
  background: #fff;
  overflow: hidden;
}

.preview-iframe {
  width: 100%;
  height: 100%;
  border: none;
}
</style>
