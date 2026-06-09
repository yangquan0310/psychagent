/**
 * PostgreSQL 连接池（单例）
 *
 *选型：node-postgres (pg) + pg Pool
 * -不用 ORM（项目约定）
 * - Pool 自带连接复用，模块单例
 * - 出错不抛进程（pool内部 on('error')兜底）
 *
 * 连接字符串来源：
 * -优先 DATABASE_URL
 * -缺失时启动报错（不连 DB跑业务没意义）
 */

import pg from 'pg'

const { Pool } = pg

// ----------读取配置 ----------

function readDatabaseUrl(): string {
 const url = process.env.DATABASE_URL
 if (!url || url.trim().length ===0) {
 throw new Error(
 '[db] DATABASE_URL is not set. Backend cannot start without a database.',
 )
 }
 return url
}

// ---------- 单例 Pool ----------

export const pool = new Pool({
 connectionString: readDatabaseUrl(),
 // 控制并发；backend 是 API 层，连接数不需要太高
 max:10,
 idleTimeoutMillis:30_000,
 connectionTimeoutMillis:5_000,
})

// pool自身错误（如空闲连接断）只打日志，不让进程崩
pool.on('error', (err) => {
 console.error('[db] idle client error:', err.message)
})

// ---------- ping（健康检查 /启动自检） ----------

export async function pingDatabase(): Promise<boolean> {
 try {
 const result = await pool.query<{ now: Date }>('SELECT NOW() AS now')
 return result.rowCount ===1
 } catch (err) {
 const msg = err instanceof Error ? err.message : String(err)
 console.error('[db] ping failed:', msg)
 return false
 }
}

// ---------- 数据库行类型（与 public schema 对齐：v0.3.0+ 新数据模型） ----------

/** users 表行 —— 统一用户（参与者 / 研究者 / 管理员） */
export interface UserRow {
 id: string
 email: string
 password_hash: string
 display_name: string | null
 created_at: Date
}

/** projects 表行 */
export interface ProjectRow {
 id: string
 owner_id: string
 name: string
 description: string | null
 status: 'draft' | 'published' | 'archived'
 created_at: Date
 updated_at: Date
}

/** materials 表行 */
export interface MaterialRow {
 id: string
 project_id: string
 kind: 'text' | 'image' | 'audio' | 'video' | 'json'
 name: string
 content: string | null
 file_path: string | null
 meta: Record<string, unknown>
 created_at: Date
}

/** JWT 载荷 —— 放在 Hono context 上的 'user' 变量 */
export interface UserContext {
  id: string
  email: string
}

/** chat_sessions 表行 —— 研究者 ↔ Hermes 对话会话（v0.3.0+） */
export interface ChatSessionRow {
  id: string
  project_id: string
  app_id: string | null
  created_at: Date
}

/** chat_messages 表行 */
export interface ChatMessageRow {
  id: string
  session_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  attachments: unknown
  created_at: Date
}

/** apps 表行 —— 业务补充类型 */
export interface AppRow {
  id: string
  project_id: string
  name: string
  current_version_id: string | null
  status: 'draft' | 'published' | 'archived'
  created_at: Date
}

/** materials 列表裁剪视图（chat context 用） */
export interface MaterialListItem {
  id: string
  kind: 'text' | 'image' | 'audio' | 'video' | 'json'
  name: string
}

/** runs 表行 —— 一次实验运行（被试作答一次 = 一条 run） */
export interface RunRow {
  id: string
  project_id: string
  app_version_id: string
  participant_user_id: string
  status: 'active' | 'completed' | 'abandoned' | 'error'
  started_at: Date
  ended_at: Date | null
}

/** run_events 表行 —— 运行期事件流（点击/翻页/AI 调用/网络异常...） */
export interface RunEventRow {
  id: string
  run_id: string
  ts: Date
  seq: string  // BIGSERIAL → pg 返回 string
  kind: string
  payload: Record<string, unknown>
}

/** run_data 表行 —— 运行期 key-value 持久化数据 */
export interface RunDataRow {
  id: string
  run_id: string
  key: string
  value: unknown
  meta: Record<string, unknown>
  recorded_at: Date
}

// ---------- 旧表类型保留（v0.2.0 demo 期：experiments / subjects / responses / ai_calls） ----------

/** subject_data.experiments 行 */
export interface ExperimentRow {
 id: string
 name: string
 description: string | null
 kind: 'open-ended' | 'likert' | 'multi-choice'
 prompt_template: string
 hermes_skill: string
 is_active: boolean
 created_at: Date
 updated_at: Date
}

/** subject_data.subjects 行 */
export interface SubjectRow {
 id: string
 anonymous_id: string
 demographics: Record<string, unknown> | null
 created_at: Date
}

/** subject_data.responses 行 */
export interface ResponseRow {
 id: string
 experiment_id: string
 subject_id: string
 content: string
 status: 'pending' | 'submitted' | 'ai-responded' | 'failed'
 ai_reply: string | null
 created_at: Date
 updated_at: Date
}

/** subject_data.ai_calls 行 */
export interface AiCallRow {
  id: string
  response_id: string
  hermes_session_id: string | null
  model: string | null
  prompt_excerpt: string | null
  output_excerpt: string | null
  latency_ms: number | null
  error: string | null
  created_at: Date
}
