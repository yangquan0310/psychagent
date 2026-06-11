<script setup lang="ts">
/**
 * 项目详情 —— 4 tabs
 *   Overview    : name / description / status 可编辑 (PATCH)
 *   Materials   : 上传 / 列表 / 预览 / 删除 (multipart)
 *   AI 协作     : Hermes chat（来自 feature/studio-hermes-chat）
 *   Danger Zone : 删除项目（确认对话框 + DELETE）
 *
 * 设计：
 * - tab 切换在组件内用 ref 状态管理（不嵌套子路由，避免 ChatTabView 状态在切 tab 时丢失）
 * - 离开页面时清理 chat store 的 activeProject（防止跨项目数据污染）
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import {
  getProject,
  patchProject,
  deleteProject,
  type Project,
  type ProjectStatus,
} from '@/api/projects'
import {
  listMaterials,
  uploadMaterial,
  deleteMaterial,
  getMaterial,
  type Material,
  type MaterialKind,
} from '@/api/materials'
import { ApiError } from '@/lib/apiClient'
import { useChatStore } from '@/stores/chat'

import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Spinner from '@/components/ui/Spinner.vue'
import Alert from '@/components/ui/Alert.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import EmptyState from '@/components/EmptyState.vue'
import ChatTabView from '@/views/chat/ChatTabView.vue'
import DataTabView from '@/views/DataTabView.vue'

type TabName = 'overview' | 'materials' | 'chat' | 'data' | 'danger'

const route = useRoute()
const router = useRouter()
const chatStore = useChatStore()

const projectId = computed<string>(() => {
  const v = route.params['id']
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
})

const tab = ref<TabName>('overview')
const project = ref<Project | null>(null)
const loadingProject = ref<boolean>(true)
const loadError = ref<string>('')

// === Overview 编辑 ===
const editName = ref<string>('')
const editDescription = ref<string>('')
const editConsentText = ref<string>('')
const editStatus = ref<ProjectStatus>('draft')
const savingOverview = ref<boolean>(false)
const overviewError = ref<string>('')
const overviewSuccess = ref<string>('')

// === Materials ===
const materials = ref<Material[]>([])
const loadingMaterials = ref<boolean>(false)
const materialsError = ref<string>('')

// upload state
const uploadName = ref<string>('')
const uploadKind = ref<MaterialKind>('text')
const uploadFile = ref<File | null>(null)
const uploading = ref<boolean>(false)
const uploadError = ref<string>('')
const nameErrMat = ref<string>('')
const fileErrMat = ref<string>('')

// preview state
const previewMaterial = ref<Material | null>(null)
const previewContent = ref<string>('')
const loadingPreview = ref<boolean>(false)
const previewError = ref<string>('')

// === Danger Zone ===
const showDeleteDialog = ref<boolean>(false)
const confirmName = ref<string>('')
const deleting = ref<boolean>(false)
const deleteError = ref<string>('')

// ============================================================
// 加载项目
// ============================================================
async function loadProject() {
  loadingProject.value = true
  loadError.value = ''
  try {
    const r = await getProject(projectId.value)
    project.value = r.project
    editName.value = r.project.name
    editDescription.value = r.project.description ?? ''
    editConsentText.value = r.project.consent_text ?? ''
    editStatus.value = r.project.status
    // 切到 chat tab 时，chat store 需要知道 active project
    chatStore.setActiveProject(r.project.id)
  } catch (e) {
    if (e instanceof ApiError) {
      loadError.value = e.status === 404 ? '项目不存在或已被删除' : e.message
      if (e.status === 404) {
        setTimeout(() => router.push({ name: 'projects' }), 800)
      } else if (e.status === 401) {
        setTimeout(() => router.push({ name: 'login' }), 800)
      }
    } else {
      loadError.value = (e as Error).message
    }
  } finally {
    loadingProject.value = false
  }
}

onMounted(() => {
  void loadProject()
})

onBeforeUnmount(() => {
  // 离开项目时清空 chat store 的 active project（防止跨项目数据污染）
  chatStore.setActiveProject(null)
})

watch(tab, (t) => {
  if (t === 'materials' && materials.value.length === 0 && !loadingMaterials.value) {
    void loadMaterials()
  }
})

// ============================================================
// Materials
// ============================================================
async function loadMaterials() {
  loadingMaterials.value = true
  materialsError.value = ''
  try {
    const r = await listMaterials(projectId.value)
    materials.value = r.materials
  } catch (e) {
    if (e instanceof ApiError) {
      materialsError.value = e.message
    } else {
      materialsError.value = (e as Error).message
    }
  } finally {
    loadingMaterials.value = false
  }
}

function onFileChange(ev: Event) {
  const t = ev.target as HTMLInputElement
  uploadFile.value = (t.files && t.files[0]) || null
  fileErrMat.value = ''
}

function validateUpload(): boolean {
  nameErrMat.value = ''
  fileErrMat.value = ''
  uploadError.value = ''
  let ok = true
  if (!uploadName.value.trim()) {
    nameErrMat.value = '请填写材料名'
    ok = false
  }
  if (!uploadFile.value) {
    fileErrMat.value = '请选择文件'
    ok = false
  }
  return ok
}

async function submitUpload() {
  if (!validateUpload()) return
  uploading.value = true
  uploadError.value = ''
  try {
    await uploadMaterial(projectId.value, {
      name: uploadName.value.trim(),
      kind: uploadKind.value,
      file: uploadFile.value!,
    })
    // 重置表单
    uploadName.value = ''
    uploadFile.value = null
    const fileInput = document.getElementById('mat-file') as HTMLInputElement | null
    if (fileInput) fileInput.value = ''
    await loadMaterials()
  } catch (e) {
    if (e instanceof ApiError) {
      uploadError.value = e.status === 400 ? e.message : (e.message || '上传失败')
    } else {
      uploadError.value = (e as Error).message
    }
  } finally {
    uploading.value = false
  }
}

async function openPreview(m: Material) {
  previewMaterial.value = m
  previewContent.value = ''
  previewError.value = ''
  loadingPreview.value = true
  try {
    const r = await getMaterial(projectId.value, m.id)
    previewContent.value = r.content ?? ''
  } catch (e) {
    if (e instanceof ApiError) {
      previewError.value = e.message
    } else {
      previewError.value = (e as Error).message
    }
  } finally {
    loadingPreview.value = false
  }
}

function closePreview() {
  previewMaterial.value = null
  previewContent.value = ''
  previewError.value = ''
}

async function onDeleteMaterial(m: Material) {
  if (!confirm(`确认删除 material "${m.name}"?`)) return
  try {
    await deleteMaterial(projectId.value, m.id)
    await loadMaterials()
  } catch (e) {
    if (e instanceof ApiError) {
      materialsError.value = e.message
    } else {
      materialsError.value = (e as Error).message
    }
  }
}

// ============================================================
// Overview 保存
// ============================================================
async function saveOverview() {
  if (!project.value) return
  savingOverview.value = true
  overviewError.value = ''
  overviewSuccess.value = ''
  try {
    const r = await patchProject(projectId.value, {
      name: editName.value.trim(),
      description: editDescription.value,
      consent_text: editConsentText.value.trim() || null,
      status: editStatus.value,
    })
    project.value = r.project
    overviewSuccess.value = '已保存'
    setTimeout(() => (overviewSuccess.value = ''), 1500)
  } catch (e) {
    if (e instanceof ApiError) {
      overviewError.value = e.status === 400 ? e.message : (e.message || '保存失败')
    } else {
      overviewError.value = (e as Error).message
    }
  } finally {
    savingOverview.value = false
  }
}

// ============================================================
// Danger Zone — 删除项目
// ============================================================
function openDelete() {
  confirmName.value = ''
  deleteError.value = ''
  showDeleteDialog.value = true
}
function closeDelete() {
  if (deleting.value) return
  showDeleteDialog.value = false
}

async function submitDelete() {
  if (!project.value) return
  if (confirmName.value.trim() !== project.value.name) {
    deleteError.value = '项目名不匹配'
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteProject(projectId.value)
    void router.push({ name: 'projects' })
  } catch (e) {
    if (e instanceof ApiError) {
      deleteError.value = e.message
    } else {
      deleteError.value = (e as Error).message
    }
  } finally {
    deleting.value = false
  }
}

function formatDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { hour12: false })
}

const canDelete = computed(
  () => !!project.value && confirmName.value.trim() === project.value.name,
)
</script>

<template>
  <div class="page">
    <div v-if="loadingProject" class="loading">
      <Spinner size="lg" label="加载项目..." />
    </div>

    <template v-else-if="project">
      <header class="proj-head">
        <div>
          <RouterLink to="/projects" class="back-link">← 返回项目列表</RouterLink>
          <h1 class="proj-name">
            {{ project.name }}
            <StatusBadge :status="project.status" />
          </h1>
          <p v-if="project.description" class="proj-desc">{{ project.description }}</p>
          <p v-else class="proj-desc muted">暂无描述</p>
          <div class="proj-meta">
            <span>ID: <code class="text-mono">{{ project.id }}</code></span>
            <span>·</span>
            <span>创建：{{ formatDate(project.created_at) }}</span>
            <span>·</span>
            <span>更新：{{ formatDate(project.updated_at) }}</span>
          </div>
        </div>
      </header>

      <nav class="tabs" role="tablist">
        <button
          v-for="t in [
            { id: 'overview', label: 'Overview' },
            { id: 'materials', label: 'Materials' },
            { id: 'chat', label: 'AI 协作' },
            { id: 'data', label: '数据' },
            { id: 'danger', label: 'Danger Zone' },
          ]"
          :key="t.id"
          :class="['tab', tab === t.id && 'active']"
          role="tab"
          :aria-selected="tab === t.id"
          @click="tab = t.id as TabName"
        >
          {{ t.label }}
        </button>
      </nav>

      <!-- Overview -->
      <section v-if="tab === 'overview'" class="tab-pane anim-fade-in">
        <Card padding="lg">
          <h3 class="pane-title">项目信息</h3>
          <Alert v-if="overviewError" variant="danger" :title="overviewError" />
          <Alert v-if="overviewSuccess" variant="success" :title="overviewSuccess" />
          <div class="form">
            <div class="field">
              <label for="proj-name" class="field-label">项目名</label>
              <input id="proj-name" v-model="editName" class="field-input" type="text" />
            </div>
            <div class="field">
              <label for="proj-desc" class="field-label">描述</label>
              <textarea
                id="proj-desc"
                v-model="editDescription"
                class="field-input textarea"
                rows="4"
                placeholder="研究目的、目标人群…"
              />
            </div>
            <div class="field">
              <label for="proj-consent" class="field-label">
                知情同意书
                <span class="field-hint-inline">被试进入实验前展示，<b>必须</b>勾选才能开始</span>
              </label>
              <textarea
                id="proj-consent"
                v-model="editConsentText"
                class="field-input textarea consent-textarea"
                rows="8"
                maxlength="20000"
                placeholder="研究目的、流程、风险、匿名性、撤回方式…&#10;&#10;示例：&#10;本研究为心理学实验，预计耗时 5-10 分钟。&#10;您的作答将匿名存储，仅用于学术研究。&#10;您可以随时撤回作答，撤回后数据将被删除。"
              />
              <div v-if="!editConsentText.trim()" class="field-warn">
                ⚠ 未填写同意书 —— 已发布的项目被试着陆页会显示警告且无法开始实验。
              </div>
            </div>
            <div class="field">
              <label for="proj-status" class="field-label">状态</label>
              <select id="proj-status" v-model="editStatus" class="field-input">
                <option value="draft">草稿</option>
                <option value="published">已发布</option>
                <option value="archived">已归档</option>
              </select>
            </div>
            <div class="form-foot">
              <Button variant="primary" :loading="savingOverview" @click="saveOverview">保存</Button>
            </div>
          </div>
        </Card>
      </section>

      <!-- Materials -->
      <section v-else-if="tab === 'materials'" class="tab-pane anim-fade-in">
        <Card padding="lg">
          <h3 class="pane-title">上传材料</h3>
          <Alert v-if="uploadError" variant="danger" :title="uploadError" />
          <div class="form">
            <div class="field">
              <label for="mat-name" class="field-label">材料名</label>
              <input
                id="mat-name"
                v-model="uploadName"
                class="field-input"
                :class="nameErrMat && 'has-error'"
                type="text"
                placeholder="例如：指导语 v1"
              />
              <div v-if="nameErrMat" class="field-error">{{ nameErrMat }}</div>
            </div>
            <div class="field">
              <label for="mat-kind" class="field-label">类型</label>
              <select id="mat-kind" v-model="uploadKind" class="field-input">
                <option value="text">text（提示语、量表项）</option>
                <option value="image">image（图片刺激）</option>
                <option value="audio">audio（音频刺激）</option>
                <option value="video">video（视频刺激）</option>
                <option value="json">json（结构化配置）</option>
              </select>
            </div>
            <div class="field">
              <label for="mat-file" class="field-label">文件</label>
              <input
                id="mat-file"
                class="field-input file-input"
                :class="fileErrMat && 'has-error'"
                type="file"
                @change="onFileChange"
              />
              <div v-if="fileErrMat" class="field-error">{{ fileErrMat }}</div>
            </div>
            <div class="form-foot">
              <Button variant="primary" :loading="uploading" @click="submitUpload">上传</Button>
            </div>
          </div>
        </Card>

        <div class="list-head">
          <h3 class="pane-title">已上传（{{ materials.length }}）</h3>
          <Button variant="ghost" size="sm" :loading="loadingMaterials" @click="loadMaterials">刷新</Button>
        </div>
        <Alert v-if="materialsError" variant="danger" :title="materialsError" />

        <div v-if="loadingMaterials" class="loading-inline">
          <Spinner size="md" label="加载材料..." />
        </div>
        <div v-else-if="materials.length === 0">
          <EmptyState icon="◇" title="还没有材料" description="用上方表单上传你的第一个实验材料" />
        </div>
        <div v-else class="mat-grid">
          <Card v-for="m in materials" :key="m.id" padding="md" hoverable class="mat-card">
            <div class="mat-head">
              <span class="mat-kind" :data-kind="m.kind">{{ m.kind }}</span>
              <span class="mat-name">{{ m.name }}</span>
            </div>
            <div class="mat-meta">
              <span>{{ formatDate(m.created_at) }}</span>
              <span v-if="m.has_file">· file</span>
              <span v-else-if="m.has_content">· content</span>
            </div>
            <div class="mat-actions">
              <Button
                v-if="m.has_content"
                variant="ghost"
                size="sm"
                @click="openPreview(m)"
              >预览</Button>
              <Button variant="danger" size="sm" @click="onDeleteMaterial(m)">删除</Button>
            </div>
          </Card>
        </div>
      </section>

      <!-- AI 协作（来自 feature/studio-hermes-chat） -->
      <section v-else-if="tab === 'chat'" class="tab-pane chat-pane anim-fade-in">
        <ChatTabView />
      </section>

      <!-- 数据 -->
      <section v-else-if="tab === 'data'" class="tab-pane anim-fade-in">
        <DataTabView :project-id="projectId" />
      </section>

      <!-- Danger Zone -->
      <section v-else-if="tab === 'danger'" class="tab-pane anim-fade-in">
        <Card padding="lg" class="danger-card">
          <h3 class="pane-title danger">危险操作</h3>
          <Alert variant="warning" title="删除项目不可恢复">
            <p>此操作将硬删除当前项目及其所有 materials、chat sessions、runs（数据库 ON DELETE CASCADE）。</p>
          </Alert>
          <div class="danger-foot">
            <Button variant="danger" @click="openDelete">删除项目</Button>
          </div>
        </Card>
      </section>
    </template>

    <Alert v-else-if="loadError" variant="danger" :title="loadError" />

    <!-- 删除确认对话框 -->
    <div v-if="showDeleteDialog" class="modal-mask" @click.self="closeDelete">
      <Card padding="lg" class="modal-card">
        <h3 class="modal-title danger">删除项目</h3>
        <p class="modal-desc">
          此操作不可恢复 —— 项目及其所有 materials / chat sessions / runs 将被永久删除。
        </p>
        <Alert v-if="deleteError" variant="danger" :title="deleteError" />
        <div class="field">
          <label for="confirm-name" class="field-label">
            输入项目名 <code class="text-mono confirm-hint">{{ project?.name }}</code> 确认
          </label>
          <input
            id="confirm-name"
            v-model="confirmName"
            class="field-input"
            :class="deleteError && 'has-error'"
            type="text"
            :disabled="deleting"
            autofocus
          />
        </div>
        <div class="modal-foot">
          <Button variant="ghost" :disabled="deleting" @click="closeDelete">取消</Button>
          <Button variant="danger" :loading="deleting" :disabled="!canDelete" @click="submitDelete">
            永久删除
          </Button>
        </div>
      </Card>
    </div>

    <!-- 预览对话框 -->
    <div v-if="previewMaterial" class="modal-mask" @click.self="closePreview">
      <Card padding="lg" class="modal-card preview-card">
        <div class="preview-head">
          <h3 class="modal-title">{{ previewMaterial.name }}</h3>
          <span class="mat-kind" :data-kind="previewMaterial.kind">{{ previewMaterial.kind }}</span>
        </div>
        <div v-if="loadingPreview" class="loading-inline">
          <Spinner size="md" label="加载内容..." />
        </div>
        <Alert v-else-if="previewError" variant="danger" :title="previewError" />
        <pre v-else class="preview-content text-mono">{{ previewContent || '(空内容)' }}</pre>
        <div class="modal-foot">
          <Button variant="ghost" @click="closePreview">关闭</Button>
        </div>
      </Card>
    </div>
  </div>
</template>

<style scoped>
.page { display: flex; flex-direction: column; gap: var(--space-6); }
.loading { padding: var(--space-12) 0; display: flex; justify-content: center; }
.loading-inline { padding: var(--space-6) 0; display: flex; justify-content: center; }

.proj-head { display: flex; gap: var(--space-4); }
.back-link {
  font-size: var(--fs-sm);
  color: var(--text-2);
  display: inline-block;
  margin-bottom: var(--space-2);
}
.back-link:hover { color: var(--text-1); }
.proj-name {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  color: var(--text-1);
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.proj-desc { color: var(--text-2); margin-top: var(--space-2); line-height: var(--lh-snug); }
.proj-desc.muted { color: var(--text-3); font-style: italic; }
.proj-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
  font-size: var(--fs-xs);
  color: var(--text-3);
}
.proj-meta code { color: var(--text-2); }

.tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--border-2);
}
.tab {
  padding: var(--space-3) var(--space-4);
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  color: var(--text-2);
  border: none;
  background: transparent;
  position: relative;
  top: 1px;
  border-bottom: 2px solid transparent;
  transition: all var(--duration-fast) var(--ease-out);
}
.tab:hover { color: var(--text-1); }
.tab.active {
  color: var(--text-1);
  border-bottom-color: var(--accent-1);
}

.tab-pane { display: flex; flex-direction: column; gap: var(--space-4); }
.chat-pane { /* ChatTabView 自带 grid 布局 */ }

