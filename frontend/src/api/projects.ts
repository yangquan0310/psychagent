/**
 * Projects API —— 研究者拥有的项目 CRUD
 * 契约（backend v0.3.1+）：
 *   GET    /api/projects                                  → 200 { projects: Project[] }
 *   POST   /api/projects   body: { name, description?, consent_text?, status? } → 201 { project }
 *   GET    /api/projects/:id                              → 200 { project }
 *   PATCH  /api/projects/:id  body: Partial<{...}>          → 200 { project }
 *   DELETE /api/projects/:id                              → 204
 *
 *   v0.3.1+：consent_text 是项目级知情同意书正文，被试着陆页
 *   /experiments/:id 展示。
 */

import { apiFetch } from '@/lib/apiClient'

export type ProjectStatus = 'draft' | 'published' | 'archived'

export interface Project {
  id: string
  owner_id: string
  name: string
  description: string | null
  status: ProjectStatus
  /**
   * v0.3.1+：知情同意书正文（被试着陆页 /experiments/:id 展示）
   *  - 可空：历史项目未填，前端显示"未填写"警告
   *  - 字符串支持换行（多行同意书）
   */
  consent_text: string | null
  created_at: string
  updated_at: string
}

export function listProjects(): Promise<{ projects: Project[] }> {
  return apiFetch('/api/projects', { method: 'GET' })
}

export function getProject(id: string): Promise<{ project: Project }> {
  return apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'GET' })
}

export function createProject(input: {
  name: string
  description?: string | null
  consent_text?: string | null
  status?: ProjectStatus
}): Promise<{ project: Project }> {
  return apiFetch('/api/projects', { method: 'POST', body: input })
}

export function patchProject(
  id: string,
  input: Partial<{
    name: string
    description: string | null
    consent_text: string | null
    status: ProjectStatus
  }>,
): Promise<{ project: Project }> {
  return apiFetch(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: input,
  })
}

export function deleteProject(id: string): Promise<void> {
  return apiFetch<void>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
