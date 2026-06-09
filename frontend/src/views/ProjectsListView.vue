<script setup lang="ts">
// 项目列表页 —— 卡片网格 + 新建按钮 + 状态徽标
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { listProjects, type Project, type ProjectStatus } from '../api/projects'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button.vue'
import Card from '../components/ui/Card.vue'
import Spinner from '../components/ui/Spinner.vue'
import Alert from '../components/ui/Alert.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'

const router = useRouter()
const projects = ref<Project[]>([])
const loading = ref<boolean>(true)
const loadError = ref<string>('')

// 新建对话框
const showCreate = ref<boolean>(false)
const newName = ref<string>('')
const newDescription = ref<string>('')
const newStatus = ref<ProjectStatus>('draft')
const creating = ref<boolean>(false)
const createError = ref<string>('')
const nameError = ref<string>('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const r = await listProjects()
    projects.value = r.projects
  } catch (e) {
    if (e instanceof ApiError) {
      loadError.value = e.status === 401 ? '登录已失效，请重新登录' : e.message
      if (e.status === 401) {
        // 触发重新登录
        setTimeout(() => router.push({ name: 'login' }), 800)
      }
    } else {
      loadError.value = (e as Error).message
    }
  } finally {
    loading.value = false
  }
}

onMounted(load)

function openCreate() {
  newName.value = ''
  newDescription.value = ''
  newStatus.value = 'draft'
  createError.value = ''
  nameError.value = ''
  showCreate.value = true
}

function closeCreate() {
  if (creating.value) return
  showCreate.value = false
}

function validateCreate(): boolean {
  nameError.value = ''
  if (!newName.value.trim()) {
    nameError.value = '项目名不能为空'
    return false
  }
  return true
}

async function submitCreate() {
  if (!validateCreate()) return
  creating.value = true
  createError.value = ''
  try {
    // dynamic import to keep main bundle small
    const mod = await import('../api/projects')
    const r = await mod.createProject({
      name: newName.value.trim(),
      description: newDescription.value.trim() || undefined,
      status: newStatus.value,
    })
    showCreate.value = false
    void router.push({ name: 'project-detail', params: { id: r.project.id } })
  } catch (e) {
    if (e instanceof ApiError) {
      createError.value = e.status === 400 ? e.message : (e.message || '创建失败')
    } else {
      createError.value = (e as Error).message
    }
  } finally {
    creating.value = false
  }
}

function goTo(p: Project) {
  void router.push({ name: 'project-detail', params: { id: p.id } })
}

function formatDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { hour12: false })
}

const hasProjects = computed(() => projects.value.length > 0)
</script>

