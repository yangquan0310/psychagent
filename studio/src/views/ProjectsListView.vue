<script setup lang="ts">
/**
 * 项目列表页（工作台）
 *  - 拉当前 user 的 projects
 *  - 右侧"我的项目"用固定宽高卡片，按页面宽度自动调整列数
 *  - 支持新建项目（仅 name 必填，description 可选）
 *  - 点项目 → 跳到 /projects/:id
 */

import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { createProject, listProjects, type Project } from '@/api/projects'
import ProjectCard from '@/components/ProjectCard.vue'
import EmptyState from '@/components/EmptyState.vue'
import Button from '@/components/ui/Button.vue'

const router = useRouter()

const projects = ref<Project[]>([])
const loading = ref<boolean>(false)
const errorMessage = ref<string>('')

const showCreate = ref<boolean>(false)
const newName = ref<string>('')
const newDescription = ref<string>('')
const newConsentText = ref<string>('')
const creating = ref<boolean>(false)
const createError = ref<string>('')

async function refresh(): Promise<void> {
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await listProjects()
    projects.value = res.projects
  } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value =
        (err.body as { message?: string } | null)?.message ?? err.message
    } else {
      errorMessage.value = `加载项目失败：${(err as Error).message}`
    }
  } finally {
    loading.value = false
  }
}

async function onCreate(): Promise<void> {
  createError.value = ''
  const name = newName.value.trim()
  if (!name) {
    createError.value = '项目名不能为空'
    return
  }
  // v0.3.1+：知情同意书必填（研究伦理 —— 不在没同意书的情况下采集被试）
  const consent = newConsentText.value.trim()
  if (!consent) {
    createError.value = '请填写知情同意书'
    return
  }
  creating.value = true
  try {
    const res = await createProject({
      name,
      description: newDescription.value.trim() || null,
      consent_text: consent,
    })
    showCreate.value = false
    newName.value = ''
    newDescription.value = ''
    newConsentText.value = ''
    projects.value = [res.project, ...projects.value]
    void router.push(`/projects/${res.project.id}`)
  } catch (err) {
    if (err instanceof ApiError) {
      createError.value =
        (err.body as { message?: string } | null)?.message ?? err.message
    } else {
      createError.value = (err as Error).message
    }
  } finally {
    creating.value = false
  }
}

function openProject(p: Project): void {
  void router.push(`/projects/${p.id}`)
}

const hasProjects = computed<boolean>(() => !loading.value && projects.value.length > 0)

onMounted(refresh)
</script>

<template>
  <section class="projects">
    <div class="head">
      <h1>我的项目</h1>
      <Button
        :variant="showCreate ? 'secondary' : 'primary'"
        size="md"
        @click="showCreate = !showCreate"
      >
        {{ showCreate ? '取消' : '+ 新建项目' }}
      </Button>
    </div>

    <form v-if="showCreate" class="create-form" @submit.prevent="onCreate">
      <label for="p-name">项目名</label>
      <input
        id="p-name"
        v-model="newName"
        type="text"
        :disabled="creating"
        maxlength="200"
        required
      />
      <label for="p-desc">描述（可选）</label>
      <textarea
        id="p-desc"
        v-model="newDescription"
        :disabled="creating"
        rows="2"
        maxlength="2000"
      />
      <label for="p-consent">
        知情同意书 <span class="required-mark">*</span>
        <span class="field-hint">被试进入实验前必须阅读并勾选。可用换行。</span>
      </label>
      <textarea
        id="p-consent"
        v-model="newConsentText"
        :disabled="creating"
        rows="6"
        maxlength="20000"
        required
      />
      <div class="form-actions">
        <Button type="submit" variant="primary" :loading="creating" :disabled="creating">
          {{ creating ? '创建中…' : '创建并进入' }}
        </Button>
      </div>
      <div v-if="createError" class="banner banner-error">{{ createError }}</div>
    </form>

    <div v-if="errorMessage" class="banner banner-error">{{ errorMessage }}</div>

    <div v-if="loading" class="loading">加载中…</div>
    <EmptyState
      v-else-if="!hasProjects"
      icon="◌"
      title="还没有项目"
      description="点击右上角“新建项目”开始你的第一个心理学实验。"
    />
    <div v-else class="card-grid">
      <ProjectCard
        v-for="p in projects"
        :key="p.id"
        :project="p"
        :primary-action="{ label: '打开', to: `/projects/${p.id}` }"
        @click="openProject(p)"
      />
    </div>
  </section>
</template>

<style scoped>
.projects {
  width: 100%;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-5);
  gap: var(--space-4);
}
h1 {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  margin: 0;
  letter-spacing: 0.01em;
}

.create-form {
  background: var(--bg-glass);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-lg);
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-bottom: var(--space-5);
  backdrop-filter: blur(8px);
}
.create-form label {
  font-weight: var(--fw-medium);
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.required-mark {
  color: var(--danger);
  font-weight: var(--fw-semibold);
  margin-left: 2px;
}
.field-hint {
  display: block;
  font-weight: var(--fw-regular);
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin-top: 2px;
}
.create-form input,
.create-form textarea {
  padding: var(--space-3) var(--space-4);
  background: var(--bg-2);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  color: var(--text-1);
  font-family: inherit;
  font-size: var(--fs-md);
  transition: border-color var(--duration-fast) var(--ease-out);
}
.create-form input:focus,
.create-form textarea:focus {
  outline: none;
  border-color: var(--accent-1);
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.15);
}
.create-form input:disabled,
.create-form textarea:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.create-form textarea {
  resize: vertical;
  font-family: inherit;
}
.form-actions {
  display: flex;
  justify-content: flex-end;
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

/* ============ 卡片网格（按页面宽度自动调整列数）============ */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-5);
  justify-items: start;
  align-items: start;
}
</style>
