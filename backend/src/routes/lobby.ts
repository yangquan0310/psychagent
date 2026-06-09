/**
 * 路由：实验大厅（lobby）—— 跨用户列已发布项目
 * - GET /api/lobby/projects   列出所有 status='published' 的 project
 *
 * 业务约束：
 * - 鉴权：受 requireUser 保护（只有登录研究者能看大厅 —— 后续被试端可能要另开
 *   公开接口，但 v0.3.1 阶段先保持登录可见，避免改动过大）
 * - 返回字段：项目基础信息 + owner_display（研究者展示名），不暴露 owner email
 * - 排序：按发布时间倒序（updated_at desc；published 状态最近一次更新=发布时间）
 * - 不分页（v0.3.1 阶段量小；后续加 ?limit/&offset）
 */

import { Hono } from 'hono'

import { pool } from '../db.js'
import { requireUser } from '../middleware/auth.js'
import type { ProjectRow } from '../db.js'

export const lobbyRoute = new Hono()

// 鉴权
lobbyRoute.use('*', requireUser)

// ============================================================
// GET /projects —— 列出所有已发布项目
// ============================================================
interface LobbyProjectRow extends ProjectRow {
  owner_display: string | null
  /**
   * 当前 published app 的 app_version_id（"进入实验"按钮要用的）
   *  - 如果该 project 下没有任何 status='published' 的 app，返回 null
   *  - 前端收到 null 时显示"该实验暂未就绪"
   *  - 取的是该 project 下第一个 published app 的 current_version_id
   *    （apps 表 current_version_id 永远指向一个 app_version）
   */
  current_app_version_id: string | null
}

lobbyRoute.get('/projects', async (c) => {
  const result = await pool.query<LobbyProjectRow>(
    `SELECT
       p.id,
       p.owner_id,
       p.name,
       p.description,
       p.status,
       p.created_at,
       p.updated_at,
       u.display_name AS owner_display,
       (
         SELECT av.id
         FROM apps a
         JOIN app_versions av ON av.id = a.current_version_id
         WHERE a.project_id = p.id
           AND a.status = 'published'
         ORDER BY av.version DESC
         LIMIT 1
       ) AS current_app_version_id
     FROM projects p
     LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.status = 'published'
     ORDER BY p.updated_at DESC`,
  )
  return c.json({ projects: result.rows }, 200)
})
