-- =============================================================
-- v0.3.2: 数据全部进 postgres
-- =============================================================
-- 锁定 v0.3.2 架构（见 docs/ARCHITECTURE.md）：
--   - 所有业务数据走 postgres（不再走文件系统 bind mount）
--   - materials 用 BYTEA 存二进制（图片/音频/视频/JSON）
--   - app_versions 用 program_html TEXT 存完整 HTML 文档
--   - 老字段（file_path / program_js）改为 nullable 保留兼容
--
-- 可重跑：所有 ALTER 走 IF NOT EXISTS，DELETE 0 兜底。
--
-- 与 db/schema.sql 同步（v0.3.2-pre-beta）：本文件字段在 schema.sql 也内联了，
-- 新装环境跑完 schema.sql 就直接是 v0.3.2 完整 schema，不需要再跑本文件
-- （但跑也无害，幂等）。本文件保留作为「已存在 v0.3.0/v0.3.1 DB 升级到 v0.3.2」
-- 的增量入口，由 scripts/migrate.sh 调度。
-- =============================================================

-- ---- materials：支持 BYTEA 二进制 ----
ALTER TABLE materials
  ADD COLUMN IF NOT EXISTS content_type TEXT,
  ADD COLUMN IF NOT EXISTS data BYTEA,
  ADD COLUMN IF NOT EXISTS size_bytes INT;

-- file_path 老字段保留（nullable，兼容历史数据），新数据走 data BYTEA
ALTER TABLE materials ALTER COLUMN file_path DROP NOT NULL;

-- 索引：content_type 不加索引（值域小），按需

-- ---- app_versions：存完整 HTML 文档 ----
ALTER TABLE app_versions
  ADD COLUMN IF NOT EXISTS program_html TEXT,
  ADD COLUMN IF NOT EXISTS program_hash TEXT,
  ADD COLUMN IF NOT EXISTS program_size_bytes INT,
  ADD COLUMN IF NOT EXISTS program_assets JSONB;

-- program_js 老字段保留（nullable，兼容历史数据），新数据走 program_html TEXT
ALTER TABLE app_versions ALTER COLUMN program_js DROP NOT NULL;

-- 索引：按 (app_id, version) 已有 UNIQUE，program_hash 不加索引（单 app 内不常按 hash 查）
