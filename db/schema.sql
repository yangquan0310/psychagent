-- =============================================================
-- experiment-app — 数据库初始化脚本（v0.3.0+ 新数据模型）
-- =============================================================
-- 设计原则（AGENTS.md 数据分层）：
-- * 单一 schema（public）+ project_id 隔离
--   旧版 subject_data schema 整体废弃，被试数据按 project 走
-- * 匿名化：DB 里只存 subject_id / user_id（UUID），不存姓名/邮箱/IP
-- * 可追溯：所有 AI 调用走 app_versions.manifest 留底；运行数据走 runs / run_events
-- * 可复现：projects + apps + app_versions 完整记录实验定义
-- * 不分主试/被试：users 表统一存所有用户（参与者 / 研究者 / 管理员）
-- =============================================================

-- 启用 pgcrypto 用于 gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -------------------------------------------------------------
-- 清理旧 schema（v0.2.0 demo 期数据模型，已废弃）
-- -------------------------------------------------------------
DROP SCHEMA IF EXISTS subject_data CASCADE;

-- =============================================================
-- 表 1: users —— 统一用户表（参与者 / 研究者 / 管理员都在这里）
-- =============================================================
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================
-- 表 2: projects —— 项目（一个项目 = 一组研究 + 素材 + apps）
-- =============================================================
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES users(id) NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  -- v0.3.1+：知情同意书正文（被试着陆页 /experiments/:id 展示）
  --   - 可空（历史项目没填，前端展示"未填写"警告，不让被试进）
  --   - 长度上限 20000 字符（与 description 一档）
  --   - 不存被试勾选状态（勾选走前端 session 状态，不入库，避免把 PII 落库）
  consent_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);

-- =============================================================
-- 表 3: materials —— 素材（text/image/audio/video/json）
-- 被 project 引用；cascade 删除随项目走
-- =============================================================
CREATE TABLE IF NOT EXISTS materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  kind TEXT CHECK (kind IN ('text','image','audio','video','json')) NOT NULL,
  name TEXT NOT NULL,
  content TEXT,
  file_path TEXT,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_materials_project ON materials(project_id);

-- =============================================================
-- 表 4: apps —— 实验小程序（researcher 创建的运行时单元）
-- current_version_id 指向 app_versions（DEFERRABLE 处理循环引用）
-- =============================================================
CREATE TABLE IF NOT EXISTS apps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  current_version_id UUID,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_apps_project ON apps(project_id);

-- =============================================================
-- 表 5: app_versions —— app 的版本（program.js 是 Hermes 可执行脚本）
-- source_chat_id 反向关联生成该版本的 chat session
-- =============================================================
CREATE TABLE IF NOT EXISTS app_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id UUID REFERENCES apps(id) ON DELETE CASCADE NOT NULL,
  version INT NOT NULL,
  program_js TEXT NOT NULL,
  manifest JSONB DEFAULT '{}'::jsonb,
  source_chat_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(app_id, version)
);
CREATE INDEX IF NOT EXISTS idx_app_versions_app ON app_versions(app_id);

-- apps.current_version_id -> app_versions.id（DEFERRABLE INITIALLY DEFERRED 解决循环）
ALTER TABLE apps DROP CONSTRAINT IF EXISTS apps_current_version_fk;
ALTER TABLE apps ADD CONSTRAINT apps_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES app_versions(id) DEFERRABLE INITIALLY DEFERRED;

-- =============================================================
-- 表 6: chat_sessions —— 对话会话（v0.3.x 旧表，只读兼容）
-- v0.3.4+：新数据走 chat_channels，本表保留用于 v0.3.x 历史查询
-- =============================================================
CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  app_id UUID REFERENCES apps(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_project ON chat_sessions(project_id);

-- =============================================================
-- 表 6b: chat_channels —— v0.3.4+ Hermes channel 映射
-- 每个 channel 对应一个 Hermes webhook route
-- =============================================================

-- updated_at 自动维护 trigger（先定义函数，再建表）
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS chat_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  app_id UUID REFERENCES apps(id) ON DELETE SET NULL,
  owner_id UUID REFERENCES users(id) NOT NULL,

  hermes_webhook_name TEXT UNIQUE NOT NULL,
  hermes_session_id TEXT,

  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'idle', 'error', 'archived')),
  last_active_at TIMESTAMPTZ DEFAULT NOW(),

  title TEXT,
  meta JSONB DEFAULT '{}'::jsonb,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_channels_project ON chat_channels(project_id);
CREATE INDEX IF NOT EXISTS idx_chat_channels_owner ON chat_channels(owner_id);

-- updated_at 自动维护 trigger
DROP TRIGGER IF EXISTS chat_channels_touch ON chat_channels;
CREATE TRIGGER chat_channels_touch BEFORE UPDATE ON chat_channels
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- app_versions.source_chat_id -> chat_channels.id（v0.3.4+ 语义变更）
ALTER TABLE app_versions DROP CONSTRAINT IF EXISTS app_versions_source_chat_fk;
ALTER TABLE app_versions ADD CONSTRAINT app_versions_source_chat_fk
  FOREIGN KEY (source_chat_id) REFERENCES chat_channels(id) DEFERRABLE INITIALLY DEFERRED;

