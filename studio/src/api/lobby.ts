/**
 * 实验大厅 API —— 跨用户列已发布项目
 * 契约（gateway v0.3.1+）：
 *   GET /api/lobby/projects        → 200 { projects: LobbyProject[] }
 *   GET /api/lobby/projects/:id    → 200 { project: LobbyProject }（v0.3.2+）
 *
 * 与 projects API 的区别：
 *   - listProjects() 只返回 owner_id === currentUser 的项目（工作台）
 *   - listLobbyProjects() 返回所有 status='published' 的项目（实验大厅）
 *   - getLobbyProject(id) 取单个 published project（被试端从大厅点进来用）
 *   - 大厅数据额外带 owner_display（研究者展示名），不暴露 owner email
 *
 * v0.3.2 关键改动：
 *   - 新增 getLobbyProject(id)：被试端 /experiments/:id 走这个，**不**走 projects API
 *     （projects API 是 owner 视角，未发布的也对非 owner 404）
 *   - published project 任何登录用户可读，draft/archived 仍 404
 */

import { apiFetch } from '@/lib/apiClient'

export interface LobbyProject {
  id: string
  owner_id: string
  owner_display: string | null
  name: string
  description: string | null
  /** v0.3.2+：被试需要看（ExperimentView 着陆页展示） */
  consent_text: string | null
  status: 'draft' | 'published' | 'archived'
  created_at: string
  updated_at: string
  /**
   * 当前 published app 的 app_version_id（"进入实验"按钮要带的 query 参数）
   *  - null 表示该项目下还没有 published app，前端应显示"该实验暂未就绪"
   */
  current_app_version_id: string | null
}

export function listLobbyProjects(): Promise<{ projects: LobbyProject[] }> {
  return apiFetch<{ projects: LobbyProject[] }>('/api/lobby/projects', { method: 'GET' })
}

/**
 * v0.3.2+：取单个 published project
 *   - 404 含义：项目不存在 / 不是 published（防泄漏：draft 状态不暴露给非 owner）
 *   - 与 listLobbyProjects 区别：这个走 :id 精确查，且返 consent_text 字段
 */
export function getLobbyProject(id: string): Promise<{ project: LobbyProject }> {
  return apiFetch<{ project: LobbyProject }>(`/api/lobby/projects/${encodeURIComponent(id)}`, {
    method: 'GET',
  })
}
