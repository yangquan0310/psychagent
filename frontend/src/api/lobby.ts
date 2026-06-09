/**
 * 实验大厅 API —— 跨用户列已发布项目
 * 契约（backend v0.3.1+）：
 *   GET /api/lobby/projects → 200 { projects: LobbyProject[] }
 *
 * 与 projects API 的区别：
 *   - listProjects() 只返回 owner_id === currentUser 的项目（工作台）
 *   - listLobbyProjects() 返回所有 status='published' 的项目（实验大厅）
 *   - 大厅数据额外带 owner_display（研究者展示名），不暴露 owner email
 */

import { apiFetch } from '@/lib/apiClient'

export interface LobbyProject {
  id: string
  owner_id: string
  owner_display: string | null
  name: string
  description: string | null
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
