-- =============================================================
-- v0.3.1+ migration: projects 加 consent_text 字段
-- =============================================================
-- 背景：
--   v0.3.1 引入"实验着陆页"（/experiments/:id），需要被试看到
--   研究者填写的知情同意书后勾选才能开始实验。
--   同意书是项目级别的静态文本，存在 projects.consent_text 即可。
--
-- 幂等性：ADD COLUMN IF NOT EXISTS（PG 9.6+ 支持）
-- 旧项目兼容：consent_text 默认为 null，ExperimentView 渲染
--   "未填写"警告，研究者可补填。
--
-- 与 schema.sql 同步：本文件存在的字段必须在 schema.sql 也有，
-- 否则新装环境会缺字段（schema.sql 是新装初始化，本文件是已
-- 存在 DB 的增量）。
-- =============================================================

ALTER TABLE projects ADD COLUMN IF NOT EXISTS consent_text TEXT;