<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h1 class="page-title">项目工作台</h1>
        <p class="page-sub">管理你的心理学实验项目，上传刺激材料，开始研究</p>
      </div>
      <Button variant="primary" @click="openCreate">+ 新建项目</Button>
    </header>

    <Alert v-if="loadError" variant="danger" :title="loadError" />

    <div v-if="loading" class="loading">
      <Spinner size="lg" label="加载项目列表..." />
    </div>

    <div v-else-if="!hasProjects" class="anim-fade-in">
      <EmptyState
        icon="◫"
        title="还没有项目"
        description="新建第一个项目后即可上传实验材料、创建 AI 任务"
      >
        <template #action>
          <Button variant="primary" @click="openCreate">+ 新建项目</Button>
        </template>
      </EmptyState>
    </div>

    <div v-else class="grid anim-fade-in">
      <Card
        v-for="p in projects"
        :key="p.id"
        hoverable
        padding="md"
        class="proj-card"
        @click="goTo(p)"
      >
        <div class="proj-head">
          <h3 class="proj-name">{{ p.name }}</h3>
          <StatusBadge :status="p.status" />
        </div>
        <p v-if="p.description" class="proj-desc">{{ p.description }}</p>
        <p v-else class="proj-desc muted">暂无描述</p>
        <div class="proj-meta">
          <span class="meta-key">创建</span>
          <span class="meta-val">{{ formatDate(p.created_at) }}</span>
        </div>
      </Card>
    </div>

    <!-- 新建对话框 -->
    <div v-if="showCreate" class="modal-mask" @click.self="closeCreate">
      <Card padding="lg" class="modal-card">
        <h3 class="modal-title">新建项目</h3>
        <Alert v-if="createError" variant="danger" :title="createError" />
        <div class="form">
          <div class="field">
            <label for="new-name" class="field-label">项目名<span class="req">*</span></label>
            <input
              id="new-name"
              v-model="newName"
              class="field-input"
              :class="nameError && 'has-error'"
              type="text"
              placeholder="例如：焦虑量表预实验"
              :disabled="creating"
              autofocus
            />
            <div v-if="nameError" class="field-error">{{ nameError }}</div>
          </div>
          <div class="field">
            <label for="new-desc" class="field-label">描述（可选）</label>
            <textarea
              id="new-desc"
              v-model="newDescription"
              class="field-input textarea"
              rows="3"
              placeholder="研究目的、目标人群、量表设计……"
              :disabled="creating"
            />
          </div>
          <div class="field">
            <label for="new-status" class="field-label">初始状态</label>
            <select id="new-status" v-model="newStatus" class="field-input" :disabled="creating">
              <option value="draft">草稿（默认）</option>
              <option value="published">已发布</option>
              <option value="archived">已归档</option>
            </select>
          </div>
        </div>
        <div class="modal-foot">
          <Button variant="ghost" :disabled="creating" @click="closeCreate">取消</Button>
          <Button variant="primary" :loading="creating" @click="submitCreate">创建</Button>
        </div>
      </Card>
    </div>
  </div>
</template>

<style scoped>
.page { display: flex; flex-direction: column; gap: var(--space-6); }

.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: var(--space-4);
  flex-wrap: wrap;
}
.page-title { font-size: var(--fs-2xl); font-weight: var(--fw-semibold); color: var(--text-1); }
.page-sub { color: var(--text-2); font-size: var(--fs-sm); margin-top: 4px; }

.loading { padding: var(--space-12) 0; display: flex; justify-content: center; }

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--space-4);
}

.proj-card {
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.proj-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-3);
}
.proj-name {
  font-size: var(--fs-lg);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  word-break: break-word;
}
.proj-desc {
  color: var(--text-2);
  font-size: var(--fs-sm);
  line-height: var(--lh-snug);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.proj-desc.muted { color: var(--text-3); font-style: italic; }
.proj-meta {
  display: flex;
  gap: var(--space-2);
  font-size: var(--fs-xs);
  margin-top: auto;
  padding-top: var(--space-2);
  border-top: 1px solid var(--border-1);
}
.meta-key { color: var(--text-3); }
.meta-val { color: var(--text-2); }

/* modal */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--z-modal);
  padding: var(--space-4);
  animation: fade-in var(--duration-base) var(--ease-out);
}
.modal-card {
  width: 100%;
  max-width: 480px;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  animation: fade-in-up var(--duration-base) var(--ease-out);
}
.modal-title { font-size: var(--fs-lg); font-weight: var(--fw-semibold); }
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

/* shared form pieces */
.form { display: flex; flex-direction: column; gap: var(--space-3); }
.field { display: flex; flex-direction: column; gap: var(--space-1); }
.field-label { font-size: var(--fs-sm); color: var(--text-2); font-weight: var(--fw-medium); }
.req { color: var(--danger); margin-left: 2px; }
.field-input {
  padding: 10px 12px;
  background: var(--bg-1);
  color: var(--text-1);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-sm);
  font-size: var(--fs-md);
  font-family: inherit;
  transition: all var(--duration-fast) var(--ease-out);
}
.field-input.textarea { resize: vertical; min-height: 80px; }
.field-input:focus {
  outline: none;
  border-color: var(--accent-1);
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18);
  background: var(--bg-2);
}
.field-input.has-error {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.16);
}
.field-error { font-size: var(--fs-xs); color: var(--danger); }
</style>
