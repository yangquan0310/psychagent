<script setup lang="ts">
/**
 * 项目列表页
 *  - 拉当前 user 的 projects
 *  - 支持新建项目（仅 name 必填，description 可选）
 *  - 点项目 → 跳到 /projects/:id
 */

import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { ApiError } from '@/lib/apiClient'
import { createProject, listProjects, type Project } from '@/api/projects'

const router = useRouter()

const projects = ref<Project[]>([])
const loading = ref<boolean>(false)
const errorMessage = ref<string>('')

const showCreate = ref<boolean>(false)
const newName = ref<string>('')
const newDescription = ref<string>('')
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
  creating.value = true
  try {
    const res = await createProject({
      name,
      description: newDescription.value.trim() || null,
    })
    showCreate.value = false
    newName.value = ''
    newDescription.value = ''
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

function formatDate(iso: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    return d.toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

onMounted(refresh)
</script>

<template>
  <section class="projects">
    <div class="head">
      <h1>我的项目</h1>
      <button type="button" class="btn-primary" @click="showCreate = !showCreate">
        {{ showCreate ? '取消' : '+ 新建项目' }}
      </button>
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
      <div class="form-actions">
        <button type="submit" :disabled="creating" class="btn-primary">
          {{ creating ? '创建中…' : '创建并进入' }}
        </button>
      </div>
      <div v-if="createError" class="banner banner-error">{{ createError }}</div>
    </form>

    <div v-if="errorMessage" class="banner banner-error">{{ errorMessage }}</div>

    <div v-if="loading" class="empty">加载中…</div>
    <div v-else-if="projects.length === 0" class="empty">
      <p>还没有项目。点击右上角"新建项目"开始。</p>
    </div>
    <ul v-else class="project-list">
      <li
        v-for="p in projects"
        :key="p.id"
        class="project-item"
        tabindex="0"
        @click="openProject(p)"
        @keyup.enter="openProject(p)"
      >
        <div class="row1">
          <span class="pname">{{ p.name }}</span>
          <span :class="['status-tag', `status-${p.status}`]">{{ p.status }}</span>
        </div>
        <p v-if="p.description" class="desc">{{ p.description }}</p>
        <p class="meta">创建于 {{ formatDate(p.created_at) }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.projects {
  max-width: 960px;
  margin: 0 auto;
  padding: 1.5rem;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}
h1 {
  font-size: 1.4rem;
}
.btn-primary {
  background: #2563eb;
  color: #fff;
  border: none;
  padding: 0.5rem 0.9rem;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.95rem;
}
.btn-primary:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}
.create-form {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
.create-form label {
  font-weight: 500;
  font-size: 0.9rem;
}
.create-form input,
.create-form textarea {
  padding: 0.5rem 0.7rem;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-family: inherit;
  font-size: 0.95rem;
}
.create-form .form-actions {
  display: flex;
  justify-content: flex-end;
}
.empty {
  padding: 3rem 1rem;
  text-align: center;
  color: #64748b;
  background: #fff;
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
}
.project-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.project-item {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 0.9rem 1rem;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.project-item:hover,
.project-item:focus {
  border-color: #2563eb;
  box-shadow: 0 1px 4px rgba(37, 99, 235, 0.1);
  outline: none;
}
.row1 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.pname {
  font-weight: 600;
  font-size: 1.05rem;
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
  margin: 0.35rem 0 0.2rem;
  font-size: 0.9rem;
}
.meta {
  color: #94a3b8;
  font-size: 0.8rem;
  margin: 0;
}
.banner {
  margin-top: 0.75rem;
  padding: 0.6rem 0.8rem;
  border-radius: 6px;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>
