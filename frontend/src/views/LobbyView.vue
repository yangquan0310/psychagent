<script setup lang="ts">
/**
 * 实验大厅（Lobby）—— 跨用户列已发布项目
 *  - 拉取 GET /api/lobby/projects
 *  - 卡片按页面宽度自动调整列数（与 ProjectsListView 共享 ProjectCard）
 *  - 点卡片主操作 = "进入实验"，跳 /runs/new?project=<id>&app_version=<aid>
 *  - 缺 published app 的项目 = 灰态，显示"暂未就绪"
 */

import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { listLobbyProjects, type LobbyProject } from '@/api/lobby'
import ProjectCard from '@/components/ProjectCard.vue'
import EmptyState from '@/components/EmptyState.vue'

const router = useRouter()

const projects = ref<LobbyProject[]>([])
const loading = ref<boolean>(false)
const errorMessage = ref<string>('')

async function refresh(): Promise<void> {
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await listLobbyProjects()
    projects.value = res.projects
  } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value =
        (err.body as { message?: string } | null)?.message ?? err.message
    } else {
      errorMessage.value = `加载实验大厅失败：${(err as Error).message}`
    }
  } finally {
    loading.value = false
  }
}

function enterExperiment(p: LobbyProject): void {
  if (!p.current_app_version_id) {
    // 缺 published app，不让进
    return
  }
  void router.push({
    name: 'run-new',
    query: {
      project: p.id,
      app_version: p.current_app_version_id,
    },
  })
}

const hasProjects = computed<boolean>(() => !loading.value && projects.value.length > 0)

onMounted(refresh)
</script>

<template>
  <section class="lobby">
    <div class="head">
      <h1>实验大厅</h1>
      <p class="sub">所有研究者发布的实验都在这里。点卡片进入实验。</p>
    </div>

    <div v-if="errorMessage" class="banner banner-error">{{ errorMessage }}</div>

    <div v-if="loading" class="loading">加载中…</div>
    <EmptyState
      v-else-if="!hasProjects"
      icon="◇"
      title="还没有发布的实验"
      description="当研究者把项目状态改为「已发布」时，会出现在这里。"
    />
    <div v-else class="card-grid">
      <ProjectCard
        v-for="p in projects"
        :key="p.id"
        :project="p"
        :show-owner="true"
        :disabled="!p.current_app_version_id"
        :primary-action="{
          label: '进入实验',
          to: `/runs/new?project=${p.id}&app_version=${p.current_app_version_id ?? ''}`,
        }"
        @click="enterExperiment(p)"
      />
    </div>
  </section>
</template>

<style scoped>
.lobby {
  width: 100%;
}

.head {
  margin-bottom: var(--space-5);
}
.head h1 {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  margin: 0 0 var(--space-2);
  letter-spacing: 0.01em;
}
.sub {
  color: var(--text-2);
  font-size: var(--fs-md);
  margin: 0;
}

.banner {
  margin-top: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
}
.banner-error {
  background: rgba(239, 68, 68, 0.10);
  border: 1px solid rgba(239, 68, 68, 0.30);
  color: #fca5a5;
}

.loading {
  padding: var(--space-12) var(--space-6);
  text-align: center;
  color: var(--text-2);
  background: var(--bg-glass);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-lg);
  font-size: var(--fs-md);
}

/* ============ 卡片网格（与 ProjectsListView 一致：280px min + auto-fill）============ */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-5);
  justify-items: start;
  align-items: start;
}
</style>
