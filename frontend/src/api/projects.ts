/**
 * Projects API —— 研究者拥有的项目 CRUD
 * 契约（backend v0.3.0+）：
 *   GET    /api/projects                       → 200 { projects: Project[] }
 *   POST   /api/projects   body: { name, description?, status? } → 201 { project }
 *   GET    /api/projects/:id                   → 200 { project }
 *   PATCH  /api/projects/:id  body: Partial<...> → 200 { project }
 *   DELETE /api/projects/:id                   → 204
 */

import { apiFetch } from '@/lib/apiClient'

export type ProjectStatus = 'draft' | 'published' | 'archived'

export interface Project {
  id: string
  owner_id: string
  name: string
  description: string | null
  status: ProjectStatus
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
  status?: ProjectStatus
}): Promise<{ project: Project }> {
  return apiFetch('/api/projects', { method: 'POST', body: input })
}

export function patchProject(
  id: string,
  input: Partial<{
    name: string
    description: string | null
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
