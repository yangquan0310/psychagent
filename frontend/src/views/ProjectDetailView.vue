<script setup lang="ts">
/**
 * 项目详情页 —— 顶部项目元信息 + 下方 tab
 * Tabs: 概览 / AI 协作（其他 tab 后续添加）
 *
 * 关键：进入页面时把 activeProjectId 写到 chat store；
 * 离开时清空（防止跨项目数据污染）
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { getProject, type Project } from '@/api/projects'
import { useChatStore } from '@/stores/chat'

const route = useRoute()
const router = useRouter()
const chatStore = useChatStore()

const projectId = computed<string>(() => String(route.params.id ?? ''))
const project = ref<Project | null>(null)
const loading = ref<boolean>(false)
const errorMessage = ref<string>('')

const tabs = [
  { key: 'overview', label: '概览', to: '' },
  { key: 'chat', label: 'AI 协作', to: 'chat' },
] as const

async function load(): Promise<void> {
  if (!projectId.value) return
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await getProject(projectId.value)
    project.value = res.project
    chatStore.setActiveProject(res.project.id)
  } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value =
        (err.body as { message?: string } | null)?.message ?? err.message
    } else {
      errorMessage.value = (err as Error).message
    }
  } finally {
    loading.value = false
  }
}

function tabHref(tab: (typeof tabs)[number]): string {
  return tab.to
    ? `/projects/${projectId.value}/${tab.to}`
    : `/projects/${projectId.value}`
}

watch(
  () => projectId.value,
  (id, prev) => {
    if (id && id !== prev) {
      void load()
    }
  },
)

onMounted(load)
onBeforeUnmount(() => {
  chatStore.setActiveProject(null)
})

function goBack(): void {
  void router.push('/projects')
}
</script>

<template>
  <section class="project-detail">
    <div v-if="loading && !project" class="state">加载项目…</div>
    <div v-else-if="errorMessage" class="state">
      <p class="banner banner-error">{{ errorMessage }}</p>
      <button type="button" class="btn-link" @click="goBack">返回项目列表</button>
    </div>
    <template v-else-if="project">
      <header class="detail-head">
        <div class="head-left">
          <button type="button" class="back-btn" @click="goBack">← 项目列表</button>
          <h1>{{ project.name }}</h1>
          <span :class="['status-tag', `status-${project.status}`]">{{ project.status }}</span>
        </div>
        <p v-if="project.description" class="desc">{{ project.description }}</p>
      </header>

      <nav class="tabs" role="tablist">
        <RouterLink
          v-for="t in tabs"
          :key="t.key"
          :to="tabHref(t)"
          class="tab"
          active-class="tab-active"
          :exact-active-class="t.to === '' ? 'tab-active' : ''"
          role="tab"
        >
          {{ t.label }}
        </RouterLink>
      </nav>

      <div class="tab-content">
        <RouterView />
      </div>
    </template>
  </section>
</template>

<style scoped>
.project-detail {
  max-width: 1200px;
  margin: 0 auto;
  padding: 1.25rem 1.5rem 2rem;
  display: flex;
  flex-direction: column;
  min-height: 100%;
}
.state {
  padding: 3rem 1rem;
  text-align: center;
  color: #64748b;
}
.detail-head {
  border-bottom: 1px solid #e5e7eb;
  padding-bottom: 0.75rem;
  margin-bottom: 0.5rem;
}
.head-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.back-btn {
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #475569;
  padding: 0.3rem 0.6rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.back-btn:hover {
  background: #f1f5f9;
}
h1 {
  font-size: 1.4rem;
  margin: 0;
}
.status-tag {
  font-size: 0.75rem;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.status-draft {
  background: #f1f5f9;
  color: #475569;
}
.status-published {
  background: #dcfce7;
  color: #166534;
}
.status-archived {
  background: #fef3c7;
  color: #92400e;
}
.desc {
  color: #475569;
  margin: 0.35rem 0 0;
  font-size: 0.95rem;
}
.tabs {
  display: flex;
  gap: 0.25rem;
  border-bottom: 1px solid #e5e7eb;
  margin-bottom: 1rem;
}
.tab {
  text-decoration: none;
  color: #475569;
  padding: 0.6rem 0.9rem;
  font-size: 0.95rem;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color 0.15s, border-color 0.15s;
}
.tab:hover {
  color: #1e293b;
}
.tab-active {
  color: #2563eb;
  border-bottom-color: #2563eb;
  font-weight: 500;
}
.tab-content {
  flex: 1;
  min-height: 0;
}
.btn-link {
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #334155;
  padding: 0.3rem 0.7rem;
  border-radius: 6px;
  cursor: pointer;
  margin-top: 0.75rem;
}
.banner {
  margin-top: 0.75rem;
  padding: 0.6rem 0.8rem;
  border-radius: 6px;
  display: inline-block;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>
