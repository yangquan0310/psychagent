-- =============================================================
-- v0.3.4: chat 升级为 channel —— chat_channels / message_attachments
-- =============================================================
-- 背景（见 docs/refactor/v0.3.4-chat-channel.md §4）：
--   v0.3.3 走「chat_sessions」：gateway 主维护会话状态，hermes 只管 LLM
--   v0.3.4 走「channel」：Hermes 通过 webhook 维护会话（SQLite 内部），
--     gateway 只存 channel 元数据（hermes_webhook_name / hermes_session_id / status）
--     chat_messages 改为「缓存」hermes 回调的内容
--
-- 三件事：
--   1) 新增 chat_channels 表
--   2) chat_messages.session_id → channel_id（列重命名 + FK 重建）
--   3) 新增 message_attachments 表（文件上传场景 C）
--
-- 兼容：
--   - chat_sessions 表**不删**（v0.3.3 老 session 仍能查，只读；D2 决策）
--   - app_versions.source_chat_id 字段名保留，语义改写为指向 chat_channels.id（D3 决策）
--   - chat_messages 加 status 字段（v0.3.4 PR1，chat-async-status.sql 落地）
--     + 新增 channel_id 列 + 重命名 session_id（本次落地）
--
-- 可重跑：所有 ALTER 走 IF NOT EXISTS / DO 块，列重命名走 DO 块判断。
-- =============================================================

-- ============================================================
-- 1) chat_channels 表
-- ============================================================
-- 字段语义（详见设计稿 §4.1）：
--   id: UUID，外部 API 引用
--   project_id: 所属 project
--   app_id: 绑定的 app（nullable = 通用 channel；D1 决策：每 app 一 channel）
--   owner_id: 创建者 user
--   hermes_webhook_name: 对应 hermes /webhooks/<name> route（hermes CLI subscribe）
--   hermes_session_id: hermes SQLite session id（hermes 回调时写入）
--   status: active / idle / error / archived
--   last_active_at: 最近活动
--   title: 用户可改名
--   meta: JSONB（custom attrs）
--
-- 索引：
--   - (project_id) 加速「列 project 下所有 channel」
--   - (owner_id) 加速「列 user 自己的 channel」
--   - (hermes_webhook_name) UNIQUE 加速「webhook 路由 → channel 反查」
-- ============================================================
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

-- updated_at 自动维护 trigger（与 projects 表保持一致）
DROP TRIGGER IF EXISTS chat_channels_touch ON chat_channels;
CREATE TRIGGER chat_channels_touch BEFORE UPDATE ON chat_channels
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ============================================================
-- 2) chat_messages.session_id → channel_id（列重命名 + FK 重建）
-- ============================================================
-- v0.3.4 之前：chat_messages.session_id → chat_sessions.id
-- v0.3.4 起：chat_messages.channel_id → chat_channels.id
--
-- 列重命名：
--   - ALTER TABLE ... RENAME COLUMN（postgresql 9.1+）
--   - 列重命名不改列 type / NOT NULL 等属性
--   - 列重命名后 ON DELETE CASCADE 自动跟随（FK 是绑在列上的）
--
-- 索引重建：
--   - 老 idx_chat_messages_session 删（基于 session_id）
--   - 新 idx_chat_messages_channel 建（基于 channel_id）
--   - chat-async PR1 建的 idx_chat_messages_pending 保留（基于 session_id，列重命名后自动跟着改？）
--     答：不会。partial index 基于列名，列重命名后索引名还在但引用的列名是旧的
--     （PG 9.4+ 会跟随 rename 自动更新），保险起见我们重建
-- ============================================================

-- 列重命名（如果还没改）
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chat_messages' AND column_name = 'session_id'
  ) THEN
    ALTER TABLE chat_messages RENAME COLUMN session_id TO channel_id;
  END IF;
END$$;

-- 索引重建
DROP INDEX IF EXISTS idx_chat_messages_session;
CREATE INDEX IF NOT EXISTS idx_chat_messages_channel
  ON chat_messages (channel_id, created_at);

