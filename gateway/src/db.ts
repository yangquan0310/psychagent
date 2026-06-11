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
 // 控制并发；gateway 是 API 层，连接数不需要太高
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
  /**
   * v0.3.1+：知情同意书正文（被试着陆页 /experiments/:id 展示）
   *  - 可空：历史项目未填，前端显示"未填写"警告
   */
  consent_text: string | null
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
  /**
   * v0.3.1-：指向文件路径（已弃用，新数据走 data BYTEA）
   * v0.3.2+：nullable 保留兼容
   */
  file_path: string | null
  /**
   * v0.3.2+：MIME type（'image/png' / 'audio/mp3' 等），与 data BYTEA 配对
   */
  content_type: string | null
  /**
   * v0.3.2+：二进制内容（图片/音频/视频/JSON 等）
   *   - 不超过 10MB（性能考虑）
   *   - text 类型仍走 content TEXT
   */
  data: Buffer | null
  /**
   * v0.3.2+：data 字节数（用 size_bytes 而不是 LENGTH(data) 是为了查询性能）
   */
  size_bytes: number | null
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

/** chat_channels 表行 —— v0.3.4+ Hermes channel 映射 */
export interface ChatChannelRow {
  id: string
  project_id: string
  app_id: string | null
  owner_id: string
  hermes_webhook_name: string
  hermes_session_id: string | null
  status: 'active' | 'idle' | 'error' | 'archived'
  last_active_at: Date | null
  title: string | null
  meta: Record<string, unknown>
  created_at: Date
  updated_at: Date
}

/** chat_messages 表行 */
export interface ChatMessageRow {
  id: string
  /** v0.3.4+：指向 chat_channels.id（v0.3.x 时为 session_id） */
  channel_id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  attachments: unknown
  // v0.3.4：异步化新增（PR1 migration 加的字段）
  // - 'pending': hermes 还没上传产物（仅 assistant 消息会出现）
  // - 'ready': 产物已就绪或同步模式落库（user/system 永远 ready）
  // - 'error': 上传失败 / 校验失败 / 超时（attachments 含 error 字段）
  status: 'pending' | 'ready' | 'error'
  created_at: Date
}

/** message_attachments 表行 —— v0.3.4+ 消息附件 */
export interface MessageAttachmentRow {
  id: string
  message_id: string
  material_id: string | null
  name: string
  kind: 'image' | 'audio' | 'video' | 'json' | 'text' | 'pdf' | 'other'
  content_type: string | null
  size_bytes: number | null
  meta: Record<string, unknown>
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

/** app_versions 表行（v0.3.2+） */
export interface AppVersionRow {
  id: string
  app_id: string
  version: number
  /**
   * v0.3.1-：JS bundle 字符串
   * v0.3.2+：nullable 保留兼容，新数据走 program_html
   */
  program_js: string | null
  /**
   * v0.3.2+：完整 HTML 文档（sandbox 直接渲染）
   *   - data-in-db 架构定型
   *   - 与 program_js 二选一
   */
  program_html: string | null
  /**
   * v0.3.2+：program_html 的 sha256（用于去重 / 版本对比 / 缓存）
   */
  program_hash: string | null
  /**
   * v0.3.2+：program_html 字节数（监控 / 配额）
   */
  program_size_bytes: number | null
  /**
   * v0.3.2+：program 引用的 assets 列表（图片/音频/CSS 等）
   *   - 与 program_html 配套
   *   - 业务上传素材走 materials 表，program_assets 是引用清单
   */
  program_assets: Record<string, unknown> | null
  manifest: Record<string, unknown>
  source_chat_id: string | null
  created_at: Date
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
