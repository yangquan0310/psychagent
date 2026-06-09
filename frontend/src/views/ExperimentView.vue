<script setup lang="ts">
/**
 * ExperimentView —— 实验着陆页（统一被试 / 研究者入口）
 *
 * 路由：/experiments/:id（受 auth 守卫，登录用户可访问）
 *
 * 流程：
 *   1) 拉项目 GET /api/projects/:id
 *   2) 展示项目名 + description（项目介绍）
 *   3) 展示 consent_text（知情同意书）
 *      - 空 → 红色警告："研究者尚未填写知情同意书，本实验暂不可参与"
 *   4) 勾选"我已阅读并同意"（必勾）
 *   5) "开始实验"按钮（disabled 直到勾选）
 *      - 跳到 /runs/new?project=:id&app_version=:avid
 *        （avid 从当前项目的最新 published app 取；v0.3.1 阶段先
 *         复用实验大厅接口拉到的 current_app_version_id）
 *
 * 关键设计：
 *   - 不区分"主试"和"被试"：所有登录用户从这进；
 *     研究者从这里"先看一遍"自己的项目，被试从大厅进来。
 *   - 不存勾选状态到 DB（前端 session 状态，刷新即重置）
 *   - 项目 archived / draft 状态 → 提示"实验未发布"且不展示同意书
 */

import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { getProject, type Project } from '@/api/projects'
import { listLobbyProjects } from '@/api/lobby'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Spinner from '@/components/ui/Spinner.vue'
import Alert from '@/components/ui/Alert.vue'
import EmptyState from '@/components/EmptyState.vue'

const route = useRoute()
const router = useRouter()

const projectId = computed<string>(() => {
  const v = route.params['id']
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
})

const project = ref<Project | null>(null)
const loading = ref<boolean>(true)
const errorMessage = ref<string>('')

const appVersionId = ref<string | null>(null)
const appVersionLoading = ref<boolean>(false)
const appVersionError = ref<string>('')

const consentChecked = ref<boolean>(false)

const hasConsent = computed<boolean>(
  () => !!project.value?.consent_text && project.value.consent_text.trim().length > 0,
)
const isPublished = computed<boolean>(() => project.value?.status === 'published')
const canStart = computed<boolean>(
  () => consentChecked.value && hasConsent.value && isPublished.value && !!appVersionId.value,
)

async function loadProject(): Promise<void> {
  loading.value = true
  errorMessage.value = ''
  project.value = null
  appVersionId.value = null
  consentChecked.value = false
  try {
    const r = await getProject(projectId.value)
    project.value = r.project
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 404) errorMessage.value = '项目不存在或您不是所有者'
      else if (e.status === 401) errorMessage.value = '请先登录'
      else errorMessage.value = e.message
    } else {
      errorMessage.value = (e as Error).message
    }
  } finally {
    loading.value = false
  }
}

async function loadAppVersion(): Promise<void> {
  if (!isPublished.value) return
  appVersionLoading.value = true
  appVersionError.value = ''
  appVersionId.value = null
  try {
    // v0.3.1 阶段复用实验大厅接口拿 current_app_version_id
    // （lobby 列表会过滤 published 项目；自己发布的项目也会出现在自己的列表里
    //   但 lobby 是全用户可见的；OK）
    const r = await listLobbyProjects()
    const match = r.projects.find((p) => p.id === projectId.value)
    if (match) {
      appVersionId.value = match.current_app_version_id
      if (!appVersionId.value) {
        appVersionError.value = '该项目尚未发布任何 app，无法开始实验'
      }
    } else {
      // 大厅没找到（项目可能不是 published）
      appVersionError.value = '该项目尚未在大厅发布，无法开始实验'
    }
  } catch (e) {
    if (e instanceof ApiError) {
      appVersionError.value = e.message
    } else {
      appVersionError.value = (e as Error).message
    }
  } finally {
    appVersionLoading.value = false
  }
}

function onStart(): void {
  if (!canStart.value) return
  if (!project.value || !appVersionId.value) return
  void router.push({
    name: 'run-new',
    query: {
      project: project.value.id,
      app_version: appVersionId.value,
    },
  })
}

onMounted(async () => {
  await loadProject()
  if (project.value && isPublished.value) {
    await loadAppVersion()
  }
})

watch(
  () => projectId.value,
  async () => {
    await loadProject()
    if (project.value && isPublished.value) {
      await loadAppVersion()
    }
  },
)

function formatDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { hour12: false })
}
</script>