-- =============================================================
-- 表 7: chat_messages —— 对话消息
-- v0.3.4+：channel_id 替代 session_id，status 支持异步上传
-- =============================================================
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID REFERENCES chat_channels(id) ON DELETE CASCADE NOT NULL,
  role TEXT CHECK (role IN ('user','assistant','system')) NOT NULL,
  content TEXT NOT NULL,
  attachments JSONB DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ready'
    CHECK (status IN ('pending', 'ready', 'error')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT chat_messages_status_pending_attachments_check
    CHECK (status != 'pending' OR jsonb_array_length(attachments) = 0)
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_channel ON chat_messages(channel_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_messages_pending
  ON chat_messages (channel_id, created_at)
  WHERE status = 'pending';

-- =============================================================
-- 表 7b: message_attachments —— v0.3.4+ 消息附件
-- =============================================================
CREATE TABLE IF NOT EXISTS message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID REFERENCES chat_messages(id) ON DELETE CASCADE NOT NULL,
  material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT CHECK (kind IN ('image', 'audio', 'video', 'json', 'text', 'pdf', 'other')) NOT NULL,
  content_type TEXT,
  size_bytes INT,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_message_attachments_message ON message_attachments(message_id);

-- =============================================================
-- 表 8: runs —— 一次实验运行（被试作答一次 = 一条 run）
-- 锁定 app_version_id 而不是 app_id，确保实验可复现
-- =============================================================
CREATE TABLE IF NOT EXISTS runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  app_version_id UUID REFERENCES app_versions(id) NOT NULL,
  participant_user_id UUID REFERENCES users(id) NOT NULL,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','completed','abandoned','error')),
  started_at TIMESTAMPTZ DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id);
CREATE INDEX IF NOT EXISTS idx_runs_participant ON runs(participant_user_id);

-- =============================================================
-- 表 9: run_events —— 运行期事件流（点击/翻页/AI 调用/网络异常 ...）
-- seq BIGSERIAL 保证单 run 内事件顺序稳定（client 时钟可能漂）
-- =============================================================
CREATE TABLE IF NOT EXISTS run_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID REFERENCES runs(id) ON DELETE CASCADE NOT NULL,
  ts TIMESTAMPTZ DEFAULT NOW(),
  seq BIGSERIAL,
  kind TEXT NOT NULL,
  payload JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_run_events_run ON run_events(run_id, seq);

-- =============================================================
-- 表 10: run_data —— 运行期 key-value 持久化数据（被试作答 / 量表分数等）
-- 区别于 run_events：run_data 是 final state，events 是过程流
-- UNIQUE(run_id, key) 让 PUT /data/:key 走 ON CONFLICT upsert
-- =============================================================
CREATE TABLE IF NOT EXISTS run_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID REFERENCES runs(id) ON DELETE CASCADE NOT NULL,
  key TEXT NOT NULL,
  value JSONB,
  meta JSONB DEFAULT '{}'::jsonb,
  recorded_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(run_id, key)
);
CREATE INDEX IF NOT EXISTS idx_run_data_run ON run_data(run_id, key);

-- =============================================================
-- projects 表 updated_at trigger
-- =============================================================
DROP TRIGGER IF EXISTS projects_touch ON projects;
CREATE TRIGGER projects_touch BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- =============================================================
-- v0.3.2 架构增量：业务数据全部进 postgres
-- =============================================================
-- 锁定 v0.3.2 架构（见 docs/ARCHITECTURE.md）：
--   - 所有业务数据走 postgres（不再走文件系统 bind mount）
--   - materials 用 BYTEA 存二进制（图片/音频/视频/JSON）
--   - app_versions 用 program_html TEXT 存完整 HTML 文档
--   - 老字段（file_path / program_js）改为 nullable 保留兼容
--
-- 与 db/migrations/v0.3.2-data-in-db.sql 同步：本段字段在 schema.sql 也有，
-- 否则新装环境会缺字段（schema.sql 是新装初始化，migration 是已存在 DB
-- 的增量）。所有 ALTER 走 IF NOT EXISTS，幂等可重跑。
--
-- 注意：v0.3.1 consent_text 已在上面 L45 同步；v0.3.2 是这个版本的最后一
-- 批 schema 变更。新装环境跑完 schema.sql 就直接是 v0.3.2 完整 schema，
-- 不需要再跑 migrations/v0.3.2-data-in-db.sql（但跑也无害，幂等）。
-- =============================================================

-- ---- materials：支持 BYTEA 二进制 ----
ALTER TABLE materials
  ADD COLUMN IF NOT EXISTS content_type TEXT,
  ADD COLUMN IF NOT EXISTS data BYTEA,
  ADD COLUMN IF NOT EXISTS size_bytes INT;

-- file_path 老字段保留（nullable，兼容历史数据），新数据走 data BYTEA
ALTER TABLE materials ALTER COLUMN file_path DROP NOT NULL;

-- ---- app_versions：存完整 HTML 文档 ----
ALTER TABLE app_versions
  ADD COLUMN IF NOT EXISTS program_html TEXT,
  ADD COLUMN IF NOT EXISTS program_hash TEXT,
  ADD COLUMN IF NOT EXISTS program_size_bytes INT,
  ADD COLUMN IF NOT EXISTS program_assets JSONB;

-- program_js 老字段保留（nullable，兼容历史数据），新数据走 program_html TEXT
ALTER TABLE app_versions ALTER COLUMN program_js DROP NOT NULL;
