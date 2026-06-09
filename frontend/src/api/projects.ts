// projects CRUD
import { request } from './client'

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

export interface CreateProjectBody {
  name: string
  description?: string
  status?: ProjectStatus
}

export interface UpdateProjectBody {
  name?: string
  description?: string | null
  status?: ProjectStatus
}

export function listProjects(): Promise<{ projects: Project[] }> {
  return request<{ projects: Project[] }>('/api/projects', { method: 'GET' })
}

export function getProject(id: string): Promise<{ project: Project }> {
  return request<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'GET',
  })
}

export function createProject(body: CreateProjectBody): Promise<{ project: Project }> {
  return request<{ project: Project }>('/api/projects', { method: 'POST', body })
}

export function updateProject(
  id: string,
  body: UpdateProjectBody,
): Promise<{ project: Project }> {
  return request<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteProject(id: string): Promise<void> {
  return request<void>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    expectEmpty: true,
  })
}