.pane-title { font-size: var(--fs-lg); font-weight: var(--fw-semibold); margin-bottom: var(--space-3); }
.pane-title.danger { color: var(--danger); }

.form { display: flex; flex-direction: column; gap: var(--space-3); }
.field { display: flex; flex-direction: column; gap: var(--space-1); }
.field-label { font-size: var(--fs-sm); color: var(--text-2); font-weight: var(--fw-medium); }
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
.field-input.textarea { resize: vertical; min-height: 100px; }
.field-input.file-input { padding: 6px; }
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
.field-hint-inline {
  display: inline;
  font-weight: var(--fw-regular);
  color: var(--text-3);
  font-size: var(--fs-xs);
  margin-left: var(--space-2);
}
.field-warn {
  font-size: var(--fs-xs);
  color: var(--warning);
}
.consent-textarea {
  font-family: var(--font-sans);
  line-height: var(--lh-normal);
}
.form-foot { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-2); }

/* Materials */
.list-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: var(--space-4);
}
.mat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: var(--space-3);
}
.mat-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.mat-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.mat-kind {
  font-size: var(--fs-xs);
  font-family: var(--font-mono);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-2);
  color: var(--text-2);
  border: 1px solid var(--border-1);
}
.mat-kind[data-kind="text"] { color: var(--accent-3); border-color: rgba(34, 211, 238, 0.30); }
.mat-kind[data-kind="image"] { color: #f472b6; border-color: rgba(244, 114, 182, 0.30); }
.mat-kind[data-kind="audio"] { color: var(--accent-1); border-color: rgba(99, 102, 241, 0.30); }
.mat-kind[data-kind="video"] { color: var(--warning); border-color: rgba(245, 158, 11, 0.30); }
.mat-kind[data-kind="json"] { color: var(--success); border-color: rgba(34, 197, 94, 0.30); }
.mat-name { color: var(--text-1); font-weight: var(--fw-medium); word-break: break-word; }
.mat-meta { color: var(--text-3); font-size: var(--fs-xs); display: flex; gap: 6px; }
.mat-actions { display: flex; gap: var(--space-2); margin-top: var(--space-2); }

/* Danger */
.danger-card { border-color: rgba(239, 68, 68, 0.30); }
.danger-foot { display: flex; justify-content: flex-end; margin-top: var(--space-3); }

/* Modal */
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
  gap: var(--space-3);
  animation: fade-in-up var(--duration-base) var(--ease-out);
}
.modal-card.preview-card { max-width: 720px; }
.modal-title { font-size: var(--fs-lg); font-weight: var(--fw-semibold); }
.modal-title.danger { color: var(--danger); }
.modal-desc { color: var(--text-2); font-size: var(--fs-sm); line-height: var(--lh-snug); }
.modal-foot { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-2); }
.confirm-hint { color: var(--text-2); font-size: var(--fs-xs); }
.preview-head { display: flex; align-items: center; gap: var(--space-3); justify-content: space-between; }
.preview-content {
  background: var(--bg-0);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-1);
  max-height: 50vh;
  overflow: auto;
  font-size: var(--fs-sm);
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-1);
  margin: 0;
}
</style>
