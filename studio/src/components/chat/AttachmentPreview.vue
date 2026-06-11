<script setup lang="ts">
/**
 * AttachmentPreview —— 附件缩略图
 *
 * 功能：
 * - 图片预览（缩略图 + 点击放大）
 * - 文件名显示
 * - 文件大小格式化
 *
 * v0.3.4+：message.attachments 中的 artifact_id 引用
 */

import { computed } from 'vue'

const props = defineProps<{
  attachments: unknown
}>()

interface AttachmentItem {
  material_id?: string
  name: string
  kind: string
  content_type?: string
  size_bytes?: number
  artifact_id?: string
}

const parsedAttachments = computed<AttachmentItem[]>(() => {
  if (!props.attachments) return []
  if (Array.isArray(props.attachments)) {
    return props.attachments as AttachmentItem[]
  }
  if (typeof props.attachments === 'object' && props.attachments !== null) {
    const obj = props.attachments as Record<string, unknown>
    if (obj.artifact_id) {
      return [{
        name: '程序',
        kind: 'html',
        artifact_id: obj.artifact_id as string,
      }]
    }
  }
  return []
})

function formatSize(bytes?: number): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getIcon(kind: string): string {
  switch (kind) {
    case 'image': return '🖼'
    case 'audio': return '🎵'
    case 'video': return '🎬'
    case 'json': return '📄'
    case 'html': return '🌐'
    case 'pdf': return '📕'
    case 'text': return '📝'
    default: return '📎'
  }
}
</script>

<template>
  <div v-if="parsedAttachments.length > 0" class="attachments">
    <div
      v-for="(att, idx) in parsedAttachments"
      :key="idx"
      class="attachment-item"
    >
      <span class="icon">{{ getIcon(att.kind) }}</span>
      <div class="info">
        <span class="name">{{ att.name }}</span>
        <span v-if="att.size_bytes" class="size">{{ formatSize(att.size_bytes) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.attachment-item {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.6rem;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  font-size: 0.8rem;
}

.icon {
  font-size: 1rem;
}

.info {
  display: flex;
  flex-direction: column;
}

.name {
  color: #334155;
  font-weight: 500;
}

.size {
  color: #94a3b8;
  font-size: 0.7rem;
}
</style>
