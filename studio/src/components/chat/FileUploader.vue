<script setup lang="ts">
/**
 * FileUploader —— 📎 选文件 + 上传
 *
 * 功能：
 * - 点击按钮选择文件
 * - 支持多文件选择
 * - 显示已选文件列表
 * - 支持移除已选文件
 *
 * v0.3.4+：multipart message 附件上传
 */

import { ref } from 'vue'

const emit = defineEmits<{
  (e: 'select', files: File[]): void
}>()

const files = ref<File[]>([])
const fileInput = ref<HTMLInputElement | null>(null)

function openFilePicker(): void {
  fileInput.value?.click()
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (input.files) {
    files.value = Array.from(input.files)
    emit('select', files.value)
  }
}

function removeFile(index: number): void {
  files.value.splice(index, 1)
  emit('select', files.value)
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getIcon(file: File): string {
  if (file.type.startsWith('image/')) return '🖼'
  if (file.type.startsWith('audio/')) return '🎵'
  if (file.type.startsWith('video/')) return '🎬'
  if (file.type === 'application/json') return '📄'
  if (file.type === 'application/pdf') return '📕'
  return '📎'
}

function clearFiles(): void {
  files.value = []
  emit('select', [])
  if (fileInput.value) {
    fileInput.value.value = ''
  }
}
</script>

<template>
  <div class="file-uploader">
    <input
      ref="fileInput"
      type="file"
      multiple
      class="hidden-input"
      @change="onFileChange"
    />

    <button
      type="button"
      class="upload-btn"
      title="添加附件"
      @click="openFilePicker"
    >
      📎
    </button>

    <div v-if="files.length > 0" class="file-list">
      <div
        v-for="(file, idx) in files"
        :key="idx"
        class="file-item"
      >
        <span class="icon">{{ getIcon(file) }}</span>
        <div class="info">
          <span class="name">{{ file.name }}</span>
          <span class="size">{{ formatSize(file.size) }}</span>
        </div>
        <button
          type="button"
          class="remove-btn"
          title="移除"
          @click="removeFile(idx)"
        >
          ✕
        </button>
      </div>
      <button
        type="button"
        class="clear-btn"
        @click="clearFiles"
      >
        清空
      </button>
    </div>
  </div>
</template>

<style scoped>
.file-uploader {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.hidden-input {
  display: none;
}

.upload-btn {
  background: transparent;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  padding: 0.4rem 0.6rem;
  cursor: pointer;
  font-size: 1rem;
  transition: all 0.12s;
}

.upload-btn:hover {
  background: #f1f5f9;
  border-color: #cbd5e1;
}

.file-list {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.file-item {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.5rem;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  font-size: 0.8rem;
}

.icon {
  font-size: 0.9rem;
}

.info {
  display: flex;
  flex-direction: column;
}

.name {
  color: #334155;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.size {
  color: #94a3b8;
  font-size: 0.7rem;
}

.remove-btn {
  background: transparent;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  font-size: 0.8rem;
  padding: 0.1rem;
}

.remove-btn:hover {
  color: #dc2626;
}

.clear-btn {
  background: transparent;
  border: 1px solid #e5e7eb;
  border-radius: 4px;
  padding: 0.2rem 0.4rem;
  cursor: pointer;
  font-size: 0.75rem;
  color: #64748b;
}

.clear-btn:hover {
  background: #f1f5f9;
}
</style>