<template>
  <div class="exp-page">
    <div v-if="loading" class="loading">
      <Spinner size="lg" label="加载实验..." />
    </div>

    <template v-else-if="project">
      <!-- 头部：项目名 + meta -->
      <header class="exp-head">
        <h1 class="exp-title">{{ project.name }}</h1>
        <p v-if="project.description" class="exp-desc">{{ project.description }}</p>
        <p v-else class="exp-desc muted">（项目暂无介绍）</p>
        <div class="exp-meta">
          <span>ID: <code class="text-mono">{{ project.id }}</code></span>
          <span>·</span>
          <span>发布于 {{ formatDate(project.updated_at) }}</span>
        </div>
      </header>

      <Alert v-if="!isPublished" variant="warning" title="实验未发布">
        本项目当前状态为「{{ project.status }}」，尚未在实验大厅公开。如需参与请联系研究者。
      </Alert>

      <Alert v-else-if="appVersionLoading" variant="info" title="加载中" />

      <Alert
        v-else-if="appVersionError"
        variant="danger"
        :title="appVersionError"
      />

      <!-- 知情同意书 -->
      <Card padding="lg" class="consent-card">
        <h2 class="section-title">知情同意书</h2>
        <div v-if="hasConsent" class="consent-text text-readable">
          <pre class="consent-body">{{ project.consent_text }}</pre>
        </div>
        <Alert
          v-else
          variant="danger"
          title="研究者尚未填写知情同意书"
        >
          <p>本实验暂不可参与。如您是项目所有者，请在工作台 → 项目详情 → Overview 中填写同意书。</p>
        </Alert>

        <label
          v-if="hasConsent"
          class="consent-checkbox"
          :class="{ 'is-disabled': !isPublished }"
        >
          <input
            v-model="consentChecked"
            type="checkbox"
            :disabled="!isPublished"
          />
          <span class="checkbox-label">
            我已阅读并理解上述知情同意书的内容，自愿同意参与本研究。
          </span>
        </label>
      </Card>

      <!-- 开始按钮 -->
      <div class="action-row">
        <Button
          variant="primary"
          size="lg"
          :disabled="!canStart"
          :loading="false"
          @click="onStart"
        >
          开始实验
        </Button>
        <p v-if="!canStart" class="action-hint">
          <template v-if="!isPublished">
            实验未发布，无法开始。
          </template>
          <template v-else-if="!hasConsent">
            研究者尚未填写知情同意书。
          </template>
          <template v-else-if="!consentChecked">
            请先勾选"我已阅读并同意"。
          </template>
          <template v-else>
            正在加载实验程序…
          </template>
        </p>
      </div>
    </template>

    <EmptyState
      v-else-if="errorMessage"
      icon="⚠"
      title="无法加载项目"
      :description="errorMessage"
    />
  </div>
</template>

<style scoped>
.exp-page {
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-6) 0;
}
.loading {
  padding: var(--space-12) 0;
  display: flex;
  justify-content: center;
}

/* head */
.exp-head {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.exp-title {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  margin: 0;
  letter-spacing: 0.01em;
}
.exp-desc {
  color: var(--text-2);
  margin: 0;
  line-height: var(--lh-snug);
  font-size: var(--fs-md);
}
.exp-desc.muted {
  color: var(--text-3);
  font-style: italic;
}
.exp-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: var(--space-2);
}
.exp-meta code {
  color: var(--text-2);
}

/* consent */
.consent-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.section-title {
  font-size: var(--fs-lg);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  margin: 0;
}
.consent-text {
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  background: var(--bg-0);
  max-height: 360px;
  overflow: auto;
  padding: var(--space-4);
}
.consent-body {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-sans);
  font-size: var(--fs-md);
  line-height: var(--lh-normal);
  color: var(--text-1);
}
.text-readable {
  /* 让长文本更易读 */
  letter-spacing: 0.01em;
}

.consent-checkbox {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  cursor: pointer;
  padding: var(--space-3) var(--space-4);
  background: var(--bg-2);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-md);
  user-select: none;
  transition: all var(--duration-fast) var(--ease-out);
}
.consent-checkbox:hover {
  background: var(--bg-3);
  border-color: var(--border-3);
}
.consent-checkbox.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.consent-checkbox input[type='checkbox'] {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  margin-top: 2px;
  accent-color: var(--accent-1);
  cursor: inherit;
}
.checkbox-label {
  font-size: var(--fs-md);
  color: var(--text-1);
  line-height: var(--lh-snug);
}

/* action */
.action-row {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
}
.action-hint {
  color: var(--text-3);
  font-size: var(--fs-sm);
  margin: 0;
  text-align: center;
}
</style>
