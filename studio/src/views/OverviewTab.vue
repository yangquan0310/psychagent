<script setup lang="ts">
/**
 * 项目概览 tab —— 显示项目元信息 + 跳转 AI 协作的入口
 */

import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useChatStore } from '@/stores/chat'

const route = useRoute()
const router = useRouter()
const chatStore = useChatStore()

const projectId = computed<string>(() => String(route.params.id ?? ''))
const sessionCount = computed<number>(() => chatStore.activeSessions.length)

async function startChat(): Promise<void> {
  if (chatStore.activeSessions.length === 0) {
    await chatStore.createSession(projectId.value)
  }
  void router.push(`/projects/${projectId.value}/chat`)
}
</script>

<template>
  <div class="overview">
    <h2>概览</h2>
    <p class="lead">
      在这个项目里管理和实验相关的素材、版本、运行数据，并通过 AI 协作 tab 跟 Hermes 协同生成 program.js。
    </p>

    <div class="card-grid">
      <button class="card" type="button" @click="startChat">
        <div class="card-title">AI 协作</div>
        <div class="card-sub">
          {{ sessionCount > 0 ? `已开启 ${sessionCount} 个会话` : '开始一次 AI 协作' }}
        </div>
      </button>
      <div class="card card-muted" aria-disabled="true">
        <div class="card-title">素材库（规划中）</div>
        <div class="card-sub">v0.4.0 接入</div>
      </div>
      <div class="card card-muted" aria-disabled="true">
        <div class="card-title">运行记录（规划中）</div>
        <div class="card-sub">v0.4.0 接入</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overview {
  padding: 0.5rem 0;
}
h2 {
  font-size: 1.1rem;
  margin: 0 0 0.5rem;
}
.lead {
  color: #475569;
  margin: 0 0 1.25rem;
  max-width: 640px;
  line-height: 1.5;
}
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 0.75rem;
}
.card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 1rem;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
  font-family: inherit;
}
.card:hover {
  border-color: #2563eb;
  box-shadow: 0 1px 4px rgba(37, 99, 235, 0.1);
}
.card-muted {
  cursor: not-allowed;
  opacity: 0.6;
}
.card-muted:hover {
  border-color: #e5e7eb;
  box-shadow: none;
}
.card-title {
  font-weight: 600;
  margin-bottom: 0.25rem;
}
.card-sub {
  color: #64748b;
  font-size: 0.85rem;
}
</style>
