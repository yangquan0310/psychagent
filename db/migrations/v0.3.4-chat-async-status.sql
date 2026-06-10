-- =============================================================
-- v0.3.4: chat_messages 加 status 字段 —— 支持 hermes 落盘后异步上传
-- =============================================================
-- 背景（见 docs/ARCHITECTURE.md 4.1 + docs/feedback/v0.3.4-pre-beta.md）：
--   v0.3.3 走「截获法」：backend 同步调 hermes → 收 OpenAI choices 文本 → regex 切
--   v0.3.4 走「落盘+上传法」：backend POST /messages 建空 assistant message（status=pending）
--     → 立刻返 200；hermes 在自己工作区写 program.html + manifest.json
--     → hermes 主动调 backend POST /api/internal/hermes/upload 填实 message（status=ready）
--     → frontend 通过 GET /chat/sessions/:sid/messages/:mid 轮询直到 status=ready
--
-- 字段语义：
--   status = 'pending'  assistant message 已建但 hermes 还没上传产物
--   status = 'ready'    hermes 已上传，attachments 含 program_js + manifest + valid + hermes_meta
--   status = 'error'    上传失败 / 校验失败 / 超时（attachments 含 error 字段）
--
-- 适用角色：
--   - assistant 消息：status 三态都可能
--   - user 消息：实际写时 status = DEFAULT 'ready'（user 消息同步落库，不走异步）
--     —— 不加额外的「role=assistant 才允许三态」CHECK，避免约束跟应用层耦合
--     —— 应用层 (chat routes) 负责「写 user 消息时显式 set status='ready'」
--   - system 消息：DEFAULT 'ready' 兜底
--
-- 索引：
--   - (session_id, status) partial index 加速「找当前 session 还有没有 pending message」
--     （chat tab 顶部用：显示「hermes 生成中…」）
--   - 不加单独 (status) 索引（partial 已覆盖主要查询模式）
--
-- 不破坏：
--   - 老 chat_messages 没 status 字段（v0.3.3 之前），用 DEFAULT 'ready' 兜底
--   - v0.3.3 截获法生成的 message 走 status='ready'（schema DEFAULT 处理）
--   - 兼容 hermes 还在截获模式下生成的消息（attachments 已填好）
--   - 5 分钟未变 pending → 由 PR4 应用层改 status='error'（不是 schema 触发器，DB 层不引入时间触发器）
--
-- 可重跑：所有 ALTER 走 IF NOT EXISTS，CHECK 约束 DO 块重跑安全。
-- =============================================================

-- ---- chat_messages：加 status 字段 ----
ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ready'
    CHECK (status IN ('pending', 'ready', 'error'));

-- CHECK 约束：status='pending' 时 attachments 必为 '[]'
-- （attachments 是 jsonb，CHECK 约束内用 jsonb_array_length 校验）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chat_messages_status_pending_attachments_check'
      AND conrelid = 'chat_messages'::regclass
  ) THEN
    ALTER TABLE chat_messages
      ADD CONSTRAINT chat_messages_status_pending_attachments_check
      CHECK (
        status != 'pending' OR jsonb_array_length(attachments) = 0
      );
  END IF;
END$$;

-- partial index：加速「session 还有没有 pending」查询
-- 注意：partial index 只索引 status='pending' 的行，体量小（同时刻每 session 至多 1 条 pending）
CREATE INDEX IF NOT EXISTS idx_chat_messages_pending
  ON chat_messages (session_id, created_at)
  WHERE status = 'pending';

-- 验证 helper（注释里说明如何手测，PR 验证时跑）
-- SELECT count(*) FROM chat_messages WHERE status = 'pending';   -- 期望 = 0（或当前正在跑的）
-- SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--   WHERE conrelid = 'chat_messages'::regclass
--     AND conname LIKE 'chat_messages%';                          -- 期望 2 个新约束
-- SELECT indexname, indexdef FROM pg_indexes
--   WHERE tablename = 'chat_messages'
--     AND indexname = 'idx_chat_messages_pending';                 -- 期望 1 行