-- FK 重建（列重命名后 PG 会保留原 FK 名字，但引用错了表）
-- 老 FK：chat_messages_session_id_fkey → chat_sessions(id)
-- 新 FK：chat_messages_channel_id_fkey → chat_channels(id)
--
-- 关键：v0.3.4 实施时 chat_messages 表可能**已经有 v0.3.x 老数据**
-- （channel_id 列重命名前是 session_id，引用 chat_sessions.id）
-- 如果直接加 FK，老数据会**违反新 FK**（chat_sessions 行不在 chat_channels 里）
--
-- 解决：先 DROP 老 FK（chat_sessions_id_fkey），再加新 FK 用 NOT VALID
-- （NOT VALID = 约束只 apply to future inserts/updates，不校验老数据）
-- 后续写应用层做数据迁移：
--   - 老 chat_messages 行的 channel_id 实际指向 chat_sessions.id（孤儿 FK）
--   - 应用层在 v0.3.4 channel 实施完成后跑一次数据迁移：把 chat_sessions 行
--     映射到 chat_channels 行（同一个 id 镜像），然后 UPDATE 老 message 的 channel_id
--   - 迁移完成后跑 VALIDATE CONSTRAINT 激活全量校验
--
-- v0.3.4-pre-alpha 阶段老 message 行数应该不多（dev 期数据），可走完整迁移
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  -- 找现有的 FK 约束
  SELECT c.conname INTO v_constraint_name
  FROM pg_constraint c
  WHERE c.conrelid = 'chat_messages'::regclass
    AND c.contype = 'f'
    AND pg_get_constraintdef(c.oid) LIKE '%chat_sessions%';
  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE chat_messages DROP CONSTRAINT %I', v_constraint_name);
  END IF;
  -- 加新 FK（如果不存在）—— 用 NOT VALID 跳过老数据校验
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chat_messages_channel_id_fkey'
      AND conrelid = 'chat_messages'::regclass
  ) THEN
    ALTER TABLE chat_messages
      ADD CONSTRAINT chat_messages_channel_id_fkey
      FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE
      NOT VALID;
  END IF;
END$$;

-- partial index 重建（chat-async PR1 建的 idx_chat_messages_pending 基于 session_id）
-- 列重命名后 PG 9.4+ 会自动跟随，保险起见重建
DROP INDEX IF EXISTS idx_chat_messages_pending;
CREATE INDEX IF NOT EXISTS idx_chat_messages_pending
  ON chat_messages (channel_id, created_at)
  WHERE status = 'pending';

-- ============================================================
-- 3) message_attachments 表
-- ============================================================
-- 字段语义（设计稿 §4.5）：
--   id: UUID
--   message_id: 所属 chat_message
--   material_id: 引用 materials 表（v0.3.2+ BYTEA 已有，文件不重复存）
--   name / kind / content_type / size_bytes: 文件元数据
--   meta: JSONB（custom attrs）
--
-- 索引：
--   - (message_id) 加速「列 message 的所有附件」
-- ============================================================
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

-- ============================================================
-- 4) app_versions.source_chat_id 注释更新
-- ============================================================
-- v0.3.4 之前：写 chat_sessions.id
-- v0.3.4 起：写 chat_channels.id（保留字段名，语义改了）
-- v0.3.3 老数据可能仍指向 chat_sessions.id（FK 关系通过 v0.3.4 status 兼容）
-- ============================================================
COMMENT ON COLUMN app_versions.source_chat_id IS
  'v0.3.4+：写 chat_channels.id（保留字段名以兼容 v0.3.x；老值可能指向 chat_sessions.id）';

-- ============================================================
-- 验证（手测）
-- ============================================================
-- SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'chat_messages' AND column_name IN ('session_id', 'channel_id');
--   期望：只有 channel_id
--
-- SELECT count(*) FROM chat_channels;       -- 期望 0
-- SELECT count(*) FROM message_attachments;  -- 期望 0
--
-- SELECT conname FROM pg_constraint
--   WHERE conrelid = 'chat_messages'::regclass AND contype = 'f';
--   期望：chat_messages_channel_id_fkey + chat_messages_status_pending_attachments_check
--
-- SELECT indexname FROM pg_indexes
--   WHERE tablename = 'chat_messages';
--   期望：idx_chat_messages_channel + idx_chat_messages_pending
